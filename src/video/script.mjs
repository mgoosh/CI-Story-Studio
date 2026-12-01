// Executive cut (about two minutes) in CI-format scene order, built only from the tier view.
// Each scene carries its on-screen data; each narration line carries its caption text (`text`, the written form),
// its spoken form (`say`), the plain spoken form used as the ASR reference (`plain`), caption chunks and reveal cues.
import { LABELS, copyright } from '../lib/brand.mjs'
import { numberTokens, squash, wordCount } from '../lib/text.mjs'

export const ORDER = ['title', 'challenge', 'before', 'approach', 'unlocks', 'results', 'quote', 'power', 'close']
export const PACE = { leadIn: 1.4, gap: 0.32, sceneGap: 0.6, tail: 5.2, syllablesPerSecond: 4.45, clipPre: 0.8, clipPost: 0.6, silentHold: 4 }
export const BUDGET = { maxWords: 300, targetSeconds: 128, minSeconds: 105, maxSeconds: 135 }
export const CAPTION = { max: 58, min: 12 }
const REQUIRED = 100

// ---------- spoken form ----------

export const DEFAULT_PRONUNCIATIONS = { gemba: 'ghemba', kaizen: 'kai zen', CI: 'C I', CISO: 'see so', SKU: 'skew', SKUs: 'skews' }

const SMALL = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const numberWord = (n) => (Number.isInteger(n) && n >= 0 && n <= 20 ? SMALL[n] : String(n))
const MAG = { k: 'thousand', K: 'thousand', M: 'million', B: 'billion', T: 'trillion', bn: 'billion', thousand: 'thousand', million: 'million', billion: 'billion', trillion: 'trillion' }
const CUR = { $: ['dollar', 'dollars'], '\u20AC': ['euro', 'euros'], '\u00A3': ['pound', 'pounds'] }
const UNIT = { GW: 'gigawatt', MW: 'megawatt', kW: 'kilowatt', GWh: 'gigawatt hour', MWh: 'megawatt hour', kWh: 'kilowatt hour' }
const plural = (word, n) => (Number(n) === 1 ? word : word.replace(/(hour|watt)$/, '$1s'))

