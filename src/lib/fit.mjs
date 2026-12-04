// Text-fit estimates for fixed boxes (PowerPoint never shrinks text in automated renders, so sizes are chosen up front).

/** Greedy word-wrap line count for text with `\n` paragraph breaks. */
export function wrapLines(text, charsPerLine) {
  let lines = 0
  for (const para of String(text).split('\n')) {
    let cur = 0
    lines++
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (cur === 0) cur = word.length
      else if (cur + 1 + word.length <= charsPerLine) cur += 1 + word.length
      else { lines++; cur = word.length }
    }
  }
  return lines
}

/**
 * Largest point size (stepping by 0.5) at which `text` fits a w x h inch box, or `min` when nothing fits.
 * em is the average glyph width as a share of the point size (0.5 suits Segoe UI body text; use ~0.55 for semibold).
 */
export function fitPt(text, { w, h, pt, min = pt - 4, em = 0.5, leading = 1.2, indent = 0, paraGap = 0 }) {
  const paras = String(text).split('\n').length
  for (let p = pt; p >= min; p -= 0.5) {
    const cpl = Math.max(4, Math.floor(((w - indent) * 72) / (p * em)))
    const height = (wrapLines(text, cpl) * p * leading + (paras - 1) * paraGap * p) / 72
    if (height <= h) return p
  }
  return min
}

/** True when text fits at the given size. */
export const fits = (text, box) => fitPt(text, { ...box, min: box.pt }) === box.pt && wrapsWithin(text, box)
function wrapsWithin(text, { w, h, pt, em = 0.5, leading = 1.2, indent = 0 }) {
  const cpl = Math.max(4, Math.floor(((w - indent) * 72) / (pt * em)))
  return (wrapLines(text, cpl) * pt * leading) / 72 <= h
}

/** Estimated height in inches of text set at `pt` in a box `w` inches wide. */
export function textHeight(text, { w, pt, em = 0.5, leading = 1.2, indent = 0 }) {
  const cpl = Math.max(4, Math.floor(((w - indent) * 72) / (pt * em)))
  return (wrapLines(text, cpl) * pt * leading) / 72
}

/** Share of a text's content words already present in another text (0..1), to avoid repeating a bullet in a paragraph. */
export function overlap(text, other) {
  const words = (s) => String(s).toLowerCase().match(/[a-z0-9%+]+/g)?.filter((w) => w.length > 3) ?? []
  const a = words(text)
  const b = new Set(words(other))
  return a.length ? a.filter((w) => b.has(w)).length / a.length : 0
}

/** First n sentences of a paragraph. A period inside a figure ("11.26M") does not end a sentence. */
export function sentences(text, n = 1) {
  const parts = String(text ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?]["\u201D)]?)\s+(?=["\u201C(]?[A-Z0-9])/)
  return parts.slice(0, n).join(' ').trim()
}

export const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** Estimated rendered width in inches of a short semibold string (hero numbers): digits and % are wider than letters. */
export function estimateWidth(text, pt) {
  let em = 0
  for (const ch of String(text)) {
    if (/[0-9]/.test(ch)) em += 0.6
    else if (ch === '%') em += 0.9
    else if (ch === ' ') em += 0.28
    else if (/[~+<>]/.test(ch)) em += 0.62
    else if (/[A-Zmw]/.test(ch)) em += 0.68
    else if (/[.,]/.test(ch)) em += 0.28
    else em += 0.54
  }
  return (em * pt) / 72
}
