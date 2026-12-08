// Presenter cut: a person tells the story on camera (or voice only) and the stage cuts graphics around the take.
// 1. Ingest: Whisper with timestamps on the take; sentences timed, their edges snapped to real pauses.
// 2. Align: each spoken sentence to a camera-script line by text similarity, in order (so to a camera-script beat).
// 3. Screen: a sentence with a number outside the tier's traced set (both tiers), or a name that must stay internal
//    (external), is cut from picture, sound and captions, and reported in the notes.
// 4. Lay out: kept sentences on the timeline (long pauses shortened), captions from the speech in the script's spelling
//    where a sentence matches it, beats planned on the speech, and a presenter layout per beat: speaker (hook and ask),
//    split (beside a stat or statement), corner inset (over an artifact) or full insert (graphic while the voice runs).
// 5. Audio: the presenter's own, cut with short crossfades (the assembly step levels it to -16 LUFS).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FORBIDDEN, entityHits, entityRules, normalizeNumber, numberTokens, squash, wordCount } from '../lib/text.mjs'
import { getASR, pauses, probe, readAudio, speechBounds, wer, writeWav } from './audio.mjs'
import { LABEL, screenParts, screenWords, similarity, splitSentences } from './beats.mjs'
import { FPS, SIZE, chunkTimes, resolveBeats } from './narrate.mjs'
import { PACE, attachBeats, captionChunks, hookFor, paceFor, paceSummary, plainSpoken, pronunciationRules, sceneData } from './script.mjs'

export const AUDIO_RATE = 48000
const ASR_RATE = 16000
// Where the take sits for each layout (the caption band below 905px stays clear). Split panels crop to fill.
export const PRESENTER_RECTS = {
  hook: { x: 720, y: 160, w: 1080, h: 608, fit: 'contain' },
  speaker: { x: 320, y: 120, w: 1280, h: 720, fit: 'contain' },
  'split-L': { x: 120, y: 150, w: 760, h: 740, fit: 'cover' },
  'split-R': { x: 1040, y: 150, w: 760, h: 740, fit: 'cover' },
  inset: { x: 1380, y: 604, w: 420, h: 236, fit: 'cover' },
}
const SCENE_OF = { hook: 'hook', problem: 'challenge', ci: 'approach', results: 'results', lesson: 'outro' }
const r3 = (v) => Math.round(v * 1000) / 1000

// ---------- ingest ----------

