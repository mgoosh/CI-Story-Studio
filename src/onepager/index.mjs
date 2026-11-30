// CI one-pager renderer: front/back 8.5x11 portrait in the CI format, designed in HTML, printed to PDF by Chrome and
// ported to an editable PowerPoint file by the DOM-to-PPTX converter.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openPage, serve, withBrowser } from '../lib/browser.mjs'
import { BRAND_DIR } from '../lib/paths.mjs'
import { fontFaceRules, fontsComplete, onePagerFonts } from './fonts.mjs'
import { rasterizeSvgs, sceneFromPage, writePptx } from './html2pptx.mjs'
import { buildModel } from './model.mjs'
import { fidelityQa } from './qa.mjs'
import { pageHtml } from './template/html.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const TEMPLATE_DIR = join(HERE, 'template')
const FONT_DIR = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'FontCache', '4', 'CloudFonts')
const SCREEN = { width: 1000, height: 1300, deviceScaleFactor: 2 }

const fontUrl = (f) => `/fonts/${relative(FONT_DIR, f.path).split(sep).map(encodeURIComponent).join('/')}`

// The text a reader sees in a text box, one line per paragraph. Generated bullets and list numbers are left out
// (they are PowerPoint bullets and numbering in the PPTX, not text) so number tracing only sees content.
const visibleText = (it) => it.paragraphs.map((p) => p.runs.map((r) => (r.br ? ' ' : r.text)).join('').replace(/\s+/g, ' ').trim()).join('\n')

function fitNotes(fit) {
  const notes = []
  for (const [region, l] of Object.entries(fit.levels ?? {})) if (l.index > 0) notes.push(`Fit: ${region} set at ${l.label} to fit.`)
  for (const o of fit.overflows ?? []) notes.push(`Does not fit (${o.region}): ${o.field ? `${o.field} ` : ''}${o.msg}. Shorten it and rebuild.`)
  for (const o of fit.sparse ?? []) notes.push(`Sparse (${o.region}): ${o.msg}.`)
  return notes
}

/**
 * Render the view's one-pager in an open browser, fit it and measure it. Returns { page, model, scene, texts, notes,
 * fit, close() }; the caller screenshots, prints or converts the open page, then calls close(). `texts` holds every
 * visible string (one entry per text box, paragraphs on separate lines) plus image alt texts, which the PPTX carries.
 */
export async function openOnePager(browser, view, { workDir, audience }) {
  mkdirSync(workDir, { recursive: true })
  const { model, notes } = buildModel(view, audience ? { audience } : {})
  if (!fontsComplete()) notes.push('Segoe Sans Text/Display not found in the Office cloud-font cache: HTML and PDF fall back to Segoe UI (the PPTX still names Segoe Sans).')
  const photoUrl = model.photo ? `/media/photo${extname(model.photo.path).toLowerCase()}` : null
  writeFileSync(join(workDir, 'onepager.html'), pageHtml(model, { fontCss: onePagerFonts().length ? fontFaceRules(fontUrl) : '', photoUrl }))
  const mounts = { '/template/': TEMPLATE_DIR, '/assets/': join(BRAND_DIR, 'assets'), '/fonts/': FONT_DIR }
  if (photoUrl) mounts[photoUrl] = model.photo.path
  const srv = await serve(workDir, mounts)
  let page = null
  try {
    const opened = await openPage(browser, `${srv.base}/onepager.html`, { viewport: SCREEN })
    page = opened.page
    await page.waitForFunction(() => window.__fit?.done, { timeout: 30000 })
    const fit = await page.evaluate(() => window.__fit)
    notes.push(...fitNotes(fit))
    for (const p of opened.problems) notes.push(`Render problem: ${p}`)
    const scene = await sceneFromPage(page)
    const texts = scene.flatMap((pg) => pg.items.flatMap((i) =>
      i.type === 'text' ? [{ where: `${pg.name}.${i.name}`, text: visibleText(i) }]
        : i.type === 'image' && i.alt ? [{ where: `${pg.name}.${i.name} (alt text)`, text: i.alt }] : []))
    return { page, model, scene, texts, notes, fit, close: async () => { await page.close().catch(() => {}); await srv.close() } }
  } catch (e) {
    if (page) await page.close().catch(() => {})
    await srv.close()
    throw e
  }
}

const sceneForJson = (scene) => scene.map((pg) => ({ ...pg, items: pg.items.map(({ data, svg, ...it }) => it) }))

/**
 * Build the one-pager deliverables for one tier.
 * outDir gets `${name}.pdf` and `${name}.pptx`; workDir keeps the HTML, page screenshots and the measured scene.
 * options.pptx passes converter options to writePptx; options.qa renders the PPTX through PowerPoint, writes
 * side-by-side comparisons to workDir and adds PowerPoint layout differences to the notes.
 * Returns { files: [{ path, kind, label }], texts: [{ where, text }], notes: [string], screenshots, qa }.
 */
export async function build({ view, outDir, workDir, name, log = console.log, options = {} }) {
  mkdirSync(outDir, { recursive: true })
  mkdirSync(workDir, { recursive: true })
  const pdf = join(outDir, `${name}.pdf`)
  const pptx = join(outDir, `${name}.pptx`)
  const shots = []
  let texts = [], notes = [], scene = null
  await withBrowser(async (browser) => {
    const r = await openOnePager(browser, view, { workDir, audience: options.audience })
    try {
      const pages = await r.page.$$('.page')
      for (const [i, el] of pages.entries()) {
        const file = join(workDir, `html-page-${i + 1}.png`)
        await el.screenshot({ path: file })
        shots.push(file)
      }
      await r.page.pdf({ path: pdf, printBackground: true, preferCSSPageSize: true })
      await rasterizeSvgs(browser, r.scene)
      writeFileSync(join(workDir, 'scene.json'), JSON.stringify(sceneForJson(r.scene), null, 1))
      await writePptx(r.scene, pptx, { title: view.title, subject: `${view.label} (${view.tier} one-pager)`, ...(options.pptx ?? {}) })
      texts = r.texts
      notes = r.notes
      scene = r.scene
    } finally {
      await r.close()
    }
  }, { width: SCREEN.width, height: SCREEN.height })
  let qa = null
  if (options.qa) {
    qa = await fidelityQa({ pptx, scene, screenshots: shots, workDir })
    notes.push(...(qa.notes.length ? qa.notes : ['PowerPoint QA: every text box wraps to the same lines as in Chrome.']))
  }
  log(`one-pager (${view.tier}): ${pdf}`)
  log(`one-pager (${view.tier}): ${pptx}`)
  for (const n of notes) log(`  note: ${n}`)
  return {
    files: [
      { path: pdf, kind: 'pdf', label: `One-pager PDF (${view.tier})` },
      { path: pptx, kind: 'pptx', label: `One-pager PowerPoint, editable (${view.tier})` },
    ],
    texts,
    notes,
    screenshots: shots,
    qa,
  }
}
