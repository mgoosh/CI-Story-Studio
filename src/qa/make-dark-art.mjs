// Makes the brand art the dark theme uses (brand/tokens.json themes.dark): an abstract black hero band with coral and
// magenta light (drawn here in CSS, so no outside imagery) and the Microsoft logo with a white wordmark for dark
// backgrounds (the four squares keep their colors). Usage: node src/qa/make-dark-art.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { asset } from '../lib/brand.mjs'
import { withBrowser } from '../lib/browser.mjs'

const HERO = { w: 2296, h: 811 }

const heroHtml = `<!DOCTYPE html><html><head><style>
html, body { margin: 0; width: ${HERO.w}px; height: ${HERO.h}px; overflow: hidden; background: #0B0B0D; }
.glow { position: absolute; inset: 0;
  background:
    radial-gradient(ellipse 34% 62% at 80% 30%, rgba(253, 91, 62, .55), rgba(253, 91, 62, 0) 70%),
    radial-gradient(ellipse 30% 70% at 97% 92%, rgba(139, 46, 114, .55), rgba(139, 46, 114, 0) 72%),
    radial-gradient(ellipse 22% 40% at 64% 108%, rgba(232, 67, 46, .28), rgba(232, 67, 46, 0) 70%); }
.lines { position: absolute; inset: 0; opacity: .5;
  background: repeating-linear-gradient(118deg, rgba(255, 255, 255, .055) 0 1.5px, transparent 1.5px 34px);
  -webkit-mask-image: linear-gradient(90deg, transparent 38%, #000 82%); }
svg { position: absolute; inset: 0; }
.fade { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(11, 11, 13, .9) 0%, rgba(11, 11, 13, .55) 38%, rgba(11, 11, 13, 0) 62%); }
</style></head><body><div class="glow"></div><div class="lines"></div>
<svg viewBox="0 0 ${HERO.w} ${HERO.h}"><g fill="none" stroke-width="2">
<circle cx="1900" cy="300" r="250" stroke="rgba(255, 176, 159, .28)"/><circle cx="1900" cy="300" r="380" stroke="rgba(255, 176, 159, .16)"/>
<circle cx="1900" cy="300" r="520" stroke="rgba(255, 176, 159, .09)"/></g></svg><div class="fade"></div></body></html>`

const logoHtml = (src) => `<!DOCTYPE html><html><body><script>
(async () => {
  const im = new Image(); im.src = '${src}'; await im.decode()
  const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight
  const x = c.getContext('2d'); x.drawImage(im, 0, 0)
  const d = x.getImageData(0, 0, c.width, c.height); const p = d.data
  for (let i = 0; i < p.length; i += 4) {
    const [r, g, b, a] = [p[i], p[i + 1], p[i + 2], p[i + 3]]
    // The wordmark is grey (r, g and b within a few steps of each other); the squares are saturated, so they stay.
    if (a && Math.max(r, g, b) - Math.min(r, g, b) < 24) { p[i] = 255; p[i + 1] = 255; p[i + 2] = 255 }
  }
  x.putImageData(d, 0, 0); window.out = c.toDataURL('image/png')
})()
</script></body></html>`

await withBrowser(async (browser) => {
  const page = await browser.newPage()
  await page.setViewport({ width: HERO.w, height: HERO.h, deviceScaleFactor: 1 })
  await page.setContent(heroHtml)
  await page.screenshot({ path: asset('hero-art-dark.jpg'), type: 'jpeg', quality: 90 })
  const logo = `data:image/png;base64,${readFileSync(asset('microsoft-logo.png')).toString('base64')}`
  const p2 = await browser.newPage()
  await p2.setContent(logoHtml(logo))
  await p2.waitForFunction('window.out', { timeout: 20000 })
  const data = await p2.evaluate(() => window.out)
  writeFileSync(asset('microsoft-logo-white.png'), Buffer.from(data.split(',')[1], 'base64'))
})
console.log(`${asset('hero-art-dark.jpg')}\n${asset('microsoft-logo-white.png')}`)
