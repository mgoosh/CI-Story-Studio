// Narration: synthesizes each line with Kokoro (cached by voice, speed and spoken text), lays the script out on the
// timeline (clip scenes play their own audio while the narration pauses), times each caption phrase by snapping to
// real pauses in the audio, and checks every line with Whisper. Writes narration.wav (24 kHz mono) and timeline.json.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getASR, getTTS, pauses, probe, readAudio, speechBounds, wer, writeWav } from './audio.mjs'
import { PACE, captionChunks, plainSpoken, syllables, timingOf } from './script.mjs'

export const SR = 24000
export const FPS = 30
export const SIZE = { w: 1920, h: 1080 }
export const CLIP_RECT = { x: 120, y: 150, w: 1280, h: 720 }

const hash = (...parts) => createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 14)
const r3 = (v) => Math.round(v * 1000) / 1000

/** Our own 16-bit mono WAVs, read without spawning ffmpeg. */
function readWav(path) {
  const b = readFileSync(path)
  const rate = b.readUInt32LE(24)
  let off = 12
  while (off < b.length - 8 && b.toString('latin1', off, off + 4) !== 'data') off += 8 + b.readUInt32LE(off + 4)
  const n = b.readUInt32LE(off + 4) / 2
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = b.readInt16LE(off + 8 + i * 2) / 0x8000
  return { samples: out, rate }
}

/** Synthesize every line that is not cached yet. Returns Map(lineId, { file, key, samples, dur }). */
export async function synthesize(script, { workDir, log = console.log }) {
  const dir = join(workDir, 'tts-cache')
  mkdirSync(dir, { recursive: true })
  let tts = null
  let made = 0
  const out = new Map()
  for (const s of script.scenes) {
    for (const l of s.lines) {
      const key = hash(script.voice, script.speed, l.say)
      const file = join(dir, `${key}.wav`)
      if (!existsSync(file)) {
        tts ??= await getTTS()
        const audio = await tts.generate(l.say, { voice: script.voice, speed: script.speed })
        writeWav(file, audio.audio, audio.sampling_rate)
        made++
      }
      const { samples, rate } = readWav(file)
      if (rate !== SR) throw new Error(`unexpected TTS sample rate ${rate}`)
      const [a, b] = speechBounds(samples, SR)
      out.set(l.id, { file, key, samples: samples.subarray(a, b), dur: (b - a) / SR })
    }
  }
  if (made) log(`  synthesized ${made} line(s) with ${script.voice}`)
  return out
}