/** Whisper segments of a take ([{ text, start, end }], seconds), cached in workDir by the file's identity. */
export async function transcribeTake(path, { workDir, log = console.log } = {}) {
  const st = statSync(path)
  const key = createHash('sha1').update(`${path}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 12)
  const file = join(workDir, `take-asr-${key}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  log('  transcribing the take with Whisper')
  const asr = await getASR()
  const out = await asr(readAudio(path, ASR_RATE), { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true })
  const segs = (out.chunks ?? []).map((c) => ({ text: squash(c.text), start: c.timestamp[0], end: c.timestamp[1] })).filter((c) => c.text && c.start != null)
  writeFileSync(file, JSON.stringify(segs, null, 1))
  return segs
}

// Whisper writes dashes and arrows now and then; the CI voice uses commas (and "to" for an arrow).
const charClass = (kind) => new RegExp(`\\s*[${[...FORBIDDEN].filter(([, name]) => name.includes(kind)).map(([c]) => c).join('')}]\\s*`, 'g')
const DASHES = charClass('dash')
const ARROWS = charClass('arrow')
const tidy = (s) => squash(String(s).replace(DASHES, ', ').replace(ARROWS, ' to ').replace(/\s+([,.;:!?])/g, '$1'))

/**
 * Spoken sentences with take times: segments split at sentence ends (time shared by length), fragments merged, and
 * each boundary moved to the real pause nearby. Returns [{ text, start, end }] (start and end are speech, not pauses).
 */
export function takeSentences(segments, samples, rate, duration) {
  const parts = []
  for (const seg of segments) {
    const end = seg.end ?? duration
    const ss = splitSentences(tidy(seg.text))
    const total = ss.reduce((n, s) => n + s.length, 0) || 1
    let t = seg.start
    for (const s of ss) {
      const d = ((end - seg.start) * s.length) / total
      parts.push({ text: s, start: t, end: t + d })
      t += d
    }
  }
  const sents = []
  for (const p of parts) {
    const last = sents.at(-1)
    if (last && !/[.!?]["\u201D)]?$/.test(last.text)) Object.assign(last, { text: `${last.text} ${p.text}`, end: p.end })
    else sents.push({ ...p })
  }
  const gaps = pauses(samples, rate, { minMs: 120 }).map((p) => ({ a: p.center - p.len / 2, z: p.center + p.len / 2, c: p.center }))
  for (let i = 1; i < sents.length; i++) {
    const b = (sents[i - 1].end + sents[i].start) / 2
    const near = gaps.filter((g) => Math.abs(g.c - b) < 0.7).sort((x, y) => Math.abs(x.c - b) - Math.abs(y.c - b))[0]
    if (near) {
      sents[i - 1].end = Math.max(sents[i - 1].start + 0.2, near.a + 0.03)
      sents[i].start = Math.min(sents[i].end - 0.2, near.z - 0.03)
    }
  }
  const [a, z] = speechBounds(samples, rate, 0.01)
  if (sents.length) {
    sents[0].start = Math.max(sents[0].start - 0.3, a / rate)
    sents.at(-1).end = Math.min(duration, Math.max(sents.at(-1).end, z / rate))
  }
  return sents.map((s) => ({ text: s.text, start: r3(s.start), end: r3(s.end) }))
}

// ---------- align ----------

/**
 * Align spoken sentences to the camera script in order: a sentence matches at most one script line, and only when
 * they are similar enough. Returns the sentences with { beat, scene, ref (the matched line) or null, sim }; a sentence
 * that matches no line belongs to the beat of the sentence before it.
 */
export function alignSentences(spoken, beats, { min = 0.45 } = {}) {
  const ref = beats.flatMap((b) => b.lines.map((l, index) => ({ beat: b.id, scene: b.scene, index, ...l })))
  const n = spoken.length
  const m = ref.length
  const sim = spoken.map((s) => ref.map((r) => Math.max(similarity(s.text, r.text), similarity(s.text, r.say ?? r.text))))
  const S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const P = Array.from({ length: n + 1 }, () => new Int8Array(m + 1))
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let best = S[i - 1][j]
      let move = 1
      if (S[i][j - 1] > best) { best = S[i][j - 1]; move = 2 }
      const s = sim[i - 1][j - 1]
      if (s >= min && S[i - 1][j - 1] + s > best) { best = S[i - 1][j - 1] + s; move = 0 }
      S[i][j] = best
      P[i][j] = move
    }
  }
  const match = new Array(n).fill(-1)
  for (let i = n, j = m; i > 0 && j > 0;) {
    if (P[i][j] === 0) { match[i - 1] = j - 1; i--; j-- }
    else if (P[i][j] === 1) i--
    else j--
  }
  let last = ref[0] ?? null
  const firstMatched = match.findIndex((j) => j >= 0)
  return spoken.map((s, i) => {
    const r = match[i] >= 0 ? ref[match[i]] : null
    if (r) last = r
    const owner = r ?? (i < firstMatched || firstMatched < 0 ? ref[match[firstMatched]] ?? ref[0] : last)
    return { ...s, beat: owner?.beat ?? 'hook', scene: SCENE_OF[owner?.beat] ?? 'hook', ref: r ? { beat: r.beat, index: r.index, text: r.text, say: r.say } : null, sim: r ? Math.round(sim[i][match[i]] * 100) / 100 : 0 }
  })
}

// ---------- screen ----------

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 }
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
const SCALES = { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 }

