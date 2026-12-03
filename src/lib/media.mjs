// Media files as images a renderer can place: a slide media item is exported from its deck through PowerPoint once
// and cached by the deck's size, timestamp and slide number; image kinds are used as they are.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { createHash } from 'node:crypto'
import { ROOT, WORK } from './paths.mjs'

export const IMAGE_KINDS = ['image', 'screenshot', 'photo', 'logo']
const RENDER = join(ROOT, 'src', 'qa', 'render-pptx.ps1')

/**
 * Path of a PNG or image file for a view media item ({ kind, path, slide }), or null when it has no picture (clips,
 * audio). Slides export at `width` pixels into `cacheDir` (default work\_media). Throws when the export fails.
 */
export function mediaImage(m, { cacheDir = join(WORK, '_media'), width = 1920 } = {}) {
  if (!m) return null
  if (IMAGE_KINDS.includes(m.kind)) return m.path
  if (m.kind !== 'slide') return null
  const st = statSync(m.path)
  const key = createHash('sha256').update(`${m.path}|${st.size}|${st.mtimeMs}|${m.slide}|${width}`).digest('hex').slice(0, 12)
  const out = join(cacheDir, `${basename(m.path, extname(m.path)).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40)}-s${m.slide}-${key}.png`)
  if (existsSync(out)) return out
  const tmp = join(cacheDir, `_export-${key}`)
  mkdirSync(tmp, { recursive: true })
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RENDER, '-Files', m.path, '-OutDir', tmp, '-Width', String(width), '-Slides', String(m.slide)], { encoding: 'utf8', timeout: 600000 })
  const name = basename(m.path, extname(m.path)).replace(/[^A-Za-z0-9]+/g, '-')
  const png = join(tmp, name, `slide-${String(m.slide).padStart(2, '0')}.png`)
  if (r.status !== 0 || !existsSync(png)) throw new Error(`could not export slide ${m.slide} of ${m.path}: ${(r.stderr || r.stdout || '').trim().slice(-400)}`)
  copyFileSync(png, out)
  return out
}
