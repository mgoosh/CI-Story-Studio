// Executive cut (about two minutes) in CI-format scene order, built only from the tier view. It opens on a hook (no
// title card) and closes on the CI lesson. Each scene plays as single-focus beats keyed to its narration (beats.mjs).
// Each narration line carries its caption text (`text`, the written form), its spoken form (`say`), the plain spoken
// form used as the ASR reference (`plain`), caption chunks and reveal cues; each beat names the cue it starts on.
import { LABELS, copyright } from '../lib/brand.mjs'
import { numberTokens, squash, wordCount } from '../lib/text.mjs'
import { HOLD, LABEL, coverage, iconFor, planBeats, screenParts, screenWords, shortLabel, similarity, SCREEN_WORDS } from './beats.mjs'

export const ORDER = ['hook', 'challenge', 'before', 'approach', 'unlocks', 'results', 'quote', 'power', 'close']
// leadIn: narration starts this soon after the first frame. tail: hold after the last line; closeHold: a silent close.
export const PACE = { leadIn: 0.35, gap: 0.32, sceneGap: 0.6, tail: 2.6, closeHold: 4, syllablesPerSecond: 4.45, clipPre: 0.8, clipPost: 0.6, silentHold: 4 }
export const BUDGET = { maxWords: 300, targetSeconds: 128, minSeconds: 105, maxSeconds: 135 }

// Pace profiles (formats.video.pace). The first cuts copied the explainer references (a new card about every three
// seconds), which the December 2026 sprint review found a little too punchy for an executive story. `measured`, the
// default, leaves a little more air between lines and scenes, keeps each card up long enough to land and a real
// artifact long enough to read, and moves without overshoot; the voice keeps its natural speed, so the two minutes
// still carry every CI beat. `punchy` keeps the explainer pace for a short social or mobile cut. gap and sceneGap
// override PACE; hold drives the beat planner; fade and calm drive the stage; quoteWords caps a quote card (a calm cut
// shows a quote a sentence at a time); qa sets the pace targets the build reports against (a quote read a sentence at a
// time on one card changes text but barely the frame, so the measured hold limit leaves room for it).
export const PACES = {
  measured: { speed: 1, gap: 0.45, sceneGap: 0.9, hold: { max: 9, min: 3.4, artifact: 6.5, tail: 1, thin: true }, fade: 0.55, calm: true, quoteWords: 24, qa: { minPerMinute: 6, maxHold: 18 } },
  punchy: { speed: 1, gap: PACE.gap, sceneGap: PACE.sceneGap, hold: HOLD, fade: 0.28, calm: false, quoteWords: SCREEN_WORDS, qa: { minPerMinute: 15, maxHold: 10 } },
}
export const DEFAULT_PACE = 'measured'
/** A pace profile by name, with its name; a missing or unknown name gets the default. */
export function paceFor(name) {
  const key = PACES[name] ? name : DEFAULT_PACE
  return { name: key, ...PACES[key] }
}
/** What the narration timeline, the stage and the pace QA need from a profile (scripts and timelines carry it). */
export const paceSummary = (p) => ({ name: p.name, gap: p.gap, sceneGap: p.sceneGap, fade: p.fade, calm: p.calm, quoteWords: p.quoteWords, qa: p.qa })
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
  s = s.replace(/\b(\d+(?:\.\d+)?)(K|M|B|bn)\+(?=[\s,.;:)]|$)/g, (_, n, m) => `more than ${n} ${MAG[m]}`)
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
  if (/^[~<>\u2264\u2265]/.test(display)) return ''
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

// ---------- hook ----------

const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** Challenge sentences in narration order: summary sentences, or the points (with their index) when there is no summary. */
function challengeSentences(view) {
  const summary = view.challenge.summary.flatMap((p) => sentences(p))
  return summary.length ? summary.map((s) => ({ s })) : view.challenge.points.map((p, i) => ({ s: endStop(squash(p)), item: i }))
}

/**
 * How far a challenge metric sits from where the work ended up (0 to 1): its own before and after, a result metric
 * that starts from its value, a share of a whole, or a multiple. Durations and counts with nothing to compare score 0.5.
 */