/** Numbers spelled out in words ("twenty five", "a hundred and ten", "twenty twenty six" is 20 and 26), as values. */
export function spelledNumbers(text) {
  const words = String(text).toLowerCase().replace(/-/g, ' ').split(/[^a-z]+/).filter(Boolean)
  const out = []
  let total = 0
  let cur = 0
  let any = false
  let prev = null
  const flush = () => {
    if (any) out.push(total + cur)
    total = 0; cur = 0; any = false; prev = null
  }
  const joins = (...kinds) => any && kinds.includes(prev)
  words.forEach((w, i) => {
    if (w in UNITS) {
      if (any && !joins('tens', 'hundred', 'scale', 'and')) flush()
      cur += UNITS[w]; any = true; prev = 'unit'
    } else if (w in TEENS || w in TENS) {
      if (any && !joins('hundred', 'scale', 'and')) flush()
      cur += TEENS[w] ?? TENS[w]; any = true; prev = w in TENS ? 'tens' : 'teen'
    } else if (w in SCALES && (any || words[i - 1] === 'a')) {
      if (w === 'hundred') cur = (any ? cur : 1) * 100
      else { total += (any ? cur : 1) * SCALES[w]; cur = 0 }
      any = true; prev = w === 'hundred' ? 'hundred' : 'scale'
    } else if (w === 'and' && joins('hundred', 'scale')) prev = 'and'
    else flush()
  })
  flush()
  return out
}

/**
 * Why a sentence must be cut for this tier: numbers not in view.allowedNumbers (digits with a unit or over ten, and
 * spelled-out numbers over ten; bare small counts such as "3 teams" read as words) and, externally, names from
 * view.leakEntities. texts: the strings to check (what was heard and what the caption would show).
 */
export function screenSentence(texts, view) {
  const reasons = []
  const rules = entityRules(view.leakEntities ?? [])
  for (const t of texts.filter(Boolean)) {
    for (const tok of numberTokens(t)) {
      const small = /^\d+$/.test(tok.raw) && Number(tok.raw) <= 10
      if (!small && !view.allowedNumbers.has(tok.norm)) reasons.push({ kind: 'number', value: tok.raw })
    }
    for (const v of spelledNumbers(t)) if (v > 10 && !view.allowedNumbers.has(normalizeNumber(v))) reasons.push({ kind: 'number', value: String(v) })
    if (view.tier === 'external') for (const h of entityHits(t, rules)) reasons.push({ kind: 'name', value: h })
  }
  const seen = new Set()
  return reasons.filter((r) => (seen.has(`${r.kind}|${r.value}`) ? false : seen.add(`${r.kind}|${r.value}`)))
}

const SMALL_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** A caption from what was heard: bare small counts as words ("3 teams" to "three teams"), dashes as commas. */
export function heardCaption(text) {
  return tidy(text).replace(/(?<![\w.$\u20AC\u00A3])(\d|10)(?![\d.,]?\d|\s?%|x\b|\u00D7|\+)/g, (m) => SMALL_WORDS[Number(m)])
}

/**
 * Take sentences for one tier: aligned to the camera script, captioned (the script's spelling where the speech
 * matches it closely, else what was heard) and screened. Returns { sentences, kept, dropped }.
 */
export function screenTake(spoken, beats, view) {
  const aligned = alignSentences(spoken, beats)
  const sentences = aligned.map((s, i) => {
    const close = s.ref && wer(s.ref.say, s.text) <= 0.3
    const caption = close ? s.ref.text : heardCaption(s.text)
    const reasons = screenSentence([s.text, caption], view)
    return { ...s, i, caption, spelling: close ? 'script' : 'heard', drop: reasons.length ? reasons : null }
  })
  return { sentences, kept: sentences.filter((s) => !s.drop), dropped: sentences.filter((s) => s.drop) }
}

/** A note for each cut sentence (no quoted text externally: the note itself must not carry the leak). */
export function dropNotes(dropped, tier) {
  const mm = (v) => `${Math.floor(v / 60)}:${(v % 60).toFixed(1).padStart(4, '0')}`
  return dropped.map((s) => {
    const why = [...new Set(s.drop.map((r) => (r.kind === 'number' ? (tier === 'external' ? 'a number not approved for external use' : `untraced number ${r.value}`) : 'a name that must not appear externally')))]
    return `presenter: cut the sentence at ${mm(s.start)} to ${mm(s.end)} of the take (${why.join('; ')})${tier === 'external' ? '' : `: "${s.text}"`}`
  })
}

