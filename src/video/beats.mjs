// Beats: the video's single-focus screens. A scene plays as a sequence of beats keyed to its narration (a statement,
// a stat card, a method step, one unlock, a hero metric, a quote sentence, a real artifact), each starting on a caption
// phrase and replacing the last, so the picture changes with what is being said. The planner is pure: it places beats
// on the phrases (slots) of a scene's lines from estimated phrase durations, or measured ones for a presenter's take.
import { SCREEN_WORDS, screenWords } from '../lib/lint.mjs'
import { numberTokens, squash } from '../lib/text.mjs'

export { SCREEN_WORDS, screenWords }

// Seconds (estimated) a beat should hold at most before the planner looks for another, and at least. This is the
// explainer pace (the `punchy` profile); the script builder passes the story's pace profile (script.mjs PACES).
// artifact: the least a real artifact holds before a statement may replace it; tail: how long the last card of a
// scene stays up after the narration ends; thin: leave out statements that would break those holds.
export const HOLD = { max: 4.4, min: 1.6, artifact: 1.6, tail: 0, thin: false }

// Fixed on-screen labels (no numbers, so they never trip number tracing).
export const LABEL = {
  lesson: 'The CI lesson',
  artifact: 'From the work',
  externalSource: 'Source: Microsoft internal data',
  quote: 'In their words',
  ownWords: 'In their own words',
  before: 'Before',
  now: 'Now',
}

const escapeFig = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Whether a text says a figure as written: "3" in "3 handoffs", not in "35+", "2.3x", "3.5", "3,000", "3-day" or "2026". */
export function hasFigure(text, display) {
  if (!display) return false
  return new RegExp(`(?<![\\w.])${escapeFig(String(display))}(?![\\w%-]|[.,]\\d)`).test(String(text ?? ''))
}

// ---------- text similarity ----------

const STOP = new Set(`a an the of to in on at for by with and or but from as is are was were be been being it its this that these those
their there our we they you your i me my he she his her them us than then so because which who whom what when where how into over under
after before during through across per each every all any some no not now more most less only also just very can could would should will
may might do does did done has have had here up out about one once own same such both either`.split(/\s+/))

function stem(w) {
  if (/\d/.test(w)) return w
  let s = w
  if (s.length > 5 && s.endsWith('ies')) return `${s.slice(0, -3)}y`
  // "leadership" and "leaders", "approval" and "approved" name the same thing.
  if (s.length > 7 && /ships?$/.test(s)) return s.replace(/ships?$/, '')
  if (s.length > 6 && /vals?$/.test(s)) return s.replace(/als?$/, '')
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3)
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2)
  else if (s.length > 4 && /(ss|x|ch|sh)es$/.test(s)) return s.slice(0, -2)
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1)
  if (s !== w && /([b-df-hj-np-tv-z])\1$/.test(s) && !/(ll|ss|ff|zz)$/.test(s)) s = s.slice(0, -1)
  return s
}

