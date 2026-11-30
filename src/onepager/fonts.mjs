// Brand fonts for the one-pager: @font-face rules for the HTML render and PowerPoint face names for the PPTX.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { brandFontFiles, hasBrandFonts } from '../lib/brand.mjs'

const FAMILIES = ['Segoe Sans Text', 'Segoe Sans Display']
const CLOUD_DIR = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'FontCache', '4', 'CloudFonts')

function os2(buf) {
  const numTables = buf.readUInt16BE(4)
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16
    if (buf.toString('latin1', rec, rec + 4) !== 'OS/2') continue
    const off = buf.readUInt32BE(rec + 8)
    return { weight: buf.readUInt16BE(off + 4), italic: (buf.readUInt16BE(off + 62) & 1) === 1 }
  }
  return { weight: 400, italic: false }
}

// brand.mjs keys faces by the typographic family (name ID 16), which is "Segoe Sans" for both Text and Display, so
// its dedupe keeps only one of them. The cache folder name is the family Office itself uses.
function scanCloudFonts() {
  const faces = []
  for (const family of FAMILIES) {
    const dir = join(CLOUD_DIR, family)
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir)) {
      if (!/\.(ttf|otf)$/i.test(f)) continue
      const path = join(dir, f)
      try {
        const { weight, italic } = os2(readFileSync(path))
        faces.push({ family, weight, style: italic ? 'italic' : 'normal', path })
      } catch { /* unreadable cache entry */ }
    }
  }
  const seen = new Set()
  return faces.filter((f) => {
    const k = `${f.family}|${f.weight}|${f.style}`
    return seen.has(k) ? false : seen.add(k)
  })
}

let cached = null
/** Segoe Sans Text and Display faces available for the HTML render: [{family, weight, style, path}]. */
export function onePagerFonts() {
  if (cached) return cached
  cached = hasBrandFonts() ? brandFontFiles().filter((f) => FAMILIES.includes(f.family)) : scanCloudFonts()
  return cached
}

/** True when both families are available (otherwise the HTML falls back to Segoe UI). */
export const fontsComplete = () => FAMILIES.every((fam) => onePagerFonts().some((f) => f.family === fam))

/** @font-face rules; `urlFor(face)` returns the URL the page loads the file from. */
export function fontFaceRules(urlFor) {
  return onePagerFonts()
    .map((f) => `@font-face{font-family:'${f.family}';src:url('${urlFor(f)}') format('truetype');font-weight:${f.weight};font-style:${f.style};font-display:block}`)
    .join('\n')
}

/**
 * PowerPoint face for a CSS family and weight. Office exposes each Segoe Sans weight as its own family
 * ("Segoe Sans Text Semibold"), with bold as the style-linked bold of the base family.
 */
export function pptFont(family, weight = 400) {
  const w = Number(weight) || 400
  const m = /^Segoe (Sans (?:Text|Display)|UI(?: Variable (?:Text|Display))?)$/i.exec(family ?? '')
  if (m) {
    const base = /^Segoe UI Variable/i.test(family) ? 'Segoe UI' : family
    if (w >= 700) return { face: base, bold: true }
    if (w >= 600) return { face: `${base} Semibold`, bold: false }
    if (/Display/.test(base) && w < 400) return { face: `${base} ${w <= 250 ? 'Thin' : w <= 320 ? 'Light' : 'Semilight'}`, bold: false }
    if (base === 'Segoe UI' && w < 400) return { face: `Segoe UI ${w <= 320 ? 'Light' : 'Semilight'}`, bold: false }
    return { face: base, bold: false }
  }
  return { face: family || 'Segoe Sans Text', bold: w >= 600 }
}