// ---------- cut and lay out ----------

/**
 * Kept take ranges: each kept sentence with a little air; sentences next to each other with a short pause stay joined,
 * a cut sentence or a long pause becomes a cut (long pauses keep `keepPause` of quiet). Returns [{ in, out, from }]
 * where `from` is the output time the range starts at.
 */
export function takeSegments(sentences, { lead = PACE.leadIn, maxPause = 0.9, keepPause = 0.5, pre = 0.12, post = 0.28 } = {}) {
  const segs = []
  sentences.forEach((s, k) => {
    if (s.drop) return
    const prev = sentences[k - 1]
    const next = sentences[k + 1]
    const a = Math.max(0, s.start - (prev && !prev.drop && s.start - prev.end <= maxPause ? 0 : Math.min(pre, prev ? (s.start - prev.end) / 2 : pre)))
    const tailRoom = next ? next.start - s.end : post
    const z = s.end + (next && !next.drop && tailRoom <= maxPause ? tailRoom : Math.min(post, keepPause / 2, tailRoom / 2))
    const last = segs.at(-1)
    if (last && prev && !prev.drop && s.start - prev.end <= maxPause) last.out = z
    else segs.push({ in: r3(a), out: r3(z) })
  })
  let t = lead
  for (const g of segs) {
    g.out = r3(g.out)
    g.from = r3(t)
    t += g.out - g.in
  }
  return segs
}

/** Output time of a take time (null when the take time was cut). */
export function outTime(segs, x) {
  const g = segs.find((s) => x >= s.in - 1e-6 && x <= s.out + 1e-6)
  return g ? r3(g.from + (x - g.in)) : null
}

/** Take ranges behind an output time range: [{ in, dur, start }] (a range can span a cut). */
export function takeRanges(segs, t0, t1) {
  const out = []
  for (const g of segs) {
    const a = Math.max(t0, g.from)
    const z = Math.min(t1, g.from + (g.out - g.in))
    if (z - a > 1 / FPS) out.push({ in: r3(g.in + (a - g.from)), dur: r3(z - a), start: r3(a) })
  }
  return out
}

/** The presenter's audio on the output timeline; each cut is a short crossfade (the two sides overlap by `fade`). */
export function cutAudio(samples, segs, duration, { rate = AUDIO_RATE, fade = 0.04 } = {}) {
  const track = new Float32Array(Math.ceil(duration * rate))
  const h = Math.round((fade * rate) / 2)
  for (const g of segs) {
    const a = Math.max(0, Math.round(g.in * rate) - h)
    const z = Math.min(samples.length, Math.round(g.out * rate) + h)
    const at = Math.round(g.from * rate) - (Math.round(g.in * rate) - a)
    const n = z - a
    for (let k = 0; k < n; k++) {
      const o = at + k
      if (o < 0 || o >= track.length) continue
      track[o] += samples[a + k] * Math.min(1, (k + 0.5) / (2 * h), (n - k - 0.5) / (2 * h))
    }
  }
  return track
}

/** Loudness envelope at the frame rate (0 to 1), for the audio-only waveform card. */
export function envelope(track, rate = AUDIO_RATE, fps = FPS) {
  const win = Math.round(rate / fps)
  const env = []
  for (let i = 0; i + win <= track.length; i += win) {
    let s = 0
    for (let k = i; k < i + win; k++) s += track[k] * track[k]
    env.push(Math.sqrt(s / win))
  }
  const sorted = [...env].sort((a, b) => a - b)
  const top = sorted[Math.floor(sorted.length * 0.97)] || 1
  return env.map((v) => Math.round(Math.min(1, v / top) * 100) / 100)
}

// Layout for a run of beats inside a chapter: the speaker beside the first graphic, then graphic and speaker alternate.
const CYCLE = ['split-L', 'full', 'split-R', 'full']

