// Fidelity QA for the one-pager: render the PPTX through PowerPoint COM, set each slide beside the HTML page, and
// compare PowerPoint's own line counts and text bounds with what Chrome measured.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT } from '../lib/paths.mjs'
import { withBrowser } from '../lib/browser.mjs'

const RENDER = join(ROOT, 'src', 'qa', 'render-pptx.ps1')
const METRICS = join(dirname(fileURLToPath(import.meta.url)), 'pptx-metrics.ps1')

function ps(script, args) {
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`${basename(script)} failed: ${r.stderr || r.stdout}`)
  return r.stdout
}

/** PowerPoint renders of a deck: [png] in slide order (render-pptx.ps1 names the folder after the file). */
export function renderPptx(pptx, outDir, width = 1632) {
  ps(RENDER, ['-Files', pptx, '-OutDir', outDir, '-Width', String(width)])
  const dir = join(outDir, basename(pptx, extname(pptx)).replace(/[^A-Za-z0-9]+/g, '-'))
  return existsSync(dir) ? readdirSync(dir).filter((f) => /^slide-\d+\.png$/.test(f)).sort().map((f) => join(dir, f)) : []
}

/** PowerPoint's text layout per shape: [{ slide, shapes: [{ name, top, boundTop, boundHeight, lines, ... }] }] (points). */
export function pptxMetrics(pptx, outJson) {
  ps(METRICS, ['-File', pptx, '-Out', outJson])
  const data = JSON.parse(readFileSync(outJson, 'utf8').replace(/^\uFEFF/, ''))
  return (Array.isArray(data) ? data : [data]).map((s) => ({ ...s, shapes: [].concat(s.shapes ?? []) }))
}

/**
 * Compare Chrome's layout (scene) with PowerPoint's (metrics). Returns notes for text boxes that PowerPoint wraps to a
 * different number of lines or that end more than `tolerance` points lower than in Chrome.
 */
export function compareMetrics(scene, metrics, { tolerance = 3 } = {}) {
  const notes = []
  scene.forEach((page, i) => {
    const shapes = new Map((metrics.find((m) => m.slide === i + 1)?.shapes ?? []).map((s) => [s.name, s]))
    for (const it of page.items.filter((x) => x.type === 'text')) {
      const s = shapes.get(it.name)
      if (!s) { notes.push(`PowerPoint QA: ${page.name} '${it.name}' has no text shape in the PPTX.`); continue }
      const want = it.paragraphs.reduce((a, p) => a + p.lines, 0)
      if (s.lines > want) notes.push(`PowerPoint QA: ${page.name} '${it.name}' wraps to ${s.lines} lines in PowerPoint and ${want} in Chrome: check it for overflow.`)
      else if (s.lines < want) notes.push(`PowerPoint QA: ${page.name} '${it.name}' wraps to ${s.lines} lines in PowerPoint and ${want} in Chrome (fits; ends higher).`)
      if (it.shaped) continue
      const chromeBottom = Math.max(...it.paragraphs.map((p) => p.bottom)) * 72
      const drift = s.boundTop + s.boundHeight - chromeBottom
      if (drift > tolerance) notes.push(`PowerPoint QA: ${page.name} '${it.name}' ends ${drift.toFixed(1)}pt lower in PowerPoint than in Chrome.`)
    }
  })
  return notes
}

/** Side-by-side PNGs (HTML left, PowerPoint right), one per page. Returns the written files. */
export async function sideBySide(pairs, outDir) {
  const data = (f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`
  const out = []
  await withBrowser(async (browser) => {
    const page = await browser.newPage()
    for (const [i, [left, right]] of pairs.entries()) {
      await page.setViewport({ width: 1700, height: 1140, deviceScaleFactor: 1 })
      await page.setContent(`<body style="margin:0;background:#333;font:600 14px Segoe UI;color:#fff;display:flex;gap:20px;padding:12px">
${[['HTML (Chrome)', left], ['PPTX (PowerPoint)', right]].map(([t, f]) => `<div><div style="margin-bottom:6px">${t}</div><img src="${data(f)}" style="width:816px;height:1056px;background:#fff"></div>`).join('')}</body>`)
      const file = join(outDir, `compare-page-${i + 1}.png`)
      await page.screenshot({ path: file, fullPage: true })
      out.push(file)
    }
  })
  return out
}

/**
 * Full fidelity pass for a built one-pager: PowerPoint renders, side-by-side images and the metrics comparison.
 * Returns { slides, compare, notes }.
 */
export async function fidelityQa({ pptx, scene, screenshots, workDir }) {
  const slides = renderPptx(pptx, join(workDir, 'ppt'))
  const compare = await sideBySide(screenshots.map((s, i) => [s, slides[i]]).filter(([, p]) => p), workDir)
  const notes = compareMetrics(scene, pptxMetrics(pptx, join(workDir, 'pptx-metrics.json')))
  return { slides, compare, notes }
}