export function gapScore(m, view) {
  const rel = (a, b) => (Math.max(Math.abs(a), Math.abs(b)) ? Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)) : 0)
  if (m.baseline?.value != null && m.after?.value != null) return rel(Number(m.baseline.value), Number(m.after.value))
  const v = m.value != null ? Number(m.value) : Number(numberTokens(m.display ?? '')[0]?.norm)
  const pair = Number.isFinite(v) ? (view.metrics ?? []).find((r) => r.id !== m.id && r.baseline?.value != null && r.after?.value != null && Number(r.baseline.value) === v) : null
  if (pair) return rel(Number(pair.baseline.value), Number(pair.after.value))
  if (m.kind === 'percent' && Number.isFinite(v)) return Math.min(1, Math.abs(v) / 100)
  if (m.kind === 'multiplier' && v > 1) return 1 - 1 / v
  return 0.5
}

/** A stat card for a metric: the tier display, a label of 8 words or fewer, and a source line. */
export function statCard(m, view) {
  return {
    metricId: m.id,
    display: m.display,
    label: shortLabel(m.label),
    source: view.tier === 'external' ? LABEL.externalSource : m.sourceNote ? `Source: ${m.sourceNote}` : null,
  }
}

// "Partners waited 25 days to go live because four teams checked the same documents." to a claim and its reason.
function splitReason(s) {
  const body = s.replace(/[.!?]["\u201D)]?$/, '')
  let m = body.match(/^(.{12,}?),?\s+because\s+(.{8,})$/i)
  if (m && wordCount(m[1]) <= 18) return { claim: m[1].replace(/,$/, ''), rest: endStop(capFirst(m[2])) }
  m = body.match(/^(.{8,}?),\s+so\s+(.{8,})$/i)
  if (m && wordCount(m[2]) <= 18) return { claim: capFirst(m[2]), rest: endStop(m[1]) }
  return null
}

/** The on-screen form of a narration sentence: itself when short enough, else the closest short form. */
function screenFormFor(text, candidates) {
  if (screenWords(text) <= SCREEN_WORDS) return text
  const best = (candidates ?? []).map((c) => ({ c, s: coverage(c, text) })).sort((a, b) => b.s - a.s)[0]
  return best && best.s >= 0.3 ? best.c : text
}

/**
 * The opening hook for a tier: formats.video.hook when the story has one; else the challenge metric with the biggest
 * gap (a stat card, narrated by the challenge sentence that states it); else a question built from the challenge
 * ("<claim>. Why?"); else the first challenge sentence. `used` names the challenge sentence the hook took and the
 * reason the challenge narration continues with. Returns { source, kind, say, question, text, stat, used, notes }.
 */
export function hookFor(view) {
  const notes = []
  const sents = challengeSentences(view)
  const shortForms = view.challenge.screenPoints ?? view.challenge.points
  const authored = squash(view.formats?.video?.hook ?? '')
  if (authored) {
    const parts = sentences(authored)
    const question = []
    while (parts.length > 1 && /\?["\u201D)]?$/.test(parts.at(-1))) question.unshift(parts.pop())
    const lead = parts.join(' ')
    const m = (view.metrics ?? []).filter((x) => x.display && lead.includes(x.display)).sort((a, b) => lead.indexOf(a.display) - lead.indexOf(b.display))[0]
    return { source: 'authored', kind: m ? 'stat' : 'statement', say: lead, question: question.length ? question.join(' ') : null, text: m ? null : lead, stat: m ? statCard(m, view) : null, used: null, notes }
  }
  const metrics = (view.challenge.metrics ?? []).filter((m) => m.display)
  if (metrics.length) {
    const best = metrics.reduce((a, b) => (gapScore(b, view) > gapScore(a, view) ? b : a))
    const hit = sents.find((x) => x.s.includes(best.display))
    const split = hit ? splitReason(hit.s) : null
    const say = split && split.claim.includes(best.display) ? endStop(split.claim) : hit ? hit.s : `${capFirst(best.label)}: ${best.display}.`
    const used = hit ? { sentence: hit.s, rest: say === hit.s ? null : split.rest, item: hit.item ?? null } : null
    return { source: 'metric', kind: 'stat', say, question: null, text: null, stat: statCard(best, view), used, notes }
  }
  for (const x of sents) {
    const split = splitReason(x.s)
    if (!split) continue
    return { source: 'question', kind: 'statement', say: endStop(split.claim), question: 'Why?', text: screenFormFor(split.claim, shortForms), stat: null, used: { sentence: x.s, rest: split.rest, item: x.item ?? null }, notes }
  }
  const first = sents[0]
  if (!first) return { source: 'title', kind: 'statement', say: endStop(view.title), question: null, text: view.title, stat: null, used: null, notes: ['hook: the challenge is empty, so the video opens on the title; set formats.video.hook'] }
  notes.push('hook: no challenge metric in this tier and no question form in the challenge, so the video opens on the first challenge sentence; set formats.video.hook for a sharper opening')
  return { source: 'statement', kind: 'statement', say: first.s, question: null, text: screenFormFor(first.s.replace(/[.!]$/, ''), shortForms), stat: null, used: { sentence: first.s, rest: null, item: first.item ?? null }, notes }
}

// ---------- scenes ----------

function media(m) {
  return m ? { mediaId: m.id, path: m.path, caption: m.caption ?? null, kind: m.kind ?? null, slide: m.slide ?? null } : null
}

export function sceneData(type, view, mediaItem) {
  switch (type) {
    case 'hook': return { label: view.label, title: view.title }
    case 'challenge': return { chapter: view.challenge.heading }
    case 'before': return view.before ? { chapter: view.before.heading } : null
    case 'approach': return { chapter: view.approach.heading, methods: view.approach.methods.slice(0, 6).map((m) => ({ key: m.method, name: m.name, text: m.text })) }
    case 'unlocks': return view.unlocks ? { chapter: view.unlocks.heading } : null
    case 'results': return { chapter: view.results.heading }
    case 'quote': {
      const q = view.quotes.opening
      if (!q) return null
      const photo = mediaItem?.kind === 'photo' ? mediaItem : view.quotePhoto?.kind === 'photo' ? view.quotePhoto : null
      return { chapter: LABEL.quote, quoteId: q.id, name: q.name, role: q.name ? q.role : null, attribution: q.name ? null : q.attribution, photo: media(photo) }
    }
    case 'power': return view.powerOfCi ? { chapter: view.powerOfCi.heading } : null
    case 'close': return { label: view.label, title: view.title, lessonLabel: view.lesson ? LABEL.lesson : null, headline: view.lesson ? null : view.headline, marker: view.marker, copyright: copyright(view.year) }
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
      eyebrow: LABEL.quote,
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
function generatedLines(type, view, corpus, ctx) {
  const L = (text, priority, extra = {}) => ({ text: endStop(squash(text)), priority, ...extra })
  // Sentences that carry a number are the evidence an executive remembers, so they outrank connective sentences.
  const ranked = (sents, ranks) => sents.map((s, i) => L(s, i === 0 ? ranks[0] : Math.min(ranks[0] - 1, ranks[Math.min(i, ranks.length - 1)] + (numberTokens(s).length ? 15 : 0))))
  switch (type) {
    case 'hook': {
      const h = ctx.hook
      return [L(h.say, REQUIRED, { group: 'hook', post: h.question ? 0.2 : 0.1 }), ...(h.question ? [L(h.question, REQUIRED, { group: 'hook', cue: 'question', post: 0.15 })] : [])]
    }
    case 'challenge': {
      // The hook already said one challenge sentence; the challenge continues with its reason, or the next sentence.
      const used = ctx.hook?.used
      let sents = challengeSentences(view)
      if (used) sents = sents.flatMap((x) => (x.s === used.sentence ? (used.rest ? [{ ...x, s: used.rest }] : []) : [x]))
      if (view.challenge.summary.length) return ranked(sents.map((x) => x.s), [REQUIRED, 75, 64, 50, 32, 20])
      return sents.map((x, i) => L(x.s, i ? 70 - i * 12 : REQUIRED, x.item != null ? { item: x.item } : {}))
    }
    case 'before':
      // Each beat's lead line outranks every secondary sentence, so a tight budget never drops a whole CI beat.
      return (view.before?.points ?? []).map((p, i) => {
        const lowered = i === 0 ? lowerFirst(squash(p), corpus) : null
        return L(lowered ? `Before, ${lowered}` : p, [81, 45, 25, 15][Math.min(i, 3)], { item: i })
      })
    case 'approach': {
      if (view.approach.summary.length) return ranked(view.approach.summary.flatMap((p) => sentences(p)), [REQUIRED, 80, 62, 48, 30, 18])
      const parts = view.approach.methods.map((m) => lowerFirst(m.text, corpus) ?? m.text)
      if (!parts.length) return []
      const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')}${parts.length > 2 ? ',' : ''} and ${parts.at(-1)}` : parts[0]
      return [L(`The team ${list}`, REQUIRED)]
    }
    case 'unlocks':
      return (view.unlocks?.items ?? []).flatMap((u, i) => sentences(u.text).map((s, k) => L(s, [82, 56, 34, 15][Math.min(i, 3)] - k * 20, k === 0 ? { cue: `item-${i}`, item: i } : {})))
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
      const items = (view.powerOfCi?.items ?? []).flatMap((p, i) => sentences(p.text).map((s, k) => L(s, [83, 50, 30, 15][Math.min(i, 3)] - k * 18, k === 0 ? { cue: `item-${i}`, item: i } : {})))
      return view.next ? [...items, L(view.next, 40)] : items
    }
    // The CI lesson is the final takeaway: spoken last and shown on the close.
    case 'close': return view.lesson ? [L(view.lesson, REQUIRED, { lesson: true, pre: 0.1 })] : []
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
    item: line.item ?? null,
    lesson: !!line.lesson,
  }
}

/** PACE with a profile's line and scene gaps. */
export const timingOf = (pace) => (pace ? { ...PACE, gap: pace.gap ?? PACE.gap, sceneGap: pace.sceneGap ?? PACE.sceneGap } : PACE)

/** Estimated running time of a script (seconds), with a pace profile's gaps when given. */
export function estimateScript(scenes, speed = 1, pace = null) {
  const P = timingOf(pace)
  let t = P.leadIn
  scenes.forEach((s, i) => {
    if (i > 0) t += P.sceneGap
    if (s.type === 'clip') {
      const d = s.data.out != null ? s.data.out - s.data.in : 15
      t += P.clipPre + d + P.clipPost
      return
    }
    if (!s.lines.length && s.type !== 'close') t += s.type === 'hook' ? 3.5 : P.silentHold
    for (const l of s.lines) t += l.pre + estimateSeconds(l.say ?? spoken(l.text), speed) + l.post + P.gap
    t += s.post ?? 0
  })
  const last = scenes.at(-1)
  return t + (last?.type === 'close' && !last.lines.length ? P.closeHold : P.tail)
}

const scriptWords = (scenes) => scenes.reduce((n, s) => n + s.lines.reduce((m, l) => m + wordCount(l.text), 0), 0)

// ---------- beats ----------

const METHOD_WORDS = {
  gemba: ['gemba', 'walk', 'observ', 'follow', 'shadow'],
  vsm: ['value stream', 'mapped', 'map'],
  bowler: ['bowler', 'goal', 'target'],
  kaizen: ['kaizen', 'redesign', 'workshop'],
  'problem-solving': ['root cause', 'cause', 'traced', 'driven'],
  'impact-effort': ['prioriti', 'impact', 'effort', 'aligned'],
  experiment: ['pilot', 'experiment', 'trial'],
  sustainment: ['sustain', 'standard work'],
  'ai-prototyping': ['prototyp'],
}
const methodKeys = (m) => [...new Set([...(METHOD_WORDS[m.method] ?? []), m.name.toLowerCase(), ...squash(m.text).toLowerCase().split(' ').slice(0, 1)])]

const statement = (text, extra = {}) => ({ type: 'statement', text, icon: iconFor(text), ...extra })

/** Where each part of a line's text starts among its caption phrases: [{ ci, frac }] (parts in order). */
function partSlots(line, parts) {
  const starts = []
  let acc = 0
  for (const c of line.chunks) { starts.push(acc); acc += c.length + 1 }
  let from = 0
  return parts.map((p) => {
    const at = line.text.indexOf(p.split(' ').slice(0, 3).join(' '), from)
    const pos = at < 0 ? from : at
    from = pos + 1
    const ci = Math.max(0, starts.findLastIndex((s) => s <= pos))
    return { ci, frac: Math.max(0, Math.min(0.9, (pos - starts[ci]) / Math.max(1, line.chunks[ci].length))) }
  })
}

/** On-screen material for a scene's planner (see planBeats). */
function sceneItems(s, view, ctx) {
  switch (s.type) {
    case 'challenge': {
      const hook = ctx.hook
      // Only a figure the narration says gets a stat card, so only those cards can stand in for a point that cites it.
      const said = s.lines.map((l) => l.text).join(' ')
      const stats = (view.challenge.metrics ?? []).filter((m) => m.display && m.id !== hook.stat?.metricId && said.includes(m.display)).slice(0, 3)
      const byItem = (view.challenge.screenPoints ?? view.challenge.points).map((p, i) => statement(p, { item: i }))
      const byStat = (b) => stats.some((m) => b.text.includes(m.display))
      const byHook = (b) => (hook.stat && b.text.includes(hook.stat.display)) || similarity(b.text, hook.say) >= 0.5
      // Points the hook already showed go last; points a stat card shows are left out.
      const pool = [...byItem.filter((b) => !byStat(b) && !byHook(b)), ...byItem.filter((b) => !byStat(b) && byHook(b))]
      return { byItem, pool, anchored: stats.map((m) => ({ needle: m.display, beat: { type: 'stat', ...statCard(m, view) } })) }
    }
    case 'before': {
      const byItem = (view.before?.screenPoints ?? view.before?.points ?? []).map((p, i) => statement(p, { item: i }))
      return { byItem, pool: byItem }
    }
    case 'approach':
      return { methods: view.approach.methods.slice(0, 6).map((m, i) => ({ beat: { type: 'method', index: i }, keys: methodKeys(m) })) }
    case 'unlocks':
      return { byItem: (view.unlocks?.items ?? []).slice(0, 4).map((u, i) => ({ type: 'unlock', item: i, index: i, title: u.title, text: u.screen ?? u.text, kind: u.kind ?? null })) }
    case 'results': {
      const hero = view.results.hero.slice(0, 3)
      const anchored = hero.map((m, i) => ({ cue: `metric-${i}`, beat: { type: 'metric', item: i, index: i, ...statCard(m, view) } }))
      // A statement that restates a hero metric would show the same result twice in a row.
      const nums = (t) => numberTokens(t).map((x) => x.norm)
      const restates = (t) => hero.some((m) => nums(m.display).some((n) => nums(t).includes(n)) && similarity(t, `${m.display} ${m.label ?? ''}`) >= 0.4)
      const texts = []
      for (const t of [...view.results.changePoints, ...(view.results.screenAccomplished ?? [])]) if (!restates(t) && !texts.some((x) => similarity(x, t) >= 0.6)) texts.push(t)
      return { anchored, pool: texts.map((t) => statement(t)) }
    }
    case 'power':
      return { byItem: (view.powerOfCi?.items ?? []).slice(0, 4).map((p, i) => ({ type: 'power', item: i, index: i, lead: p.lead, text: p.screen ?? p.text, pillar: p.pillar?.id ?? null })) }
    default: return {}
  }
}

const artifactBeat = (a) => ({ type: 'artifact', label: LABEL.artifact, media: media(a.media) })

/** Beats for one scene, planned on its final lines: { beats: [{ ...beat, li, ci, frac }], unplaced }. */
function sceneBeats(s, view, ctx) {
  const lines = s.lines
  switch (s.type) {
    case 'clip': return { beats: [] }
    case 'hook': {
      const h = ctx.hook
      return { beats: [{ type: 'hook', kind: h.kind, stat: h.stat, text: h.text, question: h.question, li: lines.length ? 0 : null, ci: 0 }] }
    }
    case 'close': {
      const li = lines.findIndex((l) => l.lesson)
      if (!view.lesson) return { beats: [] }
      const parts = screenParts(view.lesson)
      return { beats: [{ type: 'lesson', label: LABEL.lesson, parts, li: li < 0 ? null : li, ci: 0, partCues: li < 0 ? [] : partSlots(lines[li], parts).slice(1).map((p) => ({ li, ...p })) }] }
    }
    case 'quote': {
      const d = s.data
      const beats = [{ type: 'speaker', name: d.name, role: d.role, attribution: d.attribution, photo: d.photo, li: lines.length ? 0 : null, ci: 0 }]
      const qi = lines.findIndex((l) => l.cues?.quote != null)
      const q = view.quotes.opening
      if (qi >= 0 && q) {
        const parts = screenParts(q.text, ctx.quoteWords ?? SCREEN_WORDS)
        partSlots(lines[qi], parts).forEach((p, j) => beats.push({ type: 'quote', text: parts[j], part: j, li: qi, ...p }))
      }
      return { beats }
    }
    default: {
      const arts = ctx.artifacts.filter((a) => a.scene === s.type).map(artifactBeat)
      const dur = (c) => estimateSeconds(spoken(c, null, ctx.rules), ctx.speed)
      return planBeats(lines, { ...sceneItems(s, view, ctx), artifacts: arts }, { dur, gap: ctx.gap ?? PACE.gap, hold: ctx.hold ?? HOLD })
    }
  }
}

/** Plan every scene's beats and register the cue each starts on (`cueAt` on its line: phrase index and offset). */
export function attachBeats(scenes, view, ctx, notes) {
  const types = new Set(scenes.map((s) => s.type))
  for (const a of ctx.artifacts) if (!types.has(a.scene)) notes.push(`artifact '${a.media.id}': this cut has no ${a.scene} scene, so it is not shown`)
  for (const s of scenes) {
    const { beats, unplaced = [] } = sceneBeats(s, view, ctx)
    for (const b of unplaced) if (b.type === 'artifact') notes.push(`artifact '${b.media.mediaId}': no free phrase in the ${s.type} scene, so it is not shown`)
    s.beats = beats.map((b, k) => {
      const { li, ci, frac, partCues, at, ...rest } = b
      const cue = li != null ? `beat-${k}` : null
      if (cue) (s.lines[li].cueAt ??= {})[cue] = { ci, frac: frac ?? 0 }
      const out = { ...rest, cue }
      if (partCues) {
        out.partCues = partCues.map((p, j) => {
          const name = `${cue ?? `beat-${k}`}-p${j + 1}`
          ;(s.lines[p.li].cueAt ??= {})[name] = { ci: p.ci, frac: p.frac ?? 0 }
          return name
        })
      }
      return out
    })
  }
}

/** Generated narration for one scene type, as the narrated cut would say it: [{ text, priority, item }]. */
export function sceneLines(type, view, hook = hookFor(view)) {
  const corpus = JSON.stringify([view.summary, view.challenge, view.before, view.approach, view.unlocks, view.results.summary, view.powerOfCi, view.next])
  return generatedLines(type, view, corpus, { hook }).map((l) => ({ text: l.text, priority: l.priority, item: l.item ?? null }))
}

/**
 * Scenes for the executive cut. Options: { maxWords, targetSeconds } (the budget; optional material is dropped in
 * priority order until both hold). Returns { scenes, words, estSeconds, dropped, notes, voice, speed, tier, marker, hook }.
 */
export function buildScript(view, { maxWords = BUDGET.maxWords, targetSeconds = BUDGET.targetSeconds } = {}) {
  const v = view.formats?.video ?? {}
  const rules = pronunciationRules(v.pronunciations)
  const notes = []
  const hook = hookFor(view)
  notes.push(...hook.notes)
  const pace = paceFor(v.pace)
  const ctx = { hook, rules, speed: v.speed ?? pace.speed, gap: pace.gap, hold: pace.hold, quoteWords: pace.quoteWords, artifacts: [...(v.artifacts ?? [])] }
  const corpus = JSON.stringify([view.summary, view.challenge, view.before, view.approach, view.unlocks, view.results.summary, view.powerOfCi, view.next])
  const authored = (v.script ?? []).filter((s) => s && s.scene)
  let scenes

  if (authored.length) {
    scenes = authored.map((a) => {
      const type = a.scene === 'title' ? 'hook' : a.scene
      const m = a.media ? view.media.byId[a.media] : null
      if (a.media && !m) notes.push(`script scene '${a.scene}': media '${a.media}' is not available in the ${view.tier} tier`)
      if (type === 'clip') {
        const c = clipScene(view, m, notes)
        return c ? { ...c, lines: [], authoredLines: a.lines } : null
      }
      if (m && ['image', 'screenshot', 'slide'].includes(m.kind) && ORDER.includes(type) && !['hook', 'quote', 'close'].includes(type)) ctx.artifacts.push({ media: m, scene: type })
      const data = sceneData(type, view, m) ?? { chapter: LABELS[type === 'power' ? 'powerOfCi' : type] ?? null }
      const lines = a.lines.map((text) => ({ text: endStop(squash(text)), priority: REQUIRED, authored: true }))
      if (!lines.length && ['hook', 'close'].includes(type)) return { type, data, lines: generatedLines(type, view, corpus, ctx) }
      return { type, data, lines, authored: true }
    }).filter(Boolean)
    if (scenes[0]?.type !== 'hook') scenes.unshift({ type: 'hook', data: sceneData('hook', view), lines: generatedLines('hook', view, corpus, ctx) })
    if (scenes.at(-1)?.type !== 'close') scenes.push({ type: 'close', data: sceneData('close', view), lines: generatedLines('close', view, corpus, ctx) })
    for (const s of scenes) {
      if (s.type !== 'results') continue
      const hero = view.results.hero.slice(0, 3)
      for (const l of s.lines) l.cues = hero.map((m, i) => ({ name: `metric-${i}`, needle: m.display }))
    }
    for (const s of scenes) if (s.type === 'clip' && s.authoredLines?.length) notes.push(`script scene 'clip' has narration lines; the clip plays its own audio, so they were not used`)
  } else {
    scenes = ORDER.map((type) => {
      const data = sceneData(type, view)
      if (!data && !['hook', 'close'].includes(type)) return null
      return { type, data, lines: generatedLines(type, view, corpus, ctx) }
    }).filter((s) => s && (s.lines.length || ['hook', 'close', 'power'].includes(s.type)))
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
  const speed = ctx.speed
  const over = () => scriptWords(scenes) > maxWords || estimateScript(scenes, speed, pace) > targetSeconds
  while (over()) {
    let pick = null
    scenes.forEach((s, si) => s.lines.forEach((l, li) => {
      if (l.priority >= REQUIRED || l.authored) return
      if (!pick || l.priority < pick.l.priority || (l.priority === pick.l.priority && si * 100 + li > pick.si * 100 + pick.li)) pick = { s, l, si, li }
    }))
    if (!pick) {
      notes.push(`script is over budget (${scriptWords(scenes)} words, about ${Math.round(estimateScript(scenes, speed, pace))}s) with only required lines left`)
      break
    }
    const group = pick.l.group
    for (const s of scenes) {
      const gone = s.lines.filter((l) => l === pick.l || (group && l.group === group))
      for (const l of gone) dropped.push({ scene: s.id, id: l.id, text: l.text, priority: l.priority })
      s.lines = s.lines.filter((l) => !gone.includes(l))
    }
    scenes = scenes.filter((s) => s.lines.length || ['hook', 'close', 'power', 'clip'].includes(s.type) || s.authored)
  }

  attachBeats(scenes, view, ctx, notes)
  const words = scriptWords(scenes)
  return {
    tier: view.tier,
    marker: view.marker ?? null,
    label: view.label,
    voice: v.voice ?? 'af_heart',
    speed,
    pace: paceSummary(pace),
    authored: authored.length > 0,
    hook: { source: hook.source, kind: hook.kind },
    scenes: scenes.map((s) => ({ id: s.id, type: s.type, data: s.data, lines: s.lines, post: s.post ?? 0, beats: s.beats ?? [] })),
    words,
    estSeconds: Math.round(estimateScript(scenes, speed, pace) * 10) / 10,
    dropped,
    notes,
  }
}

const SCREEN_SKIP = new Set(['path', 'mediaId', 'quoteId', 'key', 'kind', 'pillar', 'id', 'in', 'out', 'photo', 'cue', 'type', 'metricId', 'icon', 'partCues', 'slide', 'item', 'index', 'part', 'transcript'])

/** Every on-screen string in the scene data and beats (the stage renders nothing else), as [{where, text}]. */
export function screenTexts(script) {
  const out = []
  const walk = (v, where) => {
    if (typeof v === 'string') { if (v.trim()) out.push({ where, text: v }) }
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${where}[${i}]`))
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!SCREEN_SKIP.has(k)) walk(x, `${where}.${k}`)
  }
  for (const s of script.scenes) {
    if (s.type === 'clip') walk({ eyebrow: s.data.eyebrow, name: s.data.name, role: s.data.role, attribution: s.data.attribution }, `screen.${s.id}`)
    else walk(s.data, `screen.${s.id}`)
    ;(s.beats ?? []).forEach((b, i) => walk(b, `screen.${s.id}.beats[${i}]`))
  }
  if (script.marker) out.push({ where: 'screen.marker', text: script.marker })
  return out
}
