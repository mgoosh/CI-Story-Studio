// Headless Chrome helpers shared by the HTML-based renderers (one-pager, email preview, video stage).
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import puppeteer from 'puppeteer-core'
import { CHROME } from './paths.mjs'

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav',
}

/**
 * Serve `root` on 127.0.0.1 (random port). `mounts` maps URL prefixes to extra folders or single files,
 * e.g. { '/brand/': brandDir, '/timeline.json': file }. Returns { base, close() }.
 */
export async function serve(root, mounts = {}) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0])
    if (url === '/favicon.ico') return res.writeHead(204).end()
    let file = null
    for (const [prefix, target] of Object.entries(mounts)) {
      if (url === prefix) { file = target; break }
      if (prefix.endsWith('/') && url.startsWith(prefix)) {
        const candidate = resolve(join(target, normalize(url.slice(prefix.length))))
        if (candidate.startsWith(resolve(target))) file = candidate
        break
      }
    }
    if (!file) {
      const candidate = resolve(join(root, normalize(url === '/' ? '/index.html' : url)))
      if (candidate.startsWith(resolve(root))) file = candidate
    }
    if (!file) return res.writeHead(403).end()
    try {
      const body = readFileSync(file)
      res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) }
}

/** Launch headless Chrome, run fn(browser), always close. */
export async function withBrowser(fn, { width = 1600, height = 900, args = [] } = {}) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    defaultViewport: { width, height, deviceScaleFactor: 1 },
    args: ['--force-color-profile=srgb', '--hide-scrollbars', '--lang=en-US', '--allow-file-access-from-files', ...args],
  })
  try {
    return await fn(browser)
  } finally {
    await browser.close().catch(() => {})
  }
}

/** Open a page, collect console errors and failed requests. Returns { page, problems }. */
export async function openPage(browser, url, { viewport } = {}) {
  const page = await browser.newPage()
  if (viewport) await page.setViewport(viewport)
  const problems = []
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`) })
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`))
  await page.goto(url, { waitUntil: 'networkidle0' })
  await page.evaluate(() => document.fonts.ready)
  return { page, problems }
}
