// Brand fonts for the stage page: the Segoe Sans faces from brand.mjs. If brand.mjs reports an incomplete set, the
// Office cloud-font cache is scanned here instead, taking each family from its folder name.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { brandFontFiles, hasBrandFonts } from '../lib/brand.mjs'

const FAMILIES = ['Segoe Sans Display', 'Segoe Sans Text']

function faceInfo(path) {
  const buf = readFileSync(path)
  const count = buf.readUInt16BE(4)
  for (let i = 0; i < count; i++) {
    const rec = 12 + i * 16
    if (buf.toString('latin1', rec, rec + 4) !== 'OS/2') continue
    const off = buf.readUInt32BE(rec + 8)
    return { weight: buf.readUInt16BE(off + 4), style: buf.readUInt16BE(off + 62) & 1 ? 'italic' : 'normal' }
  }
  return { weight: 400, style: 'normal' }
}

function scanCache() {
  const dir = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'FontCache', '4', 'CloudFonts')
  const faces = []
  for (const family of FAMILIES) {
    const sub = join(dir, family)
    if (!existsSync(sub)) continue
    for (const f of readdirSync(sub)) {
      if (!/\.(ttf|otf)$/i.test(f)) continue
      try {
        faces.push({ family, path: join(sub, f), ...faceInfo(join(sub, f)) })
      } catch { /* unreadable cache entry */ }
    }
  }
  const seen = new Set()
  return faces.filter((f) => {
    const k = `${f.family}|${f.weight}|${f.style}`
    return seen.has(k) ? false : (seen.add(k), true)
  })
}

/**
 * @font-face CSS plus the static-server mounts that expose the font files.
 * Returns { css, mounts, families, source } where source is 'brand.mjs', 'cache-scan' or 'fallback'.
 */
export function stageFonts(prefix = '/fonts/') {
  const faces = hasBrandFonts() ? brandFontFiles() : scanCache()
  const source = !faces.length ? 'fallback' : hasBrandFonts() ? 'brand.mjs' : 'cache-scan'
  const mounts = {}
  const rules = faces.map((f, i) => {
    const url = `${prefix}f${i}${f.path.slice(f.path.lastIndexOf('.'))}`
    mounts[url] = f.path
    return `@font-face{font-family:'${f.family}';src:url('${url}');font-weight:${f.weight};font-style:${f.style};font-display:block}`
  })
  return { css: rules.join('\n'), mounts, families: [...new Set(faces.map((f) => f.family))], source }
}