/** Content words of a text, lowercased and lightly stemmed; numbers normalized ("68%" and "68" match). */
export function keyWords(text) {
  const out = []
  for (const raw of squash(text).toLowerCase().replace(/[\u2018\u2019']/g, '').split(/[^a-z0-9%$.~+]+/)) {
    const w = raw.replace(/^[.~+$]+|[.%+]+$/g, '')
    if (!w || STOP.has(w)) continue
    out.push(/\d/.test(w) ? (numberTokens(w)[0]?.norm ?? w) : stem(w))
  }
  return out
}

/** Share of `item`'s content words that `text` also has (0 to 1). */
export function coverage(item, text) {
  const a = new Set(keyWords(item))
  if (!a.size) return 0
  const b = new Set(keyWords(text))
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n / a.size
}

/** Symmetric similarity of two texts (Dice coefficient over content words, 0 to 1). */
export function similarity(x, y) {
  const a = new Set(keyWords(x))
  const b = new Set(keyWords(y))
  if (!a.size || !b.size) return 0
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return (2 * n) / (a.size + b.size)
}

// ---------- on-screen forms ----------

export function splitSentences(text) {
  return squash(text).split(/(?<=[.!?]["\u201D)]?)\s+(?=["\u201C(]?[A-Z0-9])/).filter(Boolean)
}

const CONJ = /^(and|but|so|then|because|which|while|where|when|until|since|although|whereas|unless|or)$/i
// A clause that finishes a list begun before a comma: one or two words, then "and" or "or" ("legal and product...").
const LIST_REST = /^[\p{L}\p{N}'-]+(?:\s[\p{L}\p{N}'-]+)?\s(?:and|or)\s/iu
// A screen block does not end on a function word or a bare auxiliary ("...legacy process is").
const WEAK_END = /^(a|an|the|of|in|on|at|to|for|by|with|and|or|but|from|as|its|their|our|this|that|these|those|every|each|no|more|than|up|is|are|was|were|be|been|will|would|can|could|should|has|have|had|do|does|did|not)$/i
function breakCost(w, next) {
  let c = /[.!?]["\u201D)]?$/.test(w) ? 0 : /[;:]$/.test(w) ? 0.6 : /,$/.test(w) ? 1 : CONJ.test(next) ? 2.4 : 5
  if (WEAK_END.test(w.replace(/[^A-Za-z]/g, ''))) c += 4
  return c
}
function splitLong(s, max) {
  const w = s.split(' ')
  if (screenWords(s) <= max || w.length < 4) return [s]
  let best = null
  for (let i = 2; i <= w.length - 2; i++) {
    const a = screenWords(w.slice(0, i).join(' '))
    const b = screenWords(w.slice(i).join(' '))
    const cost = breakCost(w[i - 1], w[i]) + (3 * Math.abs(a - b)) / (a + b)
    if (!best || cost < best.cost) best = { cost, i }
  }
  return [...splitLong(w.slice(0, best.i).join(' '), max), ...splitLong(w.slice(best.i).join(' '), max)]
}

/** Text as on-screen blocks of at most `max` words: sentence by sentence, long sentences split at a clause. Joins back with spaces. */
export function screenParts(text, max = SCREEN_WORDS) {
  return splitSentences(text).flatMap((s) => splitLong(s, max))
}

const STRONG_CUT = /^(before|after|during|since|when|while|because|which|that|who|where|compared|versus|vs|built|made|using|including|excluding|down|up|instead|rather)$/i
const SOFT_CUT = /^(in|for|with|by|at|on|over|under|to|of|into|from|across|within|through|per|between)$/i

/** A metric label cut to `max` words for a stat card: drop a trailing modifier, or a proper-noun phrase, keeping it readable. */
export function shortLabel(label, max = 8) {
  const text = squash(label)
  const w = text.split(' ')
  if (w.length <= max) return text
  const tidy = (ws) => {
    const out = [...ws]
    while (out.length > 3 && WEAK_END.test(out.at(-1).replace(/[^A-Za-z]/g, ''))) out.pop()
    return out.join(' ').replace(/[,;:]+$/, '')
  }
  for (let k = Math.min(max, w.length - 1); k >= 3; k--) if (STRONG_CUT.test(w[k])) return tidy(w.slice(0, k))
  // "of agents created in Copilot Studio were never published": drop the place phrase.
  for (let i = 1; i < w.length - 1; i++) {
    if (!SOFT_CUT.test(w[i]) || !/^[A-Z]/.test(w[i + 1])) continue
    let j = i + 1
    while (j < w.length && /^[A-Z]/.test(w[j])) j++
    const rest = [...w.slice(0, i), ...w.slice(j)]
    if (rest.length <= max && rest.length >= 3) return tidy(rest)
  }
  for (let k = Math.min(max, w.length - 1); k >= 4; k--) if (SOFT_CUT.test(w[k])) return tidy(w.slice(0, k))
  return tidy(w.slice(0, max))
}

const ICON_WORDS = [
  [/\b(wait\w*|queues?|weeks?|days?|months?|slow\w*|delay\w*|time)\b/i, 'clock'],
  [/\b(errors?|broke|broken|gave up|stranded|escalations?|blocked|blockers?|fail\w*|risk\w*|unused|never)\b/i, 'alert'],
  [/\b(agents?|AI|copilot|automat\w*)\b/i, 'sparkle'],
  [/\b(documents?|polic(y|ies)|rules?|forms?|approvals?|reviews?|consent)\b/i, 'doc'],
  [/\b(teams?|people|partners?|makers?|employees?|owners?|colleagues?|leaders?)\b/i, 'people'],
  [/\b(maps?|mapped|flow|handoffs?|steps?|process\w*|intake|path)\b/i, 'flow'],
  [/\b(growth|grow\w*|scale\w*|volume|more|faster|share\w*)\b/i, 'chart'],
  [/\b(checks?|checked|validat\w*|safe\w*)\b/i, 'check'],
]
/** An icon for a statement: the subject that comes first in the text. */
export function iconFor(text, fallback = 'check') {
  let best = null
  for (const [re, name] of ICON_WORDS) {
    const m = String(text).match(re)
    if (m && (!best || m.index < best.at)) best = { at: m.index, name }
  }
  return best?.name ?? fallback
}

// ---------- planner ----------

/** Caption-phrase slots of a scene's lines with estimated start offsets: [{ li, ci, t, d, text, lineStart }]. */
export function slotsOf(lines, dur, gap = 0.32) {
  const slots = []
  let t = 0
  lines.forEach((l, li) => {
    t += l.pre ?? 0
    l.chunks.forEach((c, ci) => {
      const d = l.chunkDurs?.[ci] ?? dur(c)
      slots.push({ li, ci, t, d, text: c, line: l.text, lineStart: ci === 0 })
      t += d
    })
    t += (l.post ?? 0) + gap
  })
  return { slots, end: Math.max(0, t - gap) }
}

const norm = (s) => squash(s).toLowerCase().replace(/[.,;:!?]+$/, '')
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A part that opens on one of these sets up the sentence ("When demand grows,", "With security, legal and product
// teams,"); a part that ends in a comma before "so", "and" or "but" is a whole clause and can stand as a card.
const LEAD_IN = /^(when|while|if|as|after|before|since|although|though|because|with|without|in|on|at|for|by|to|from|during|once|until|unless|whether)$/i
const JOINS = /^(so|and|but|yet|which|then)$/i
/** The card for screen part i of a line's parts: the part, trimmed, when it reads on its own; else null. */
function clauseCard(parts, i) {
  const p = parts[i]
  if (!p) return null
  if (/[,;:]$/.test(p)) {
    const next = parts[i + 1]
    if (LEAD_IN.test(p.split(' ')[0]) || !next || !JOINS.test(next.split(' ')[0])) return null
  }
  const card = (p.charAt(0).toUpperCase() + p.slice(1)).replace(/[.,;:]$/, '')
  return screenWords(card) >= 4 && !CONJ.test(p.split(' ')[0]) ? card : null
}

/**
 * Place a scene's beats on its caption phrases.
 * items: { composites: [{ beat, start: { li }, parts: [part], until }], byItem: [beat] (a line with `item` i shows
 *          byItem[i]), anchored: [{ beat, needle } | { beat, cue }], methods: [{ beat, keys }], pool: [statement beats,
 *          in order], artifacts: [beat], fill: true }
 *   A composite part is { li, ci?, frac? } (a position), { needle } (a figure the narration says), { re } (a pattern
 *   it says) or null (evenly between its neighbors).
 * Returns { beats: [{ ...beat, li, ci }] in time order, unplaced: [beat] }.
 */
export function planBeats(lines, items, { dur, gap = 0.32, hold = HOLD } = {}) {
  const { slots, end } = slotsOf(lines, dur, gap)
  const taken = new Array(slots.length).fill(null)
  const usedItems = new Set()
  const shown = new Set()
  const unplaced = []
  // Slots a composite screen holds while it builds: nothing else may cut in, and they are not beats of their own.
  const RESERVED = { type: 'reserved' }
  const isBeat = (b) => b && b !== RESERVED
  const free = (k) => k >= 0 && k < slots.length && !taken[k]
  const slotAt = (li, ci) => slots.findIndex((s) => s.li === li && s.ci === ci)
  const nextFree = (k, li = null) => {
    for (let j = Math.max(0, k); j < slots.length; j++) if (free(j) && (li == null || slots[j].li === li)) return j
    return -1
  }
  const put = (k, beat) => {
    if (!free(k)) return false
    taken[k] = beat
    if (beat.item != null) usedItems.add(`${beat.type}:${beat.item}`)
    if (beat.text) shown.add(norm(beat.text))
    return true
  }
  const isUsed = (b) => (b.item != null && usedItems.has(`${b.type}:${b.item}`)) || (b.text && shown.has(norm(b.text)))

  // 0. Composite screens build over several phrases (a method path, a Before | Now board, a results board, a
  //    comparison): each opens on its start line, shows part j as the narration reaches it, and holds the screen until
  //    its last part has been up hold.min, so nothing else cuts in. Parts with nothing to wait for share the time
  //    between their neighbors.
  const posAt = (t) => {
    let k = 0
    for (let j = 0; j < slots.length; j++) if (slots[j].t <= t + 1e-6) k = j
    const s = slots[k]
    return { li: s.li, ci: s.ci, frac: Math.round(Math.max(0, Math.min(0.9, (t - s.t) / Math.max(0.01, s.d))) * 1000) / 1000 }
  }
  const lineEnd = (li) => {
    const own = slots.filter((s) => s.li === li)
    return own.length ? own.at(-1).t + own.at(-1).d : end
  }
  for (const c of items.composites ?? []) {
    const li0 = c.start?.li ?? 0
    const k0 = slotAt(li0, 0)
    // A composite that opens where an earlier one is still holding cuts that hold short: its own lines come first.
    if (k0 >= 0 && taken[k0] === RESERVED) for (let j = k0; j < slots.length && taken[j] === RESERVED; j++) taken[j] = null
    const k = free(k0) ? k0 : nextFree(k0, li0)
    if (k < 0) { unplaced.push(c.beat); continue }
    const t0 = slots[k].t
    const t1 = Math.max(t0 + 0.5, lineEnd(c.until ?? slots[k].li))
    const times = c.parts.map((p) => {
      if (!p) return null
      if (p.li != null) {
        const j = slotAt(p.li, p.ci ?? 0)
        return j < 0 ? null : Math.max(t0, slots[j].t + (p.frac ?? 0) * slots[j].d)
      }
      for (let j = k; j < slots.length; j++) {
        const s = slots[j]
        const at = p.re ? s.text.search(p.re) : p.needle && hasFigure(s.text, p.needle) ? s.text.indexOf(p.needle) : -1
        if (at >= 0) return Math.max(t0, s.t + (at / Math.max(1, s.text.length)) * s.d)
      }
      return null
    })
    // A sequence (the method path) lights in order: when the narration names its steps out of order, they share the
    // time evenly instead.
    const named = times.filter((x) => x != null)
    if (c.sequence && named.some((x, j) => j && x < named[j - 1])) times.fill(null)
    if (times.length && times[0] == null) times[0] = t0
    for (let j = 1; j < times.length; j++) {
      if (times[j] != null) continue
      let m = j
      while (m < times.length && times[m] == null) m++
      const ta = times[j - 1]
      const tb = m < times.length ? times[m] : Math.max(ta, t1)
      for (let x = j; x < m; x++) times[x] = ta + ((tb - ta) * (x - j + 1)) / (m - j + 1)
    }
    // Parts land at least 0.6 s apart, in the order they are said.
    const order = times.map((_, j) => j).sort((a, b) => times[a] - times[b] || a - b)
    for (let x = 1; x < order.length; x++) times[order[x]] = Math.max(times[order[x]], times[order[x - 1]] + 0.6)
    put(k, { ...c.beat, partCues: times.map(posAt) })
    const until = Math.max(t0, ...times) + hold.min
    for (let j = k + 1; j < slots.length && slots[j].t < until; j++) if (free(j)) taken[j] = RESERVED
  }

  // 1. A line that narrates one item (a point, an unlock, a CI pillar) shows that item.
  lines.forEach((l, li) => {
    const b = l.item != null ? items.byItem?.[l.item] : null
    if (b && !isUsed(b)) put(nextFree(slotAt(li, 0), li), b)
  })

  // 2. Beats anchored to a number or a named cue appear on the phrase that says it.
  let from = 0
  for (const a of items.anchored ?? []) {
    let k = -1
    if (a.cue) {
      const li = lines.findIndex((l) => l.cues?.[a.cue] != null)
      if (li >= 0) k = slotAt(li, lines[li].cues[a.cue])
    } else if (a.needle) k = slots.findIndex((s, j) => j >= from && s.text.includes(a.needle))
    if (k < 0) { unplaced.push(a.beat); continue }
    const at = free(k) ? k : nextFree(k, slots[k].li)
    if (at >= 0 && put(at, a.beat)) from = at + 1
    else unplaced.push(a.beat)
  }

  // 3. Method steps appear when the narration names their method (in the order it names them); a method it never
  //    names gets no screen of its own (the path still shows it as a step).
  if (items.methods?.length) {
    const named = items.methods.map((m, i) => {
      const re = m.keys.length ? new RegExp(`\\b(${m.keys.map(escapeRe).join('|')})`, 'i') : null
      return { m, i, k: re ? slots.findIndex((s) => re.test(s.text)) : -1 }
    }).filter((x) => x.k >= 0).sort((a, b) => a.k - b.k || a.i - b.i)
    const placed = []
    for (const x of named) {
      const k = free(x.k) ? x.k : nextFree(x.k, slots[x.k].li)
      if (k >= 0 && put(k, x.m.beat)) placed.push(k)
    }
    // The path opens on the first step it shows.
    const first = placed.length ? Math.min(...placed) : null
    if (first != null && first > 0 && free(0) && slots[first].li === 0) {
      taken[0] = taken[first]
      taken[first] = null
    }
  }

  // 4. Statements go where the narration covers them: on a phrase that shares their words, or at the start of a line
  //    that covers most of them. A statement the narration does not say is never shown.
  const pool = (items.pool ?? []).filter((b) => !isUsed(b))
  const pairs = []
  pool.forEach((b, i) => slots.forEach((s, k) => {
    const cc = coverage(b.text, s.text)
    const lc = coverage(b.text, s.line)
    if (cc < 0.3 && !(s.lineStart && lc >= 0.6)) return
    pairs.push({ i, k, score: 0.6 * cc + 0.4 * lc + (s.lineStart ? 0.02 : 0) })
  }))
  pairs.sort((a, b) => b.score - a.score)
  for (const p of pairs) if (!isUsed(pool[p.i]) && free(p.k)) put(p.k, pool[p.i])

  // 5. The scene opens on a beat: the first one when it is only a short phrase away, else a statement the opening line
  //    says, else the opening line's own words (its main clause when it opens on a lead-in: "When demand outgrows
  //    the power in a region, | the region turns hot..."). An unrelated statement would contradict the narration.
  const opening = () => {
    const line = slots[0].line
    const best = pool.filter((b) => !isUsed(b)).map((b) => ({ b, c: coverage(b.text, line) })).sort((x, y) => y.c - x.c)[0]
    if (best && best.c >= 0.5) return best.b
    const parts = screenParts(line)
    let own = clauseCard(parts, 0)
    if (!own && /,$/.test(parts[0] ?? '') && parts[1] && !LIST_REST.test(parts[1])) own = clauseCard(parts, 1)
    return own && !shown.has(norm(own)) ? { type: 'statement', text: own } : null
  }
  if (slots.length && free(0)) {
    const first = taken.findIndex(isBeat)
    const b = first > 0 && slots[first].t <= 2.2 ? null : opening()
    if (b) put(0, b)
    // A composite opens where its narration starts; any other first beat moves up to open the scene.
    else if (first > 0 && !taken[first].partCues) { taken[0] = taken[first]; taken[first] = null }
  }

  // 6. Real artifacts show while the narration is about them: from the line that covers their caption, else after the
  //    scene's first statement; never inside a composite screen or between two figures. At a calm pace (hold.thin) the
  //    card before keeps hold.min first: the artifact takes the first phrase that late, in place of a later statement
  //    if it must.
  for (const a of items.artifacts ?? []) {
    const order = taken.map((b, k) => (isBeat(b) ? k : -1)).filter((k) => k >= 0)
    const figures = order.filter((k) => ['stat', 'metric'].includes(taken[k].type))
    const between = (j) => figures.some((x) => x < j) && figures.some((x) => x > j)
    const cap = a.media?.caption ?? ''
    const said = cap ? lines.map((l, li) => ({ li, c: coverage(cap, l.text) })).filter((x) => x.c >= 0.3).sort((x, y) => y.c - x.c)[0] : null
    const at = said ? slotAt(said.li, 0) : -1
    const anchor = at >= 0 ? (order.filter((k) => k < at).at(-1) ?? -1) : (order.find((k) => taken[k].type === 'statement') ?? order[0] ?? -1)
    const lo = Math.max(anchor + 1, at)
    const nextBeat = taken.findIndex((b, x) => x >= lo && b)
    const t0 = anchor >= 0 ? slots[anchor].t : 0
    let k = -1
    for (let j = lo; j < (nextBeat < 0 ? slots.length : nextBeat); j++) if (free(j) && !between(j) && slots[j].t - t0 >= hold.min) { k = j; break }
    if (k < 0 && hold.thin) {
      const hard = taken.findIndex((b, x) => x >= lo && b && (b === RESERVED || b.type !== 'statement'))
      for (let j = lo; j < (hard < 0 ? slots.length : hard) && k < 0; j++) {
        if (slots[j].t - t0 < hold.min || between(j) || !(free(j) || taken[j].type === 'statement')) continue
        taken[j] = null
        k = j
      }
    }
    if (k < 0) for (let j = lo; j < slots.length && k < 0; j++) if (free(j) && !between(j)) k = j
    if (k < 0 || !put(k, a)) unplaced.push(a)
  }

  // 7. Long holds take a short narration sentence of their own, or the screen part of a long sentence that starts on
  //    the phrase being said, unless it is a lead-in clause ending in a comma (as a card: "Either a product gap or a
  //    legacy policy..."). Never a point the narration is not saying.
  const partAt = (k) => {
    const s = slots[k]
    const from = s.line.indexOf(s.text)
    if (from < 0) return null
    const parts = screenParts(s.line)
    let at = 0
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      const pos = s.line.indexOf(p, at)
      if (pos < 0) continue
      at = pos + p.length
      if (pos !== from) continue
      // The rest of a list ("security, | legal and product leaders...") would drop the first items and change the claim.
      if (i && /,$/.test(parts[i - 1]) && LIST_REST.test(p)) return null
      const card = clauseCard(parts, i)
      return card && !shown.has(norm(card)) ? card : null
    }
    return null
  }
  if (items.fill !== false) {
    for (let guard = 0; guard < 40; guard++) {
      const order = taken.map((b, k) => (isBeat(b) ? k : -1)).filter((k) => k >= 0)
      let did = false
      for (let j = 0; j < order.length && !did; j++) {
        const a = slots[order[j]].t
        const z = j + 1 < order.length ? slots[order[j + 1]].t : end
        if (z - a <= hold.max) continue
        const mid = (a + z) / 2
        const cands = slots.map((s, k) => ({ s, k })).filter(({ s, k }) => free(k) && s.t - a >= hold.min && z - s.t >= hold.min)
          .sort((x, y) => Math.abs(x.s.t - mid) - Math.abs(y.s.t - mid))
        if (!cands.length) continue
        const short = cands.find(({ s }) => s.lineStart && screenWords(lines[s.li].text) <= SCREEN_WORDS && !shown.has(norm(lines[s.li].text)))
        if (short) { did = put(short.k, { type: 'statement', text: lines[short.s.li].text.replace(/\.$/, '') }); continue }
        const part = cands.map(({ k }) => ({ k, text: partAt(k) })).find((x) => x.text)
        if (part) did = put(part.k, { type: 'statement', text: part.text })
      }
      if (!did) break
    }
  }

  // 8. A calm pace (hold.thin) keeps each card up long enough to land. A statement that would replace the card before
  //    it within hold.min seconds (hold.artifact after a real artifact), or give way to the next card or the end of the
  //    scene that soon, is left out; the narration still says it. The opening card and every other kind of beat stay.
  if (hold.thin) {
    const placed = () => taken.map((b, k) => (isBeat(b) ? k : -1)).filter((k) => k >= 0)
    const first = placed()[0]
    const optional = (k) => k !== first && taken[k].type === 'statement'
    let last = null
    for (const k of placed()) {
      const need = last == null ? 0 : taken[last].type === 'artifact' ? hold.artifact : hold.min
      if (last != null && optional(k) && slots[k].t - slots[last].t < need) { taken[k] = null; continue }
      last = k
    }
    let next = end + (hold.tail ?? 0)
    for (const k of placed().reverse()) {
      if (optional(k) && next - slots[k].t < hold.min) { taken[k] = null; continue }
      next = slots[k].t
    }
  }

  const beats = taken.map((b, k) => (isBeat(b) ? { ...b, li: slots[k].li, ci: slots[k].ci, at: Math.round(slots[k].t * 100) / 100 } : null)).filter(Boolean)
  return { beats, unplaced, end }
}