/**
 * The presenter timeline: scenes (hook as speaker, chapters with planned beats, the CI lesson and the ask, an end card),
 * lines and captions from the kept speech, and each beat's layout. Returns { timeline, overlays, notes }.
 */
export function presenterTimeline(view, take, screened, { kind = 'video-clip', notes = [], external = null } = {}) {
  const segs = takeSegments(screened.sentences)
  const rules = pronunciationRules(view.formats?.video?.pronunciations)
  const hook = hookFor(view)
  const byScene = new Map()
  for (const s of screened.kept) {
    const start = outTime(segs, s.start)
    const end = outTime(segs, s.end)
    if (start == null || end == null) continue
    const scene = s.scene
    if (!byScene.has(scene)) byScene.set(scene, [])
    byScene.get(scene).push({ ...s, out: { start, end } })
  }
  const order = ['hook', 'challenge', 'approach', 'results', 'outro']
  const scenes = []
  const lines = []
  const captions = []
  let n = 0
  for (const type of order) {
    const ss = byScene.get(type)
    if (!ss?.length) continue
    const id = type
    const data = type === 'outro' ? { chapter: LABEL.lesson } : sceneData(type, view) ?? { chapter: null }
    const sLines = ss.map((s, k) => {
      const chunks = captionChunks(s.caption)
      const sam = take.samples.subarray(Math.round(s.start * take.rate), Math.round(s.end * take.rate))
      const times = chunkTimes(chunks, sam, s.end - s.start, take.rate)
      const prevEnd = k ? ss[k - 1].out.end : null
      return {
        id: `${id}-${k + 1}`,
        text: s.caption,
        say: s.text,
        plain: plainSpoken(s.text),
        chunks,
        chunkDurs: times.map((c) => c.to - c.from),
        times,
        pre: prevEnd == null ? 0 : Math.max(0, s.out.start - prevEnd),
        post: 0,
        cues: {},
        item: null,
        lesson: s.ref?.beat === 'lesson' && s.ref.index === 0,
        ask: s.ref?.beat === 'lesson' && s.ref.index > 0,
        out: s.out,
        sentence: s.i,
      }
    })
    scenes.push({ id, type: type === 'outro' ? 'close' : type, stageType: type, data, lines: sLines })
    n += sLines.length
  }
  if (!n) throw new Error('presenter take: no sentence of the take survived alignment and screening')

  // Hero metrics land where the speech says them; the take uses the external wording, so its display may be the
  // rounded one (">65%"), which the internal tier may show too.
  const shown = {}
  const outside = Object.fromEntries((external?.metrics ?? []).map((m) => [m.id, m]))
  for (const s of scenes.filter((x) => x.type === 'results')) {
    view.results.hero.slice(0, 3).forEach((m, i) => {
      const needles = [m.display, outside[m.id]?.display].filter(Boolean)
      for (const l of s.lines) {
        const k = l.chunks.findIndex((c) => needles.some((n) => c.includes(n)))
        if (k < 0) continue
        l.cues[`metric-${i}`] = k
        if (!l.chunks[k].includes(m.display)) shown[i] = needles.find((n) => l.chunks[k].includes(n))
        break
      }
    })
  }
  // Beats planned on the measured speech, as in the narrated cut, with the story's pace holds.
  const pace = paceFor(view.formats?.video?.pace)
  const ctx = { hook, rules, speed: 1, gap: 0, hold: pace.hold, artifacts: [...(view.formats?.video?.artifacts ?? [])] }
  attachBeats(scenes, view, ctx, notes)
  for (const s of scenes) for (const b of s.beats ?? []) if (b.type === 'metric' && shown[b.index]) b.display = shown[b.index]

  const tlScenes = []
  scenes.forEach((s, si) => {
    const start = r3(Math.max(0, s.lines[0].out.start - (si === 0 ? PACE.leadIn : 0.25)))
    const sc = { id: s.id, type: s.stageType, start, data: s.data, lines: [], cues: {} }
    for (const l of s.lines) {
      const entry = { id: l.id, scene: s.id, text: l.text, say: l.say, plain: l.plain, start: l.out.start, end: l.out.end, chunks: [] }
      for (const c of l.times) {
        const cap = { text: c.text, start: r3(l.out.start + c.from), end: r3(l.out.start + c.to) }
        entry.chunks.push(cap)
        captions.push(cap)
      }
      for (const [name, at] of Object.entries(l.cueAt ?? {})) {
        const c = entry.chunks[at.ci] ?? entry.chunks.at(-1)
        sc.cues[name] = r3(c.start + (at.frac ?? 0) * (c.end - c.start))
      }
      lines.push(entry)
      sc.lines.push({ id: l.id, start: entry.start, end: entry.end })
    }
    sc.beats = presenterBeats(s, sc, view)
    tlScenes.push(sc)
  })
  const lastLine = lines.at(-1)
  const endCard = r3(lastLine.end + 0.6)
  tlScenes.push({ id: 'close', type: 'close', start: endCard, data: sceneData('close', view), lines: [], cues: {}, beats: view.lesson ? [{ type: 'lesson', label: LABEL.lesson, parts: screenParts(view.lesson), t: endCard }] : [] })
  const duration = Math.ceil((endCard + PACE.closeHold) * FPS) / FPS
  tlScenes.forEach((s, i) => (s.end = r3(i + 1 < tlScenes.length ? tlScenes[i + 1].start : duration)))
  for (const s of tlScenes) s.beats = resolveBeats(s.beats, s).map((b, i) => ({ ...b, t: i === 0 ? s.start : b.t }))

  const media = view.presenter.media
  const presenter = {
    kind: kind === 'audio' ? 'audio' : 'video',
    name: view.presenter.name ?? null,
    role: view.presenter.role ?? null,
    label: view.presenter.name && view.presenter.role ? `${view.presenter.name}, ${view.presenter.role}` : view.presenter.name ?? view.presenter.role ?? null,
    ownWords: kind === 'audio' ? LABEL.ownWords : null,
    rects: PRESENTER_RECTS,
  }
  const timeline = { duration, fps: FPS, size: SIZE, lines, scenes: tlScenes, captions, presenter, tier: view.tier, marker: view.marker ?? null, label: view.label, pace: paceSummary(pace) }
  const overlays = kind === 'audio' ? [] : presenterOverlays(timeline, segs, media.path)
  return { timeline, overlays, segs }
}