/** Rough spoken weight of a caption phrase, so phrase boundaries can be estimated before snapping to pauses. */
function weight(text) {
  const syl = plainSpoken(text).split(/\s+/).reduce((n, w) => n + syllables(w), 0)
  return Math.max(1, syl) + (/[,.;:?!]["\u201D)]?$/.test(text.trim()) ? 1.2 : 0)
}

/** Phrase timing inside one clip of speech: weight estimate, snapped to the nearest real pause. */
export function chunkTimes(chunks, samples, dur, rate = SR) {
  const ws = chunks.map(weight)
  const total = ws.reduce((a, b) => a + b, 0)
  const ps = pauses(samples, rate)
  const bounds = [0]
  let acc = 0
  for (let i = 0; i < chunks.length - 1; i++) {
    acc += ws[i]
    const est = (dur * acc) / total
    const near = ps.filter((p) => Math.abs(p.center - est) < 0.5 && p.center > bounds.at(-1) + 0.25 && p.center < dur - 0.25)
    near.sort((a, b) => Math.abs(a.center - est) - Math.abs(b.center - est))
    bounds.push(near.length ? near[0].center : est)
  }
  bounds.push(dur)
  return chunks.map((text, i) => ({ text, from: bounds[i], to: bounds[i + 1] }))
}

/** Probe each clip scene: duration, trim window, audio, and caption timing for its transcript. */
export function clipInfo(script) {
  const info = new Map()
  for (const s of script.scenes) {
    if (s.type !== 'clip') continue
    const p = probe(s.data.path)
    const start = Math.max(0, Math.min(s.data.in ?? 0, p.duration))
    const end = Math.min(p.duration, s.data.out ?? p.duration)
    const dur = Math.floor(Math.max(0.5, end - start) * FPS) / FPS
    let chunks = []
    if (s.data.transcript) {
      const texts = captionChunks(s.data.transcript)
      if (p.audio) {
        const samples = readAudio(s.data.path, SR, { start, dur })
        const [a, b] = speechBounds(samples, SR, 0.01)
        const body = samples.subarray(a, b)
        chunks = chunkTimes(texts, body, body.length / SR).map((c) => ({ ...c, from: c.from + a / SR, to: c.to + a / SR }))
      } else {
        chunks = chunkTimes(texts, new Float32Array(0), dur)
      }
    }
    info.set(s.id, { path: s.data.path, in: start, dur, hasAudio: p.audio, size: p.video, chunks })
  }
  return info
}

/** Beats with start times: each starts on its cue; the first starts with its scene. Part cues become times too. */
export function resolveBeats(beats = [], sc) {
  return beats.map((b, i) => ({
    ...b,
    t: i === 0 || b.cue == null || sc.cues[b.cue] == null ? sc.start : sc.cues[b.cue],
    ...(b.partCues ? { partTimes: b.partCues.map((n) => sc.cues[n] ?? null) } : {}),
  }))
}

/** Place scenes, lines, caption phrases, cues and beats on the timeline (with the script's pace gaps). */
export function layout(script, audio, clips) {
  const P = timingOf(script.pace)
  const lines = []
  const scenes = []
  const captions = []
  let t = P.leadIn
  script.scenes.forEach((s, si) => {
    if (si > 0) t += P.sceneGap
    const sc = { id: s.id, type: s.type, start: t, data: s.data, lines: [], cues: {} }
    if (s.type === 'clip') {
      const c = clips.get(s.id)
      t += P.clipPre
      sc.clip = { start: r3(t), dur: c.dur, in: c.in, hasAudio: c.hasAudio, rect: CLIP_RECT }
      for (const ch of c.chunks) captions.push({ text: ch.text, start: r3(t + ch.from), end: r3(t + ch.to), clip: s.id })
      t += c.dur + P.clipPost
    } else if (!s.lines.length && s.type !== 'close') {
      t += s.type === 'hook' ? 3.5 : P.silentHold
    }
    for (const l of s.lines) {
      t += l.pre
      const a = audio.get(l.id)
      const entry = { id: l.id, scene: s.id, text: l.text, say: l.say, plain: l.plain, start: r3(t), end: r3(t + a.dur), chunks: [] }
      for (const ch of chunkTimes(l.chunks, a.samples, a.dur)) {
        const cap = { text: ch.text, start: r3(t + ch.from), end: r3(t + ch.to) }
        entry.chunks.push(cap)
        captions.push(cap)
      }
      for (const [name, idx] of Object.entries(l.cues)) sc.cues[name] = entry.chunks[idx].start
      // Beat cues: a phrase and an offset into it (a quote sentence can start mid-phrase).
      for (const [name, at] of Object.entries(l.cueAt ?? {})) {
        const c = entry.chunks[at.ci] ?? entry.chunks.at(-1)
        sc.cues[name] = r3(c.start + (at.frac ?? 0) * (c.end - c.start))
      }
      lines.push(entry)
      sc.lines.push({ id: l.id, start: entry.start, end: entry.end })
      t += a.dur + l.post + P.gap
    }
    t += s.post ?? 0
    sc.start = r3(sc.start)
    sc.beats = resolveBeats(s.beats, sc)
    scenes.push(sc)
  })
  const last = scenes.at(-1)
  // A narrated close (the CI lesson) holds briefly after its last word; a silent close holds a few seconds.
  const end = last.type === 'close' ? (last.lines.length ? t - P.gap + P.tail : last.start + P.closeHold) : t + P.tail
  const duration = Math.ceil(end * FPS) / FPS
  scenes.forEach((s, i) => (s.end = r3(i + 1 < scenes.length ? scenes[i + 1].start : duration)))
  // A clip shows its first frame once its frame has animated in, and holds its last frame until the next scene
  // has dissolved over it (the stage starts the next scene 0.5 s before its start).
  for (const s of scenes) if (s.clip) Object.assign(s.clip, { show: r3(s.start + 0.35), hide: r3(s.end - 0.15) })
  return { duration, fps: FPS, size: SIZE, lines, scenes, captions }
}

/** Synthesize, lay out, write narration.wav and timeline.json. Returns { timeline, audio, clips, stats }. */
export async function narrate(script, { workDir, log = console.log }) {
  const audio = await synthesize(script, { workDir, log })
  const clips = clipInfo(script)
  const tl = layout(script, audio, clips)
  const timeline = { ...tl, tier: script.tier, marker: script.marker, label: script.label, voice: script.voice, speed: script.speed, pace: script.pace ?? null }
  const track = new Float32Array(Math.ceil(timeline.duration * SR))
  for (const l of timeline.lines) track.set(audio.get(l.id).samples, Math.round(l.start * SR))
  writeWav(join(workDir, 'narration.wav'), track, SR)
  writeFileSync(join(workDir, 'timeline.json'), JSON.stringify(timeline, null, 2))
  const words = timeline.lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0)
  const speech = timeline.lines.reduce((n, l) => n + (l.end - l.start), 0)
  return { timeline, audio, clips, stats: { duration: timeline.duration, words, speech, wpm: speech ? Math.round((words / speech) * 60) : 0, lines: timeline.lines.length } }
}

/** Human-readable timeline summary. */
export function describe(timeline, stats) {
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
  const out = [`duration ${timeline.duration.toFixed(2)}s (${mmss(timeline.duration)}), ${stats.lines} lines, ${stats.words} words, speech ${stats.speech.toFixed(1)}s (${stats.wpm} wpm)`]
  for (const s of timeline.scenes) out.push(`  scene ${s.id.padEnd(10)} ${s.start.toFixed(2).padStart(7)} to ${s.end.toFixed(2).padStart(7)}  (${(s.end - s.start).toFixed(1)}s)`)
  return out.join('\n')
}

/** Whisper check of every narration line (and clip transcript) against its plain spoken form. Results are cached. */
export async function checkLines(timeline, audio, clips, { workDir, log = console.log }) {
  const cacheFile = join(workDir, 'tts-cache', 'asr.json')
  const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {}
  let asr = null
  const hear = async (key, load) => {
    if (cache[key] == null) {
      asr ??= await getASR()
      cache[key] = (await asr(load())).text.trim()
    }
    return cache[key]
  }
  const results = []
  for (const l of timeline.lines) {
    const a = audio.get(l.id)
    const heard = await hear(a.key, () => readAudio(a.file, 16000))
    results.push({ id: l.id, wer: wer(l.plain, heard), said: l.plain, heard })
  }
  for (const s of timeline.scenes) {
    const c = clips.get(s.id)
    if (!c?.hasAudio || !s.data.transcript) continue
    const heard = await hear(`clip|${c.path}|${c.in}|${c.dur}`, () => readAudio(c.path, 16000, { start: c.in, dur: c.dur }))
    results.push({ id: s.id, wer: wer(plainSpoken(s.data.transcript), heard), said: s.data.transcript, heard, clip: true })
  }
  writeFileSync(cacheFile, JSON.stringify(cache, null, 1))
  const flagged = results.filter((r) => r.wer > 0.1)
  const worst = results.reduce((m, r) => Math.max(m, r.wer), 0)
  log(`  per-line ASR: worst WER ${worst.toFixed(2)}; ${flagged.length} of ${results.length} line(s) above 0.10`)
  for (const f of flagged) log(`    ${f.id} WER ${f.wer.toFixed(2)}\n      said: ${f.said}\n     heard: ${f.heard}`)
  return { worst, flagged, results }
}
