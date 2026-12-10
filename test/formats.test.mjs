import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { notesFor, slideArtifacts, slideData, slideTexts, storyDeckData } from '../src/deck/index.mjs'
import { emailContent, emailTexts } from '../src/email/index.mjs'
import { sentences } from '../src/lib/fit.mjs'
import { loadStory, viewFor } from '../src/lib/spec.mjs'
import { buildModel } from '../src/onepager/model.mjs'
import { buildScript } from '../src/video/script.mjs'
import { untracedNumbers, vetBuild } from '../src/vetting/vet.mjs'

const FIXTURE = new URL('../fixtures/contoso/story.yaml', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const loaded = loadStory(FIXTURE)
const internal = viewFor(loaded, 'internal')
const external = viewFor(loaded, 'external')

test('a period inside a figure does not end a sentence in email and deck excerpts', () => {
  const text = 'Requests are worked by hand. In FY26 Azure handled 11.26M requests and approved 21%. Then volume grew.'
  assert.equal(sentences(text, 2), 'Requests are worked by hand. In FY26 Azure handled 11.26M requests and approved 21%.')
  assert.equal(sentences('No closing stop', 1), 'No closing stop')
})

test('number tracing ignores list ordinals but flags figures outside the tier', () => {
  assert.deepEqual(untracedNumbers('2.', external.allowedNumbers), [])
  assert.deepEqual(untracedNumbers('Onboarding is 68% faster', external.allowedNumbers), ['68%'])
  assert.deepEqual(untracedNumbers('Onboarding is >65% faster', external.allowedNumbers), [])
})

test('Gate B/C flags leaked names, dashes, untraced numbers and a missing draft marker', () => {
  const manifest = { formats: { email: { files: [], texts: [
    { where: 'a', text: 'Adele Vance said it best' },
    { where: 'b', text: 'Faster \u2014 and cheaper' },
    { where: 'c', text: 'Saved $1.2M a year' },
  ] } } }
  const v = vetBuild(loaded, external, manifest, { privacy: false })
  const all = v.errors.map((e) => e.message).join('\n')
  assert.match(all, /names Adele Vance/)
  assert.match(all, /em dash/)
  assert.match(all, /untraced number\(s\) \$1\.2M/)
  assert.match(all, /draft marker .* is missing/)
})

test('files in an output folder that the build did not make are vetted like rendered text', () => {
  const tierDir = mkdtempSync(join(tmpdir(), 'cz-unmanaged-'))
  const outDir = join(tierDir, 'v1')
  const py = join(mkdtempSync(join(tmpdir(), 'cz-make-')), 'make.py')
  const make = (file, lines) => {
    writeFileSync(py, `from pptx import Presentation\nfrom pptx.util import Inches\np = Presentation()\ns = p.slides.add_slide(p.slide_layouts[6])\nfor i, t in enumerate(${JSON.stringify(lines)}):\n    s.shapes.add_textbox(Inches(1), Inches(1 + i), Inches(6), Inches(1)).text_frame.text = t\np.save(r"${file}")\n`)
    execFileSync('python', [py])
  }
  execFileSync('python', ['-c', `import os; os.makedirs(r"${outDir}", exist_ok=True)`])
  make(join(outDir, 'Hand-made one-slide.pptx'), ['Onboarding is 68% faster for Adele Vance', external.marker])
  const bad = vetBuild(loaded, external, { outDir, formats: {} }, { privacy: false })
  const msgs = bad.errors.map((e) => `${e.where} ${e.message}`).join('\n')
  assert.match(msgs, /unmanaged:Hand-made one-slide\.pptx:slide 1.*untraced number\(s\) 68%/)
  assert.match(msgs, /names Adele Vance/)
  make(join(outDir, 'Hand-made one-slide.pptx'), ['Onboarding is >65% faster', external.marker])
  make(join(tierDir, 'Stray.pptx'), ['Onboarding is >65% faster', external.marker])
  const ok = vetBuild(loaded, external, { outDir, formats: {} }, { privacy: false })
  assert.deepEqual(ok.errors, [])
  assert.ok(ok.warnings.some((w) => w.where === 'unmanaged:..\\Stray.pptx' && /outside every version folder/.test(w.message)))
  assert.deepEqual(ok.unmanaged.map((u) => [u.file, u.problems]), [['Hand-made one-slide.pptx', 0], ['..\\Stray.pptx', 0]])
})

test('case slide and story deck carry tier-correct figures and the draft marker', () => {
  const ext = JSON.stringify({ c: slideData(external), d: storyDeckData(external, 'ebc') })
  assert.ok(ext.includes('>65%') && !ext.includes('68%') && !ext.includes('Adele Vance') && !ext.includes('$1.2M'))
  assert.ok(slideTexts(slideData(external)).some((t) => t.text === external.marker))
  const int = JSON.stringify(slideData(internal))
  assert.ok(int.includes('68%') && !int.includes(external.marker))
})

test('the case slide reads left to right in three parts: few words, two numbers, the method path and one real artifact', () => {
  const cands = slideArtifacts(internal).map((a) => ({ ...a, png: `${a.media.id}.png`, size: { w: 1600, h: 900 } }))
  assert.deepEqual(cands.map((a) => [a.media.id, a.column]), [['flow-chart', 'challenge']])
  const d = slideData(internal, { artifacts: cands })
  assert.deepEqual(d.columns.headings, ['The challenge', 'What we did', 'The impact'])
  assert.deepEqual(d.hero.items.map((m) => m.value), ['68%', '3'])
  assert.equal(d.methods.rows.length, 4)
  // The stat is a figure the context sentence does not already say.
  assert.ok(d.context.text.includes('25 days') && d.stat.value !== '25 days', d.stat?.value)
  // The artifact keeps its shape, sits under the challenge and ends above the lesson band.
  assert.equal(d.artifact.x, d.columns.x[0])
  assert.ok(Math.abs(d.artifact.w / d.artifact.h - 16 / 9) < 0.01 && d.artifact.w <= d.columns.w && d.artifact.footY + 0.26 <= 6.02)
  const words = slideTexts(d).filter((t) => !/marker|eyebrow/.test(t.where)).reduce((n, t) => n + t.text.split(/\s+/).length, 0)
  assert.ok(words <= 150, `${words} words on the slide`)
  // An approach artifact goes under the first three methods; with no room anywhere the slide shows none.
  const approach = slideData(internal, { artifacts: [{ ...cands[0], column: 'approach' }] })
  assert.deepEqual([approach.artifact.x, approach.methods.rows.length], [approach.columns.x[1], 3])
  const crowded = { ...internal, headline: 'Partner onboarding went from weeks of waiting in queues to one owner and one intake for every partner' }
  assert.equal(slideData(crowded, { artifacts: [cands[0]] }).artifact, null)
  // External: the internal-only artifact stays out, so challenge points the context does not say fill that column.
  assert.deepEqual(slideArtifacts(external), [])
  const ext = slideData(external)
  assert.deepEqual([ext.artifact, ext.stat], [null, null])
  assert.deepEqual(ext.points.items, ['Onboarding took several weeks end to end, mostly spent waiting in queues', 'Growth plans assumed many more partners next year'])
  assert.deepEqual(slideArtifacts({ ...internal, formats: { ...internal.formats, slide: { artifact: false } } }), [])
})

test('email variants follow the tier and report every visible string', () => {
  const fyi = emailContent(internal, 'cvp-fyi')
  assert.match(fyi.subject, /^FYI, a Customer Zero story: Partner onboarding 68% faster/)
  const follow = emailTexts(emailContent(external, 'ebc-followup')).map((t) => t.text).join('\n')
  assert.ok(follow.includes(external.marker) && follow.includes('>65%') && !follow.includes('Adele'))
})

test('a quote kept as context (problem or praise) appears in no format, so a removed quote stays removed everywhere', () => {
  // Power Harvesting v4: the one-pager dropped a problem quote, but the email still printed it.
  const spec = { ...loaded.spec, quotes: loaded.spec.quotes.map((q) => ({ ...q, purpose: q.id === 'q-adele' ? 'problem' : 'praise' })) }
  for (const tier of ['internal', 'external']) {
    const view = viewFor({ ...loaded, spec }, tier)
    assert.deepEqual([view.quotes.all, view.quotes.opening, view.quotes.closing, view.quotes.video], [[], null, null, null])
    const deck = storyDeckData(view, 'ebc')
    const shown = [
      ...emailTexts(emailContent(view, tier === 'internal' ? 'cvp-fyi' : 'ebc-followup')).map((t) => t.text),
      JSON.stringify(deck), ...notesFor(view, deck.slides, 'ebc'),
      JSON.stringify(buildModel(view).model),
      ...buildScript(view).scenes.flatMap((s) => s.lines.map((l) => l.text)),
    ].join('\n')
    for (const q of spec.quotes) assert.ok(!shown.includes(q.text.slice(0, 40)), `${tier}: ${q.id} appears`)
    assert.ok(!buildScript(view).scenes.some((s) => s.type === 'quote'))
  }
})

test('a brand theme swaps colors, gradients, art and slide roles, and the default theme stays exactly as it was', async () => {
  const brand = await import('../src/lib/brand.mjs')
  const before = { css: brand.cssVars(), slide: brand.slideColors(), hero: brand.brandArt('hero') }
  assert.equal(brand.activeTheme(), 'sunset')
  assert.deepEqual([before.hero, before.slide.bg, before.slide.title, before.slide.card], ['hero-art-cropped.jpg', '#FFFFFF', '#73262F', '#FDF0F0'])
  try {
    brand.applyTheme('dark')
    assert.deepEqual([brand.C.burgundy, brand.C.heroText, brand.brandArt('hero'), brand.brandArt('logoOnHero'), brand.brandArt('heroVideo')], ['#141414', '#FFFFFF', 'hero-art-dark.jpg', 'microsoft-logo-white.png', 'hero-art-cropped.jpg'])
    assert.equal(brand.slideColors().bg, '#0B0B0D')
    assert.deepEqual(brand.G.title.stops[0], ['#FFFFFF', 0.35])
    assert.throws(() => brand.applyTheme('neon'), /unknown theme 'neon' \(brand themes: sunset, dark\)/)
  } finally {
    brand.applyTheme('sunset')
  }
  assert.deepEqual({ css: brand.cssVars(), slide: brand.slideColors(), hero: brand.brandArt('hero') }, before)
})

test('the CI lesson closes the case slide, the story deck and the email in both tiers', () => {
  for (const view of [internal, external]) {
    assert.equal(slideData(view).lesson.text, view.lesson)
    assert.equal(storyDeckData(view, 'ebc').slides.at(-1).lesson.text, view.lesson)
    assert.ok(emailTexts(emailContent(view, 'cvp-fyi')).some((t) => t.text === `The CI lesson ${view.lesson}`))
  }
  const none = { ...internal, lesson: null }
  assert.equal(slideData(none).lesson, null)
  assert.equal(storyDeckData(none, 'ebc').slides.at(-1).lesson, null)
})

test('without PPTX Builder the case slide is skipped with a note, and the build still succeeds', () => {
  const out = mkdtempSync(join(tmpdir(), 'cz-noppt-'))
  const root = fileURLToPath(new URL('..', import.meta.url))
  const r = spawnSync(process.execPath, ['src/cli.mjs', 'build', FIXTURE, '--formats', 'slide', '--tier', 'internal', '--out', out], { cwd: root, env: { ...process.env, PPT_BUILDER_ROOT: join(out, 'missing') }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  const m = JSON.parse(readFileSync(join(out, 'internal', 'v1', 'manifest.json'), 'utf8'))
  assert.match(m.formats.slide.skipped, /^PPTX Builder is not installed/)
  assert.match(readFileSync(join(out, 'internal', 'v1', 'vetting-report.txt'), 'utf8'), /0 error\(s\)[\s\S]*not built: PPTX Builder/)
})

test('metadata scrub removes people and tenant metadata but keeps a valid package', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-scrub-'))
  const pptx = join(dir, 'deck.pptx')
  const script = `
import zipfile
from pptx import Presentation
prs = Presentation()
prs.slides.add_slide(prs.slide_layouts[6])
prs.core_properties.author = "Adele Vance"
prs.core_properties.last_modified_by = "Adele Vance"
prs.save(r"${pptx}")
with zipfile.ZipFile(r"${pptx}", "a") as z:
    z.writestr("customXml/item1.xml", "<x>https://contoso.sharepoint.com/sites/secret</x>")
`
  writeFileSync(join(dir, 'make.py'), script)
  execFileSync('python', [join(dir, 'make.py')])
  execFileSync('python', [new URL('../src/vetting/scrub_pptx.py', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), pptx, '--title', 'Story'])
  const check = execFileSync('python', ['-c', `import zipfile; from pptx import Presentation; p = Presentation(r"${pptx}"); z = zipfile.ZipFile(r"${pptx}"); print(p.core_properties.author, p.core_properties.last_modified_by, any(n.startswith("customXml/") for n in z.namelist()), len(p.slides))`], { encoding: 'utf8' }).trim()
  assert.equal(check, 'Microsoft Microsoft False 1')
})

test('library metadata check passes empty SharePoint columns and flags filled ones or internal links', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cz-libmeta-'))
  const props = '<?xml version="1.0"?><p:properties xmlns:p="http://schemas.microsoft.com/office/2006/metadata/properties"><documentManagement>'
  const make = (name, columns) => {
    const file = join(dir, name)
    writeFileSync(join(dir, 'make.py'), `import zipfile
with zipfile.ZipFile(r"${file}", "w") as z:
    z.writestr("docProps/custom.xml", '<Properties><property fmtid="x" pid="2" name="ContentTypeId"><vt:lpwstr>0x0101</vt:lpwstr></property></Properties>')
    z.writestr("customXml/item1.xml", '${props}${columns}</documentManagement></p:properties>')
`)
    execFileSync('python', [join(dir, 'make.py')])
    return JSON.parse(execFileSync('python', [new URL('../src/vetting/library_meta.py', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), file], { encoding: 'utf8' }))
  }
  assert.equal(make('empty.pptx', '<TaxCatchAll xmlns="dd08" xsi:nil="true"/>').benign, true)
  const leak = make('filled.pptx', '<Owner><DisplayName>Adele Vance</DisplayName></Owner><Link>https://contoso.sharepoint.com/sites/secret</Link>')
  assert.equal(leak.benign, false)
  assert.ok(leak.reasons.some((r) => r.includes('contoso.sharepoint.com')) && leak.reasons.some((r) => r.includes('DisplayName')))
})
