import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import JSZip from 'jszip'
import { withBrowser } from '../src/lib/browser.mjs'
import { workDir } from '../src/lib/paths.mjs'
import { loadStory, viewFor } from '../src/lib/spec.mjs'
import { forbiddenChars } from '../src/lib/text.mjs'
import { pptFont } from '../src/onepager/fonts.mjs'
import { sceneFromPage, textGeometry, txBodyXml, writePptx } from '../src/onepager/html2pptx.mjs'
import { openOnePager } from '../src/onepager/index.mjs'
import { distinctKinds } from '../src/onepager/icons.mjs'
import { buildModel } from '../src/onepager/model.mjs'

const FIXTURE = new URL('../fixtures/contoso/story.yaml', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

test('one-pager model: without a cleared quote the quote slot carries the audience angle', () => {
  const loaded = loadStory(FIXTURE)
  const ext = { ...viewFor(loaded, 'external'), quotes: { opening: null } }
  const { model, notes } = buildModel(ext)
  assert.equal(model.quote.callout, true)
  assert.equal(model.quote.text, ext.audiences.ebc.angle)
  assert.equal(model.quote.attribution, ext.audiences.ebc.ask ?? '')
  assert.ok(notes.some((n) => n.includes('ebc audience angle')))
  assert.equal(buildModel(ext, { audience: 'cvp' }).model.quote.text, ext.audiences.cvp.angle)
  const internal = viewFor(loaded, 'internal')
  if (internal.quotes.opening) assert.ok(!buildModel(internal).model.quote.callout)
})

test('one-pager icons: repeated unlock kinds get distinct alternates', () => {
  assert.deepEqual(distinctKinds(['ai', 'policy', 'policy']), ['ai', 'policy', 'key'])
  assert.equal(new Set(distinctKinds(['policy', 'policy', 'policy', 'policy'])).size, 4)
})

test('one-pager texts: external shows the draft marker and none of the internal-only lines', async () => {
  const loaded = loadStory(FIXTURE)
  const texts = {}
  await withBrowser(async (browser) => {
    for (const tier of ['internal', 'external']) {
      const r = await openOnePager(browser, viewFor(loaded, tier), { workDir: workDir('test-onepager', tier) })
      try {
        texts[tier] = r.texts
      } finally {
        await r.close()
      }
    }
  })
  const all = (tier) => texts[tier].map((t) => t.text).join('\n')
  assert.ok(texts.external.some((t) => t.where.startsWith('front.') && t.text === 'DRAFT, pending approval for external use'))
  assert.ok(texts.external.some((t) => t.where.startsWith('back.') && t.text === 'DRAFT, pending approval for external use'))
  for (const s of ['$1.2M', 'Adele Vance', 'Lee Gu', 'Megan Bowen', 'Lighthouse', 'Contoso', '68%']) assert.ok(!all('external').includes(s), `external leaks ${s}`)
  assert.ok(all('internal').includes('$1.2M') && all('internal').includes('Adele Vance'))
  assert.ok(!all('internal').includes('DRAFT'))
  for (const tier of ['internal', 'external']) assert.ok(texts[tier].some((t) => t.where.startsWith('back.') && t.text.includes(loaded.spec.story.lesson)), `${tier} one-pager has no CI lesson`)
  for (const tier of ['internal', 'external']) assert.deepEqual(forbiddenChars(all(tier)), [])
})

test('converter maps an HTML snippet to native text runs, bullets and a gradient shape', async () => {
  const html = `<section class="page" style="position:relative;width:8.5in;height:11in;margin:0">
<div data-x="shape" data-name="Card" data-grad="card" style="position:absolute;left:1in;top:1in;width:3in;height:2in;border-radius:.125in"></div>
<div data-x="text" data-name="Body" style="position:absolute;left:1in;top:4in;width:3in;font:400 12pt/1.5 'Segoe Sans Text'">
<h3 style="margin:0;font:600 16pt/1.2 'Segoe Sans Display';color:#404040">Head</h3>
<ul style="margin:0;padding:0;list-style:none"><li style="padding-left:.2in;margin-top:6pt"><span class="bul" style="display:inline-block;width:.2in;margin-left:-.2in;color:#902C93">\u2713</span>Point <b>bold</b></li></ul>
</div>
<div data-x="text" data-name="Balanced" style="position:absolute;left:1in;top:6in;width:2.3in;font:350 24pt/1.2 'Segoe Sans Display';text-align:right;text-wrap:balance">The Power of CI<br>to Transform</div></section>`
  let scene
  await withBrowser(async (browser) => {
    const page = await browser.newPage()
    await page.setContent(`<body style="margin:0">${html}</body>`)
    scene = await sceneFromPage(page)
  })
  const card = scene[0].items.find((i) => i.name === 'Card')
  assert.equal(card.type, 'shape')
  assert.equal(card.grad, 'card')
  assert.ok(Math.abs(card.box.x - 1) < 0.01 && Math.abs(card.box.w - 3) < 0.01 && Math.abs(card.radius - 0.125) < 0.005)

  const body = scene[0].items.find((i) => i.name === 'Body')
  const [h, li] = body.paragraphs
  assert.equal(body.paragraphs.length, 2)
  assert.deepEqual(h.runs.map((r) => [r.text, r.family, r.weight, r.size]), [['Head', 'Segoe Sans Display', 600, 16]])
  assert.deepEqual(li.runs.map((r) => [r.text, r.weight]), [['Point ', 400], ['bold', 700]])
  assert.equal(li.bullet.char, '\u2713')
  assert.equal(li.bullet.color, '902C93')
  assert.ok(Math.abs(li.lineHeight - 18) < 0.01 && Math.abs(li.top - h.bottom - 6 / 72) < 0.01)
  const balanced = scene[0].items.find((i) => i.name === 'Balanced').paragraphs[0]
  assert.deepEqual(balanced.runs.map((r) => (r.br ? '<br>' : r.text)), ['The Power of CI', '<br>', 'to Transform'])
  assert.equal(balanced.align, 'r')

  const xml = txBodyXml(body, textGeometry(body))
  assert.equal((xml.match(/<a:pPr /g) ?? []).length, 2)
  assert.match(xml, /<a:latin typeface="Segoe Sans Display Semibold"\/>/)
  assert.match(xml, /<a:buClr><a:srgbClr val="902C93"\/><\/a:buClr>.*<a:buChar char="\u2713"\/>/)
  assert.match(xml, /<a:rPr [^>]*b="1"[^>]*>.*?<a:t>bold<\/a:t>/)
  assert.match(xml, /<a:lnSpc><a:spcPts val="1800"\/><\/a:lnSpc>/)
  assert.deepEqual(pptFont('Segoe Sans Text', 700), { face: 'Segoe Sans Text', bold: true })
  assert.deepEqual(pptFont('Segoe Sans Display', 350), { face: 'Segoe Sans Display Semilight', bold: false })

  const file = join(workDir('test-onepager'), 'snippet.pptx')
  await writePptx(scene, file)
  const slide = await (await JSZip.loadAsync(readFileSync(file))).file('ppt/slides/slide1.xml').async('string')
  assert.match(slide, /name="Card"[\s\S]*?<a:prstGeom prst="roundRect">[\s\S]*?<a:gradFill/)
  assert.match(slide, /name="Body"[\s\S]*?txBox="1"[\s\S]*?<a:t>Point <\/a:t>/)
})