/** Beats for one presenter scene, with layouts. Every sentence starts a beat, so each cut in the take is also a change of layout. */
function presenterBeats(s, sc, view) {
  if (s.stageType === 'hook') return [{ type: 'presenter', layout: 'hook', brand: true, cue: null }]
  const beats = [...(s.beats ?? [])]
  const lineOf = (b) => s.lines.findIndex((l) => l.cueAt?.[b.cue])
  // A sentence that starts no beat continues the graphic before it in the next layout.
  s.lines.forEach((l, li) => {
    if (li === 0 || beats.some((b) => b.cue && lineOf(b) === li && l.cueAt[b.cue].ci === 0)) return
    const before = beats.filter((b) => b.cue == null || lineOf(b) < li || (lineOf(b) === li && l.cueAt[b.cue].ci === 0)).at(-1) ?? beats[0]
    if (!before) return
    const cue = `beat-s${li}`
    l.cueAt = { ...(l.cueAt ?? {}), [cue]: { ci: 0, frac: 0 } }
    sc.cues[cue] = sc.lines[li].start
    beats.push({ ...before, cue, cont: true })
  })
  const t = (b) => (b.cue == null ? -1 : sc.cues[b.cue] ?? -1)
  beats.sort((a, b) => t(a) - t(b))
  if (s.stageType === 'outro') {
    // The lesson beside the speaker, then the ask on the speaker alone.
    const ask = s.lines.findIndex((l) => l.ask)
    const out = beats.filter((b) => b.type === 'lesson' && !b.cont).map((b) => ({ ...b, layout: 'split-R' }))
    if (!out.length && view.lesson) out.push({ type: 'lesson', label: LABEL.lesson, parts: [view.lesson], layout: 'split-R', cue: null })
    if (ask >= 0) {
      const cue = `beat-ask`
      s.lines[ask].cueAt = { ...(s.lines[ask].cueAt ?? {}), [cue]: { ci: 0, frac: 0 } }
      sc.cues[cue] = sc.lines[ask].start
      out.push({ type: 'presenter', layout: 'speaker', cue })
    }
    return out.length ? out : [{ type: 'presenter', layout: 'speaker', cue: null }]
  }
  let k = 0
  return beats.map((b) => ({ ...b, layout: b.type === 'artifact' ? 'inset' : CYCLE[k++ % CYCLE.length] }))
}

