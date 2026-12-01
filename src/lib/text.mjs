// Text rules shared by every format: forbidden punctuation, number extraction for source tracing, entity replacement.

// Em dash, en dash and arrows read as machine-written; the CI voice uses commas, colons or parentheses instead.
export const FORBIDDEN = new Map([
  ['\u2014', 'em dash'],
  ['\u2013', 'en dash'],
  ['\u2192', 'right arrow'],
  ['\u2190', 'left arrow'],
  ['\u21D2', 'double arrow'],
])

/** Forbidden characters in a string: [{char, name, index, context}]. */
export function forbiddenChars(text) {
  const out = []
  if (typeof text !== 'string') return out
  for (let i = 0; i < text.length; i++) {
    const name = FORBIDDEN.get(text[i])
    if (name) out.push({ char: text[i], name, index: i, context: text.slice(Math.max(0, i - 25), i + 25) })
  }
  return out
}

// A number token: optional qualifier, optional currency, digits with separators/decimals, optional magnitude or unit suffix.
const NUMBER_RE = /(?<![A-Za-z0-9.])([<>~]|\+)?\s?([$\u20AC\u00A3])?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\s?(?:%|x\b|\u00D7|k\b|K\b|M\b|B\b|bn\b|GW\b|MW\b|kW\b|w\b)|\+)?/g

/**
 * Number tokens in a text, normalized for comparison: "87%" -> "87", "1,200" -> "1200", "$3M" -> "3", "1.1 GW" -> "1.1".
 * Ordinals and list markers are not special-cased; callers strip markup before calling.
 */
export function numberTokens(text) {
  const out = []
  if (typeof text !== 'string') return out
  for (const m of text.matchAll(NUMBER_RE)) {
    const digits = m[3].replace(/,/g, '') + (m[4] ?? '')
    out.push({ raw: m[0].trim(), norm: normalizeNumber(digits), index: m.index })
  }
  return out
}

export function normalizeNumber(n) {
  const v = Number(String(n).replace(/,/g, ''))
  if (!Number.isFinite(v)) return String(n)
  return String(Math.round(v * 1000) / 1000)
}

/** All normalized numbers found in a set of texts. */
export function numberSet(texts) {
  const s = new Set()
  for (const t of texts) for (const tok of numberTokens(t)) s.add(tok.norm)
  return s
}

// Spelled-out small numbers are allowed in prose ("three handoffs") but counted for tracing when they carry a claim.
export const WORD_NUMBERS = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12' }

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Build replacement rules from spec entities. Longest match first, whole words, case-insensitive.
 * Rules whose external text equals the match are kept as no-ops so they still count as "covered".
 * The pattern also captures a determiner just before the match, so "the Lighthouse team" with a replacement that
 * starts with its own article does not read "the the onboarding redesign team".
 */
export function entityRules(entities = []) {
  const rules = []
  for (const e of entities) {
    for (const m of [e.match, ...(e.aliases ?? [])]) rules.push({ match: m, external: e.external, kind: e.kind })
  }
  rules.sort((a, b) => b.match.length - a.match.length)
  return rules.map((r) => ({
    ...r,
    re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(r.match)}(?![\\p{L}\\p{N}])`, 'giu'),
    reCtx: new RegExp(`(?<![\\p{L}\\p{N}])(?:(a|an|the)\\s+)?${escapeRe(r.match)}(?![\\p{L}\\p{N}])`, 'giu'),
  }))
}

// A replacement that brings its own determiner or possessive ("the ...", "our ...", "Microsoft's ...") replaces the
// source article instead of following it.
const DETERMINER = /^(?:a|an|the|our|its|their|his|her|this|that|these|those|each|every|[\p{L}\p{N}]+['\u2019]s)\s/iu

/** Apply entity rules to one string, keeping articles and sentence-start capitals right. */
export function applyEntities(text, rules) {
  if (typeof text !== 'string' || !rules.length) return text
  let out = text
  for (const r of rules) {
    if (r.external === r.match) continue
    out = out.replace(r.reCtx, (whole, article, offset, str) => {
      let rep = r.external
      const keepArticle = article && !DETERMINER.test(rep)
      const before = str.slice(0, offset)
      const sentenceStart = /(^|[.!?:]\s+|^\s*["\u201C])$/.test(before)
      if (keepArticle) rep = `${article} ${rep}`
      if (rep && (sentenceStart || (article && /^[A-Z]/.test(article)))) rep = rep[0].toUpperCase() + rep.slice(1)
      return rep
    })
  }
  return out.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim()
}

/** Entity matches (by original name) that still appear in a text. */
export function entityHits(text, rules, kinds = null) {
  const hits = []
  if (typeof text !== 'string') return hits
  for (const r of rules) {
    if (r.external === r.match) continue
    if (kinds && !kinds.includes(r.kind)) continue
    r.re.lastIndex = 0
    if (r.re.test(text)) hits.push(r.match)
    r.re.lastIndex = 0
  }
  return hits
}

/** Collapse whitespace and trim, for comparing rendered text. */
export const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** Plain-text word count. */
export const wordCount = (s) => squash(s).split(' ').filter(Boolean).length