/** Symbols and number forms as a listener should hear them ("68%" to "68 percent", "4x" to "four times"). */
export function plainSpoken(text) {
  let s = String(text ?? '')
  s = s.replace(/\band\/or\b/gi, 'and or')
  s = s.replace(/\s*&\s*/g, ' and ')
  s = s.replace(/\b(about|around|roughly|approximately|nearly|almost)\s+~\s?/gi, '$1 ')
  s = s.replace(/([$\u20AC\u00A3])\s?(\d+(?:\.\d+)?)\s?(thousand|million|billion|trillion|bn|K|k|M|B|T)\b/g, (_, c, n, m) => `${n} ${MAG[m]} ${CUR[c][1]}`)
  s = s.replace(/([$\u20AC\u00A3])(\d[\d,]*(?:\.\d+)?)/g, (_, c, n) => `${n} ${CUR[c][Number(n.replace(/,/g, '')) === 1 ? 0 : 1]}`)
  s = s.replace(/\b(\d+(?:\.\d+)?)(K|M|B|bn)\b/g, (_, n, m) => `${n} ${MAG[m]}`)
  s = s.replace(/(\d+(?:\.\d+)?)\s?%\+/g, 'over $1 percent')
  s = s.replace(/(\d+(?:\.\d+)?)\+(?=[\s,.;:)]|$)/g, 'more than $1')
  s = s.replace(/(^|[\s("\u201C])>=?\s?(?=[\d])/g, '$1more than ')
  s = s.replace(/(^|[\s("\u201C])<=?\s?(?=[\d])/g, '$1less than ')
  s = s.replace(/(^|[\s("\u201C])\u2265\s?(?=[\d])/g, '$1at least ')
  s = s.replace(/(^|[\s("\u201C])\u2264\s?(?=[\d])/g, '$1at most ')
  s = s.replace(/(^|[\s("\u201C])~\s?(?=[\d])/g, '$1about ')
  s = s.replace(/(\d)\s?%/g, '$1 percent')
  s = s.replace(/(\d)-(?=\d)/g, '$1 to ')
  s = s.replace(/(?<![\w.])(\d+(?:\.\d+)?)\s?[x\u00D7](?![A-Za-z0-9])/g, (_, n) => `${numberWord(Number(n))} times`)
  s = s.replace(/(\d+(?:\.\d+)?)\s?(GWh|MWh|kWh|GW|MW|kW)\b/g, (_, n, u) => `${n} ${plural(UNIT[u], n)}`)
  s = s.replace(/#(?=\d)/g, 'number ')
  s = s.replace(/\be\.g\.,?/gi, 'for example,').replace(/\bi\.e\.,?/gi, 'that is,').replace(/\bvs\.?(?=\s)/gi, 'versus').replace(/\betc\./gi, 'et cetera')
  return squash(s)
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Syllable respellings ("con toe so") read more fluently as one hyphenated word; spelled letters ("S D L") stay apart.
function respelling(value) {
  const parts = squash(value).split(' ')
  return parts.length > 1 && parts.every((p) => /^[A-Za-z]{2,}$/.test(p)) ? parts.join('-') : squash(value)
}

/** Pronunciation rules: the story's own map first, then defaults for words it does not cover. Longest first. */
export function pronunciationRules(pronunciations = {}) {
  const own = Object.entries(pronunciations ?? {})
  const covered = new Set(own.map(([k]) => k.toLowerCase()))
  const all = [...own, ...Object.entries(DEFAULT_PRONUNCIATIONS).filter(([k]) => !covered.has(k.toLowerCase()))]
  return all
    .sort((a, b) => b[0].length - a[0].length)
    .map(([word, say]) => ({ word, say: respelling(say), re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(word)}(?![\\p{L}\\p{N}])`, word === word.toLowerCase() ? 'giu' : 'gu') }))
}

/** The spoken form of a caption line: symbols to words, then pronunciation respellings. */
export function spoken(text, pronunciations = {}, rules = pronunciationRules(pronunciations)) {
  let s = plainSpoken(text)
  for (const r of rules) s = s.replace(r.re, r.say)
  return squash(s)
}

// ---------- caption chunks ----------

const CLAUSE = /^(because|which|while|but|so|then|where|when|until|since|instead|although|whereas|unless)$/i
const PHRASE = /^(from|to|for|in|on|at|by|through|into|across|over|under|about|around|after|before|during|without|with|within|the|a|an|every|each|all|their|its|our|this|that|these|those|who|how)$/i
const WEAK_END = /^(a|an|the|of|in|on|at|to|for|by|with|and|or|but|from|as|its|their|our|my|your|his|her|this|that|these|those|every|each|no|more|than|up)$/i

function breakCost(w, next) {
  let cost = /[.!?]["\u201D)]?$/.test(w) ? 0 : /[;:]$/.test(w) ? 0.8 : /,$/.test(w) ? 1.2 : CLAUSE.test(next) ? 2.4 : PHRASE.test(next) ? 3.5 : /^(and|or)$/i.test(next) ? 4 : 5
  if (WEAK_END.test(w.replace(/[^A-Za-z]/g, ''))) cost += 4
  if (/\d/.test(w) && !/[,.;:]$/.test(w)) cost += 3
  if (/^[A-Z]/.test(w) && /^[A-Z]/.test(next) && !/[,.;:]$/.test(w)) cost += 3
  return cost
}

/** Split a caption line into on-screen phrases (about `max` characters at most) that join back to the text. */
export function captionChunks(text, { max = CAPTION.max, min = CAPTION.min } = {}) {
  const t = squash(text)
  if (t.length <= max) return [t]
  const words = t.split(' ')
  let best = null
  let pos = 0
  for (let i = 0; i < words.length - 1; i++) {
    pos += words[i].length + 1
    const left = pos - 1
    const right = t.length - pos
    if (left < min || right < min) continue
    const cost = breakCost(words[i], words[i + 1]) + (5 * Math.abs(left - right)) / t.length
    if (!best || cost < best.cost) best = { cost, at: pos }
  }
  // A slightly long phrase reads better than a break inside a noun phrase.
  if (!best || (t.length <= max + 8 && best.cost >= 4.5)) return [t]
  return [...captionChunks(t.slice(0, best.at - 1), { max, min }), ...captionChunks(t.slice(best.at), { max, min })]
}

/** Index of the chunk that contains `needle`, searching from character offset `from`. Returns { index, offset } or null. */
function chunkOf(chunks, text, needle, from = 0) {
  const at = text.indexOf(needle, from)
  if (at < 0) return null
  let end = 0
  for (let i = 0; i < chunks.length; i++) {
    end += chunks[i].length + (i ? 1 : 0)
    if (at < end) return { index: i, offset: at + needle.length }
  }
  return { index: chunks.length - 1, offset: at + needle.length }
}

// ---------- duration estimate ----------

export function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z0-9.]/g, '')
  if (!w) return 0
  if (/\d/.test(w)) return Math.max(1, Math.round(w.replace(/\D/g, '').length * 1.7) + (w.includes('.') ? 1 : 0))
  let n = (w.match(/[aeiouy]+/g) ?? []).length
  if (n > 1 && /e$/.test(w) && !/le$/.test(w)) n--
  if (n > 1 && /[^td]ed$/.test(w)) n--
  return Math.max(1, n)
}

/** Rough seconds for Kokoro to speak `say` at `speed` (calibrated on af_heart). */
export function estimateSeconds(say, speed = 1) {
  const words = squash(say).split(' ').filter(Boolean)
  const syl = words.reduce((n, w) => n + syllables(w), 0)
  const commas = (say.match(/[,;:]/g) ?? []).length
  const stops = Math.max(0, (say.match(/[.!?](\s|$)/g) ?? []).length - 1)
  return syl / (PACE.syllablesPerSecond * speed) + commas * 0.16 + stops * 0.3 + 0.05
}

// ---------- text helpers ----------

export function sentences(text) {
  return squash(text).split(/(?<=[.!?]["\u201D)]?)\s+(?=["\u201C(]?[A-Z0-9])/).filter(Boolean)
}
const endStop = (s) => (/[.!?:]["\u201D)]?$/.test(s) ? s : `${s.replace(/[,;]$/, '')}.`)
const COMMON_STARTERS = new Set('a an the this that these those it its they their there we our you your each every all most many some no nobody none one two three four five few several people teams team manual'.split(' '))

/** Lowercase the first word when it is clearly not a name (a common word, or seen in lowercase elsewhere). */
function lowerFirst(s, corpus) {
  const m = s.match(/^([A-Z][a-z]+)(?![\p{L}\p{N}])/u)
  if (!m) return null
  const lw = m[1].toLowerCase()
  if (COMMON_STARTERS.has(lw) || new RegExp(`(^|[^\\p{L}])${lw}(?![\\p{L}])`, 'u').test(corpus)) return lw + s.slice(m[1].length)
  return null
}

function articleFor(display, label) {
  if (!/^(reduction|increase|improvement|decrease|drop|cut|gain|rise|boost|jump|lift|lower|higher|faster|shorter|savings?)\b/i.test(label)) return ''
  if (/^~/.test(display)) return ''
  const n = display.replace(/^[^\d]+/, '')
  return /^(8|11|18)(\D|$)|^8\d/.test(n) && !/^[<>]/.test(display) ? 'an ' : 'a '
}

/** "Partner Operations leader, Microsoft" to "a Partner Operations leader at Microsoft". */
function attributionPhrase(attribution) {
  let s = squash(attribution)
  const parts = s.split(', ')
  if (parts.length === 2 && /^[A-Z][\w&.]*( [A-Z][\w&.]*)?$/.test(parts[1])) s = `${parts[0]} at ${parts[1]}`
  if (/^(a|an|the|one)\s/i.test(s)) return s.replace(/^(\w+)/, (w) => w.toLowerCase())
  return `${/^[AEIO]/i.test(s) ? 'an' : 'a'} ${s}`
}

export function quoteLeadIn(q) {
  if (q.name) return `In the words of ${q.name}:`
  if (!q.attribution || q.attribution === 'Microsoft') return "In the team's words:"
  return `In the words of ${attributionPhrase(q.attribution)}:`
}

export function parseTime(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  const parts = String(v).trim().split(':').map(Number)
  if (parts.some((p) => Number.isNaN(p))) return null
  return parts.reduce((a, p) => a * 60 + p, 0)
}

const norm = (s) => squash(s).toLowerCase().replace(/[^a-z0-9 ]/g, '')

// ---------- scenes ----------

function media(m) {
  return m ? { mediaId: m.id, path: m.path, caption: m.caption ?? null } : null
}

function sceneData(type, view, mediaItem) {
  switch (type) {
    case 'title': return { label: view.label, title: view.title, summary: view.summary }
    case 'challenge': {
      const stats = (view.challenge.metrics ?? []).filter((m) => m.display).slice(0, 2).map((m) => ({ display: m.display, label: m.label }))
      const visual = mediaItem && ['image', 'screenshot', 'photo'].includes(mediaItem.kind) ? media(mediaItem) : stats.length ? null : media(view.challengeVisual)
      return { heading: view.challenge.heading, points: view.challenge.points.slice(0, 4), stats: visual ? [] : stats, visual }
    }
    case 'before': return view.before ? { heading: view.before.heading, points: view.before.points.slice(0, 4) } : null
    case 'approach': return { heading: view.approach.heading, methods: view.approach.methods.slice(0, 6).map((m) => ({ key: m.method, name: m.name, text: m.text })) }
    case 'unlocks': return view.unlocks ? { heading: view.unlocks.heading, items: view.unlocks.items.slice(0, 4).map((u) => ({ title: u.title, text: u.text, kind: u.kind })) } : null
    case 'results': return { heading: view.results.heading, headline: view.headline, metrics: view.results.hero.slice(0, 3).map((m) => ({ id: m.id, display: m.display, label: m.label })), changePoints: view.results.changePoints.slice(0, 2) }
    case 'quote': {
      const q = view.quotes.opening
      if (!q) return null
      const photo = mediaItem?.kind === 'photo' ? mediaItem : view.quotePhoto?.kind === 'photo' ? view.quotePhoto : null
      return { quoteId: q.id, text: q.text, name: q.name, role: q.name ? q.role : null, attribution: q.name ? null : q.attribution, photo: media(photo) }
    }
    case 'power': return view.powerOfCi ? { heading: view.powerOfCi.heading, items: view.powerOfCi.items.slice(0, 4).map((p) => ({ lead: p.lead, text: p.text, pillar: p.pillar?.id ?? null })) } : null
    case 'close': return { label: view.label, title: view.title, headline: view.headline, marker: view.marker, copyright: copyright(view.year) }
    default: return null
  }
}

function clipScene(view, m, notes) {
  if (!m) return null
  if (m.kind !== 'video-clip') {
    notes.push(`media '${m.id}' is a ${m.kind}, not a video-clip: not cut in`)
    return null
  }
  const ref = m.clip?.quote ?? null
  const q = view.quotes.all.find((x) => x.id === ref) ?? (ref ? view.quotes.all.find((x) => norm(x.text) === norm(ref)) : null) ?? null
  const transcript = q ? q.text : ref && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(ref) ? squash(ref) : null
  if (ref && !q && view.tier === 'external' && transcript) notes.push(`clip '${m.id}': its transcript is free text, not a spec quote; names in the entity map were genericized, but vet the caption text`)
  return {
    type: 'clip',
    data: {
      eyebrow: 'In their words',
      name: q?.name ?? null,
      role: q?.name ? q.role : null,
      attribution: q ? (q.name ? null : q.attribution) : m.caption,
      transcript,
      quoteId: q?.id ?? null,
      mediaId: m.id,
      path: m.path,
      in: parseTime(m.clip?.in) ?? 0,
      out: parseTime(m.clip?.out),
    },
    lines: [],
  }
}

/** Generated narration candidates for one scene, each with a priority (higher stays longer under the budget). */
function generatedLines(type, view, corpus) {
  const L = (text, priority, extra = {}) => ({ text: endStop(squash(text)), priority, ...extra })
  // Sentences that carry a number are the evidence an executive remembers, so they outrank connective sentences.
  const ranked = (paras, ranks) => paras.flatMap((p) => sentences(p)).map((s, i) => L(s, i === 0 ? ranks[0] : Math.min(ranks[0] - 1, ranks[Math.min(i, ranks.length - 1)] + (numberTokens(s).length ? 15 : 0))))
  switch (type) {
    case 'title': return [L(view.summary, REQUIRED)]
    case 'challenge':
      return view.challenge.summary.length ? ranked(view.challenge.summary, [REQUIRED, 75, 64, 50, 32, 20]) : view.challenge.points.map((p, i) => L(p, i ? 70 - i * 12 : REQUIRED))
    case 'before':
      // Each beat's lead line outranks every secondary sentence, so a tight budget never drops a whole CI beat.
      return (view.before?.points ?? []).map((p, i) => {
        const lowered = i === 0 ? lowerFirst(squash(p), corpus) : null
        return L(lowered ? `Before, ${lowered}` : p, [81, 45, 25, 15][Math.min(i, 3)])
      })
    case 'approach': {
      if (view.approach.summary.length) return ranked(view.approach.summary, [REQUIRED, 80, 62, 48, 30, 18])
      const parts = view.approach.methods.map((m) => lowerFirst(m.text, corpus) ?? m.text)
      if (!parts.length) return []
      const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')}${parts.length > 2 ? ',' : ''} and ${parts.at(-1)}` : parts[0]
      return [L(`The team ${list}`, REQUIRED)]
    }
    case 'unlocks':
      return (view.unlocks?.items ?? []).flatMap((u, i) => sentences(u.text).map((s, k) => L(s, [82, 56, 34, 15][Math.min(i, 3)] - k * 20, k === 0 ? { cue: `item-${i}` } : {})))
    case 'results': {
      const hero = view.results.hero.slice(0, 3)
      const lines = []
      if (hero.length) {
        const phrase = (m) => `${articleFor(m.display, m.label)}${m.display} ${m.label}`
        const items = hero.map(phrase)
        const sep = items.some((x) => x.includes(',')) ? '; ' : ', '
        const list = items.length === 1 ? items[0] : items.length === 2 ? `${items[0]}${sep === '; ' ? ';' : ''} and ${items[1]}` : `${items.slice(0, -1).join(sep)}${sep.trim()} and ${items.at(-1)}`
        lines.push(L(`${hero.length > 1 ? 'The results' : 'The result'}: ${list}`, REQUIRED, { cues: hero.map((m, i) => ({ name: `metric-${i}`, needle: m.display })), post: 0.5 }))
      }
      const heroNums = new Set(hero.flatMap((m) => numberTokens(`${m.display} ${m.label}`).map((t) => t.norm)))
      const summary = view.results.summary.flatMap((p) => sentences(p)).filter((s) => !numberTokens(s).some((t) => heroNums.has(t.norm)))
      summary.forEach((s, i) => lines.push(L(s, [85, 42, 25][Math.min(i, 2)])))
      return lines
    }
    case 'quote': {
      const q = view.quotes.opening
      if (!q) return []
      return [L(quoteLeadIn(q), 90, { group: 'quote', post: 0.1 }), L(q.text, 90, { group: 'quote', cue: 'quote', post: 0.7 })]
    }
    case 'power': {
      const items = (view.powerOfCi?.items ?? []).flatMap((p, i) => sentences(p.text).map((s, k) => L(s, [83, 50, 30, 15][Math.min(i, 3)] - k * 18, k === 0 ? { cue: `item-${i}` } : {})))
      return view.next ? [...items, L(view.next, 40)] : items
    }
    default: return []
  }
}

function finishLine(line, id, rules) {
  const text = squash(line.text)
  const chunks = captionChunks(text)
  const cues = {}
  let from = 0
  for (const c of line.cues ?? []) {
    const hit = chunkOf(chunks, text, c.needle, from)
    if (hit) {
      cues[c.name] = hit.index
      from = hit.offset
    }
  }
  if (line.cue) cues[line.cue] = 0
  return {
    id,
    text,
    say: spoken(text, null, rules),
    plain: plainSpoken(text),
    chunks,
    cues,
    pre: line.pre ?? 0,
    post: line.post ?? 0,
    priority: line.priority,
    group: line.group ?? null,
    authored: !!line.authored,
  }
}

/** Estimated running time of a script (seconds). */
export function estimateScript(scenes, speed = 1) {
  let t = PACE.leadIn
  scenes.forEach((s, i) => {
    if (i > 0) t += PACE.sceneGap
    if (s.type === 'clip') {
      const d = s.data.out != null ? s.data.out - s.data.in : 15
      t += PACE.clipPre + d + PACE.clipPost
      return
    }
    if (!s.lines.length && s.type !== 'close') t += s.type === 'title' ? 3.5 : PACE.silentHold
    for (const l of s.lines) t += l.pre + estimateSeconds(l.say ?? spoken(l.text), speed) + l.post + PACE.gap
    t += s.post ?? 0
  })
  return t + PACE.tail
}

const scriptWords = (scenes) => scenes.reduce((n, s) => n + s.lines.reduce((m, l) => m + wordCount(l.text), 0), 0)

/**
 * Scenes for the executive cut. Options: { maxWords, targetSeconds } (the budget; optional material is dropped in
 * priority order until both hold). Returns { scenes, words, estSeconds, dropped, notes, voice, speed, tier, marker }.
 */
export function buildScript(view, { maxWords = BUDGET.maxWords, targetSeconds = BUDGET.targetSeconds } = {}) {
  const v = view.formats?.video ?? {}
  const rules = pronunciationRules(v.pronunciations)
  const notes = []
  const corpus = JSON.stringify([view.summary, view.challenge, view.before, view.approach, view.unlocks, view.results.summary, view.powerOfCi, view.next])
  const authored = (v.script ?? []).filter((s) => s && s.scene)
  let scenes

  if (authored.length) {
    scenes = authored.map((a) => {
      const m = a.media ? view.media.byId[a.media] : null
      if (a.media && !m) notes.push(`script scene '${a.scene}': media '${a.media}' is not available in the ${view.tier} tier`)
      if (a.scene === 'clip') {
        const c = clipScene(view, m, notes)
        return c ? { ...c, lines: [] , authoredLines: a.lines } : null
      }
      const data = sceneData(a.scene, view, m) ?? { heading: LABELS[a.scene === 'power' ? 'powerOfCi' : a.scene] ?? null }
      return { type: a.scene, data, lines: a.lines.map((text) => ({ text: endStop(squash(text)), priority: REQUIRED, authored: true })), authored: true }
    }).filter(Boolean)
    if (scenes[0]?.type !== 'title') scenes.unshift({ type: 'title', data: sceneData('title', view), lines: [] })
    if (scenes.at(-1)?.type !== 'close') scenes.push({ type: 'close', data: sceneData('close', view), lines: [] })
    for (const s of scenes) {
      if (s.type !== 'results' || !s.data.metrics) continue
      for (const l of s.lines) l.cues = s.data.metrics.map((m, i) => ({ name: `metric-${i}`, needle: m.display }))
    }
    for (const s of scenes) if (s.type === 'clip' && s.authoredLines?.length) notes.push(`script scene 'clip' has narration lines; the clip plays its own audio, so they were not used`)
  } else {
    scenes = ORDER.map((type) => {
      const data = sceneData(type, view)
      if (!data && !['title', 'close'].includes(type)) return null
      return { type, data, lines: generatedLines(type, view, corpus) }
    }).filter((s) => s && (s.lines.length || ['title', 'close', 'power'].includes(s.type)))
  }

  // Real clips: one that carries the opening quote replaces the narrated quote scene; others follow the results.
  const placed = new Set(scenes.filter((s) => s.type === 'clip').map((s) => s.data.mediaId))
  for (const id of v.clips ?? []) {
    if (placed.has(id)) continue
    const m = view.media.byId[id]
    if (!m) { notes.push(`clip '${id}' is not available in the ${view.tier} tier (tiers or consent): skipped`); continue }
    const c = clipScene(view, m, notes)
    if (!c) continue
    const qi = scenes.findIndex((s) => s.type === 'quote')
    const covers = qi >= 0 && view.quotes.opening && (c.data.quoteId === view.quotes.opening.id || (c.data.transcript && norm(c.data.transcript).includes(norm(view.quotes.opening.text))))
    if (covers) scenes.splice(qi, 1, c)
    else {
      const ri = scenes.findIndex((s) => s.type === 'results')
      const at = ri >= 0 ? ri + 1 : scenes.findIndex((s) => ['quote', 'power', 'close'].includes(s.type))
      scenes.splice(at < 0 ? scenes.length - 1 : at, 0, c)
    }
    placed.add(id)
  }

  // Line ids, spoken forms, chunks, cues.
  const finish = () => {
    const count = {}
    for (const s of scenes) {
      count[s.type] = (count[s.type] ?? 0) + 1
      s.id = s.type === 'clip' ? `clip-${count[s.type]}` : s.type
      s.lines = s.lines.map((l, i) => (l.id ? l : finishLine(l, `${s.id}-${i + 1}`, rules)))
    }
  }
  finish()
  for (const s of scenes) if (s.type === 'results') s.post = 0.4

  // Budget: drop the lowest-priority optional lines (later lines first on ties) until words and time fit.
  const dropped = []
  const speed = v.speed ?? 1
  const over = () => scriptWords(scenes) > maxWords || estimateScript(scenes, speed) > targetSeconds
  while (over()) {
    let pick = null
    scenes.forEach((s, si) => s.lines.forEach((l, li) => {
      if (l.priority >= REQUIRED || l.authored) return
      if (!pick || l.priority < pick.l.priority || (l.priority === pick.l.priority && si * 100 + li > pick.si * 100 + pick.li)) pick = { s, l, si, li }
    }))
    if (!pick) {
      notes.push(`script is over budget (${scriptWords(scenes)} words, about ${Math.round(estimateScript(scenes, speed))}s) with only required lines left`)
      break
    }
    const group = pick.l.group
    for (const s of scenes) {
      const gone = s.lines.filter((l) => l === pick.l || (group && l.group === group))
      for (const l of gone) dropped.push({ scene: s.id, id: l.id, text: l.text, priority: l.priority })
      s.lines = s.lines.filter((l) => !gone.includes(l))
    }
    scenes = scenes.filter((s) => s.lines.length || ['title', 'close', 'power', 'clip'].includes(s.type) || s.authored)
  }

  const words = scriptWords(scenes)
  return {
    tier: view.tier,
    marker: view.marker ?? null,
    label: view.label,
    voice: v.voice ?? 'af_heart',
    speed,
    authored: authored.length > 0,
    scenes: scenes.map((s) => ({ id: s.id, type: s.type, data: s.data, lines: s.lines, post: s.post ?? 0 })),
    words,
    estSeconds: Math.round(estimateScript(scenes, speed) * 10) / 10,
    dropped,
    notes,
  }
}

/** Every on-screen string in the scene data (the stage renders nothing else), as [{where, text}]. */
export function screenTexts(script) {
  const out = []
  const skip = new Set(['path', 'mediaId', 'quoteId', 'key', 'kind', 'pillar', 'id', 'in', 'out', 'photo'])
  const walk = (v, where) => {
    if (typeof v === 'string') { if (v.trim()) out.push({ where, text: v }) }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!skip.has(k)) walk(x, `${where}.${k}`)
  }
  for (const s of script.scenes) {
    if (s.type === 'clip') walk({ eyebrow: s.data.eyebrow, name: s.data.name, role: s.data.role, attribution: s.data.attribution }, `screen.${s.id}`)
    else walk(s.data, `screen.${s.id}`)
  }
  if (script.marker) out.push({ where: 'screen.marker', text: script.marker })
  return out
}
