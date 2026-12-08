// Brand tokens plus the Segoe Sans brand fonts, which Office keeps in its cloud-font cache (not installed system-wide).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BRAND_DIR, ROOT } from './paths.mjs'

export const tokens = JSON.parse(readFileSync(join(BRAND_DIR, 'tokens.json'), 'utf8'))
export const C = tokens.colors
export const G = tokens.gradients
export const F = tokens.fonts
export const LABELS = tokens.labels

// Themes (tokens.json `themes`, default `theme`). applyTheme replaces the color and gradient tokens in place, so every
// renderer that reads C, G, brandArt() or slideColors() follows; a build picks another theme with --theme.
const BASE = { colors: { ...C }, gradients: structuredClone(G) }
const ART = { hero: 'hero-art-cropped.jpg', heroVideo: 'hero-art-cropped.jpg', heroEmail: 'hero-art-email.jpg', logo: 'microsoft-logo.png', logoOnHero: 'microsoft-logo.png' }
let active = null
export const themeNames = () => Object.keys(tokens.themes ?? {})
export function applyTheme(name = tokens.theme ?? 'sunset') {
  const t = tokens.themes?.[name]
  if (!t) throw new Error(`unknown theme '${name}' (brand themes: ${themeNames().join(', ')})`)
  for (const k of Object.keys(C)) delete C[k]
  Object.assign(C, BASE.colors, t.colors ?? {})
  for (const k of Object.keys(G)) delete G[k]
  Object.assign(G, structuredClone(BASE.gradients), structuredClone(t.gradients ?? {}))
  active = name
  return name
}
export const activeTheme = () => active
/** File name (in brand/assets) of a brand picture for the active theme: hero, heroVideo, heroEmail, logo, logoOnHero. */
export const brandArt = (key) => tokens.themes?.[active]?.art?.[key] ?? ART[key]
/** Case-slide colors by role for the active theme (a dark theme can turn the slide black without touching pages). */
export function slideColors() {
  const base = { bg: C.white, text: C.ink, title: C.burgundy, accent: C.plum, figure: C.burgundy, problem: C.slate, card: C.tint, panel: C.grey10, rule: C.grey30, muted: C.grey60, bar: C.coral, tag: C.burgundy, headingBacking: C.white, badge: null, logo: ART.logo }
  return { ...base, ...(tokens.themes?.[active]?.slide ?? {}) }
}
applyTheme()

/** "#73262F" -> "73262F" (pptxgenjs and PowerPoint want bare hex). */
export const hex = (c) => String(c).replace(/^#/, '').toUpperCase()

export const asset = (name) => join(BRAND_DIR, 'assets', name)
export const copyright = (year = new Date().getFullYear()) => tokens.copyright.replace('{year}', String(year))
export const methodInfo = (key) => tokens.ciMethods[key] ?? { name: key, verb: key }
export const pillarInfo = (id) => tokens.ciPillars.find((p) => p.id === id) ?? null

/** CSS custom properties for every color token, e.g. --burgundy. */
export function cssVars() {
  const lines = Object.entries(C).map(([k, v]) => `--${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}: ${v};`)
  for (const [k, g] of Object.entries(G)) lines.push(`--grad-${k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}: ${g.css};`)
  lines.push(`--font-text: ${F.webStack};`, `--font-display: ${F.webDisplayStack};`)
  return `:root{${lines.join('')}}`
}

// ---------- Segoe Sans from the Office cloud-font cache ----------

function readNames(buf) {
  const numTables = buf.readUInt16BE(4)
  const tables = {}
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16
    tables[buf.toString('latin1', rec, rec + 4)] = { offset: buf.readUInt32BE(rec + 8), length: buf.readUInt32BE(rec + 12) }
  }
  const out = {}
  const name = tables.name
  if (name) {
    const base = name.offset
    const count = buf.readUInt16BE(base + 2)
    const strBase = base + buf.readUInt16BE(base + 4)
    for (let i = 0; i < count; i++) {
      const r = base + 6 + i * 12
      const [platform, , language, nameId, length, offset] = [0, 2, 4, 6, 8, 10].map((o) => buf.readUInt16BE(r + o))
      if (platform !== 3 || language !== 0x409 || out[nameId]) continue
      const bytes = Buffer.from(buf.subarray(strBase + offset, strBase + offset + length))
      out[nameId] = bytes.swap16().toString('utf16le')
    }
  }
  const os2 = tables['OS/2']
  out.weight = os2 ? buf.readUInt16BE(os2.offset + 4) : 400
  out.italic = os2 ? (buf.readUInt16BE(os2.offset + 62) & 1) === 1 : false
  return out
}

let fontCache = null
/**
 * Segoe Sans faces found locally: [{family, subfamily, weight, style, path}]. Empty when Office never cached them.
 * The family is the cache folder name ("Segoe Sans Text", "Segoe Sans Display"), the name Office itself uses; the
 * fonts' own typographic family is "Segoe Sans" for both, so it cannot tell Text from Display.
 */
export function brandFontFiles() {
  if (fontCache) return fontCache
  const dir = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'FontCache', '4', 'CloudFonts')
  const faces = []
  if (existsSync(dir)) {
    for (const fam of readdirSync(dir)) {
      if (!/^Segoe Sans (Text|Display)$/.test(fam)) continue
      for (const f of readdirSync(join(dir, fam))) {
        if (!/\.(ttf|otf)$/i.test(f)) continue
        const path = join(dir, fam, f)
        try {
          const n = readNames(readFileSync(path))
          const subfamily = n[17] ?? n[2] ?? 'Regular'
          faces.push({ family: fam, subfamily, weight: n.weight, style: n.italic ? 'italic' : 'normal', path })
        } catch { /* unreadable cache entry: skip */ }
      }
    }
  }
  const seen = new Set()
  fontCache = faces.filter((f) => {
    const k = `${f.family}|${f.weight}|${f.style}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return fontCache
}

/** @font-face rules for the brand fonts. `urlFor(path)` maps a font file to a URL the page can load (default file URL). */
export function fontFaceCss(urlFor = (p) => pathToFileURL(p).href) {
  return brandFontFiles()
    .map((f) => `@font-face{font-family:'${f.family}';src:url('${urlFor(f.path)}');font-weight:${f.weight};font-style:${f.style};font-display:block}`)
    .join('\n')
}

/** True when both brand families are available for HTML rendering. */
export const hasBrandFonts = () => {
  const fams = new Set(brandFontFiles().map((f) => f.family))
  return fams.has('Segoe Sans Text') && fams.has('Segoe Sans Display')
}

export { ROOT }