/** Overlays of the take for every beat that shows the presenter, cut at the take's cuts. */
export function presenterOverlays(timeline, segs, path) {
  const all = timeline.scenes.flatMap((s) => (s.beats ?? []).map((b) => ({ ...b, sceneEnd: s.end })))
  const out = []
  all.forEach((b, i) => {
    const rect = PRESENTER_RECTS[b.layout]
    if (!rect) return
    const t0 = Math.max(0, b.t - 0.12)
    const t1 = Math.min(timeline.duration, (all[i + 1]?.t ?? b.sceneEnd) + 0.16)
    for (const r of takeRanges(segs, t0, t1)) {
      out.push({ path, in: r.in, dur: r.dur, start: r.start, show: r.start, hide: r3(r.start + r.dur), rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, fit: rect.fit, fadeIn: 0.24, fadeOut: 0.24, split: true })
    }
  })
  return out
}

/** Every spoken and caption string of a presenter timeline, for vetting (the stage adds its own on-screen texts). */
export function presenterTexts(timeline) {
  return [
    ...timeline.lines.flatMap((l) => [{ where: `speech.${l.id}`, text: l.text }, ...(l.say !== l.text ? [{ where: `speech.${l.id}.heard`, text: l.say }] : [])]),
    ...timeline.captions.map((c, i) => ({ where: `caption.${i + 1}`, text: c.text })),
  ]
}

/** Ingest a take: Whisper segments, sentences, and the audio at the output rate. */
export async function ingestTake(media, { workDir, log = console.log } = {}) {
  const p = probe(media.path)
  const segments = await transcribeTake(media.path, { workDir, log })
  const asrSamples = readAudio(media.path, ASR_RATE)
  const sentences = takeSentences(segments, asrSamples, ASR_RATE, p.duration)
  return { path: media.path, duration: p.duration, video: p.video, segments, sentences, samples: asrSamples, rate: ASR_RATE }
}

/** The full presenter plan for a tier: camera beats, screening, timeline, overlays and the audio track (written). */
export async function presenterPlan(view, { beats, external = null, workDir, log = console.log }) {
  const media = view.presenter.media
  const take = await ingestTake(media, { workDir, log })
  const screened = screenTake(take.sentences, beats, view)
  const notes = [...dropNotes(screened.dropped, view.tier)]
  const { timeline, overlays, segs } = presenterTimeline(view, take, screened, { kind: media.kind, notes, external })
  const full = readAudio(media.path, AUDIO_RATE)
  const track = cutAudio(full, segs, timeline.duration)
  writeWav(join(workDir, 'narration.wav'), track, AUDIO_RATE)
  if (media.kind === 'audio') timeline.presenter.env = envelope(track)
  writeFileSync(join(workDir, 'timeline.json'), JSON.stringify(timeline, null, 2))
  const words = timeline.lines.reduce((m, l) => m + wordCount(l.say), 0)
  const unaligned = screened.kept.filter((s) => !s.ref).length
  if (unaligned) notes.push(`presenter: ${unaligned} kept sentence(s) match no camera-script line; their captions use what was heard`)
  const missing = beats.filter((b) => !screened.kept.some((s) => s.beat === b.id)).map((b) => b.title)
  if (missing.length) notes.push(`presenter: the take has nothing for ${missing.join(', ')}`)
  return { take, screened, timeline, overlays, segs, notes, words, screenWordsMax: Math.max(0, ...timeline.captions.map((c) => screenWords(c.text))) }
}
