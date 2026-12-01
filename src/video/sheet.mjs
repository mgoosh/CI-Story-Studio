// Contact sheets: labeled grids of QA stills (12 per sheet, 4 x 3) for quick visual review.
import { mkdirSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { serve, withBrowser } from '../lib/browser.mjs'

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** shots: [{ file, t, label }] (files in one folder). Writes sheet-N.png into outDir; returns the paths. */
export async function contactSheets(shots, outDir, { per = 12, title = '' } = {}) {
  if (!shots.length) return []
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  const root = dirname(shots[0].file)
  const server = await serve(root)
  const sheets = []
  try {
    await withBrowser(async (browser) => {
      const page = await browser.newPage()
      await page.setViewport({ width: 1940, height: 900 })
      for (let s = 0; s * per < shots.length; s++) {
        const group = shots.slice(s * per, s * per + per)
        const cells = group.map((x) => `<div class="c"><img src="${server.base}/${encodeURIComponent(basename(x.file))}"><span>${esc(`${x.t.toFixed(2)}s ${x.label ?? ''}`)}</span></div>`).join('')
        const html = `<html><body style="margin:0;background:#1d1d1f;font:600 18px 'Segoe UI';color:#fff">
          ${title ? `<div style="padding:8px 10px 2px">${esc(title)} (sheet ${s + 1})</div>` : ''}
          <div style="display:grid;grid-template-columns:repeat(4,480px);gap:4px;padding:4px">${cells}</div>
          <style>.c{position:relative}.c img{width:480px;height:270px;display:block}.c span{position:absolute;left:6px;top:4px;background:#000c;padding:1px 7px;border-radius:3px}</style></body></html>`
        await page.setContent(html, { waitUntil: 'load' })
        await page.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = r; im.onerror = r })))))
        const rows = Math.ceil(group.length / 4)
        const out = join(outDir, `sheet-${s + 1}.png`)
        await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1932, height: (title ? 30 : 0) + 4 + rows * 274 } })
        sheets.push(out)
      }
    }, { width: 1940, height: 900 })
  } finally {
    await server.close()
  }
  return sheets
}
