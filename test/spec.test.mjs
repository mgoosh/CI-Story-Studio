import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import YAML from 'yaml'
import { lintStory } from '../src/lib/lint.mjs'
import { formatInputs, loadStory, TIERS, viewFor } from '../src/lib/spec.mjs'
import { applyEntities, entityRules, forbiddenChars, numberTokens } from '../src/lib/text.mjs'

const FIXTURE = new URL('../fixtures/contoso/story.yaml', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

/** Copy the fixture, apply a mutation to its parsed spec, and return the loaded result. */
function mutated(mutate) {
  const dir = mkdtempSync(join(tmpdir(), 'cz-spec-'))
  cpSync(join(FIXTURE, '..'), dir, { recursive: true })
  const file = join(dir, 'story.yaml')
  const spec = YAML.parse(readFileSync(file, 'utf8'))
  mutate(spec)
  writeFileSync(file, YAML.stringify(spec))
  return loadStory(file)
}

test('fixture passes Gate A with no errors', () => {
  assert.deepEqual(lintStory(loadStory(FIXTURE)).errors, [])
})

test('metric placeholders render the tier display form or the external fallback', () => {
  const loaded = loadStory(FIXTURE)
  assert.equal(viewFor(loaded, 'internal').headline, 'Partner onboarding 68% faster in one quarter')
  assert.equal(viewFor(loaded, 'external').headline, 'Partner onboarding >65% faster in one quarter')
  assert.match(viewFor(loaded, 'external').challenge.points[0], /^Onboarding took several weeks/)
})

test('external view drops internal-only lines, cost figures, unconsented quotes and exact values', () => {
  const ext = viewFor(loadStory(FIXTURE), 'external')
  assert.ok(!ext.results.accomplished.some((s) => /savings/.test(s)))
  assert.ok(!ext.metrics.some((m) => m.isCost))
  assert.deepEqual(ext.quotes.all.map((q) => q.id), ['q-adele'])
  assert.equal(ext.quotes.closing, null)
  assert.ok(ext.metrics.every((m) => m.value === null && m.baseline === null && m.after === null))
  assert.ok(!ext.allowedNumbers.has('68') && ext.allowedNumbers.has('65'))
  assert.equal(ext.marker, 'DRAFT, pending approval for external use')
  assert.equal(ext.media.byId['flow-chart'], undefined)
})

test('external media needs stated consent, and a clip is only as cleared as the quote it voices', () => {
  const loaded = mutated((s) => {
    s.media.push(
      { id: 'clip-lee', kind: 'video-clip', path: 'media/adele-vance.png', tiers: ['internal', 'external'], consent: 'granted', clip: { quote: 'q-lee' } },
      { id: 'clip-free', kind: 'video-clip', path: 'media/adele-vance.png', tiers: ['internal', 'external'], consent: 'granted', clip: { quote: 'Adele Vance walked the floor with Lee Gu.' } },
      { id: 'photo-unstated', kind: 'photo', path: 'media/adele-vance.png', tiers: ['external'], consent: 'not-needed' },
      { id: 'shot-unstated', kind: 'screenshot', path: 'media/onboarding-flow.png', tiers: ['external'] },
      { id: 'shot-ok', kind: 'screenshot', path: 'media/onboarding-flow.png', tiers: ['external'], consent: 'not-needed' },
      { id: 'photo-declined', kind: 'photo', path: 'media/adele-vance.png', tiers: ['internal'], consent: 'declined' },
    )
  })
  const ext = viewFor(loaded, 'external'), int = viewFor(loaded, 'internal')
  assert.deepEqual(ext.media.list.map((m) => m.id), ['photo-adele', 'clip-free', 'shot-ok'])
  assert.equal(ext.media.byId['clip-free'].clip.quote, 'The Partner Operations leader walked the floor with an onboarding program manager.')
  assert.ok(int.media.byId['clip-lee'] && !int.media.byId['photo-declined'])
  const warned = lintStory(loaded).warnings.filter((w) => w.path.startsWith('media.')).map((w) => w.path)
  assert.deepEqual(warned.sort(), ['media.clip-lee', 'media.photo-declined', 'media.photo-unstated', 'media.shot-unstated'])
})

test('format fingerprints change only for the formats and tiers a spec edit reaches', () => {
  const spec = loadStory(FIXTURE).spec
  const fp = (s) => Object.fromEntries(['deck', 'onepager', 'email', 'video'].flatMap((f) => TIERS.map((t) => [`${f}/${t}`, formatInputs(s, f, t)])))
  const base = fp(spec)
  const changed = (mutate) => {
    const s = structuredClone(spec)
    mutate(s)
    const now = fp(s)
    return Object.keys(now).filter((k) => now[k] !== base[k]).sort()
  }
  assert.deepEqual(changed((s) => { s.formats = { ...s.formats, video: { ...s.formats?.video, speed: 1.1 } } }), ['video/external', 'video/internal'])
  assert.deepEqual(changed((s) => { s.approvals = { ...s.approvals, status: 'approved' } }), ['deck/external', 'email/external', 'onepager/external', 'video/external'])
  assert.equal(changed((s) => { s.meta.title += ' today' }).length, 8)
  assert.deepEqual(changed((s) => { s.meta = Object.fromEntries(Object.entries(s.meta).reverse()) }), [])
})

test('entity replacement keeps articles and sentence capitals readable', () => {
  const rules = entityRules([
    { match: 'Project Lighthouse', aliases: ['Lighthouse'], kind: 'codename', external: 'the onboarding redesign' },
    { match: 'Adele Vance', kind: 'person', external: 'the Partner Operations leader' },
    { match: 'Contoso Partner Operations', kind: 'team', external: 'a partner operations team at Microsoft' },
    { match: 'E&E MarTech team', kind: 'team', external: "Microsoft's marketing technology team" },
  ])
  assert.equal(applyEntities('Project Lighthouse started in March.', rules), 'The onboarding redesign started in March.')
  assert.equal(applyEntities('We joined the Lighthouse kickoff.', rules), 'We joined the onboarding redesign kickoff.')
  assert.equal(applyEntities("Adele Vance's team agreed.", rules), "The Partner Operations leader's team agreed.")
  assert.equal(applyEntities('Contoso Partner Operations used CI.', rules), 'A partner operations team at Microsoft used CI.')
  assert.equal(applyEntities('The E&E MarTech team used CI, and the E&E MarTech team grew.', rules), "Microsoft's marketing technology team used CI, and Microsoft's marketing technology team grew.")
})

test('Gate A blocks untraced numbers, dashes and unmapped people', () => {
  const r = lintStory(mutated((s) => {
    s.story.challenge.points[1] = 'Four teams re-checked 12 documents \u2014 every time'
    s.quotes[1].speaker.name = 'Pat Example'
  }))
  const messages = r.errors.map((e) => `${e.path}: ${e.message}`).join('\n')
  assert.match(messages, /untraced number\(s\) 12/)
  assert.match(messages, /em dash/)
  assert.match(messages, /person 'Pat Example' is not in entities/)
})

test('Gate A rejects a cost metric marked for external use', () => {
  const r = lintStory(mutated((s) => { s.metrics.find((m) => m.id === 'cost-savings').external.allowed = true }))
  assert.ok(r.errors.some((e) => /cost metric 'cost-savings' cannot be allowed externally/.test(e.message)))
})

test('Gate A caps the rendered lesson and asks for short on-screen forms', () => {
  const r = lintStory(mutated((s) => {
    s.story.lesson = `Map the whole flow with the people who run it, then fix the handoffs before you automate anything, and keep ${'measuring every week '.repeat(3)}after.`
    s.story.unlocks.items[0].screen = 'An agent checks partner documents at intake and flags any gaps before a person opens it'
  }))
  assert.ok(r.errors.some((e) => e.path === 'story.lesson' && /characters once rendered \(max 160\)/.test(e.message)))
  assert.ok(r.warnings.some((w) => w.path === 'story.unlocks.items' && /item\(s\) 1 \(16 words\)/.test(w.message)))
})

test('Gate A flags machine-written phrasing and CI taking credit for the team, but not in quotes', () => {
  const r = lintStory(mutated((s) => {
    s.story.before.points[0] = 'Every blocker became a side quest of calls and messages'
    s.story.approach.summary[0] = 'The CI team redesigned the intake so partners submit once.'
    s.quotes[0].text = 'It felt like a side quest every time.'
  }))
  assert.ok(r.warnings.some((w) => w.path.startsWith('story.before.points') && /"side quest" reads as machine-written/.test(w.message)))
  assert.ok(r.warnings.some((w) => w.path.startsWith('story.approach.summary') && /"The CI team redesigned" gives CI the team's work/.test(w.message)))
  assert.ok(!r.warnings.some((w) => w.path.startsWith('quotes')), r.warnings.map((w) => w.path).join(', '))
  assert.ok(!lintStory(mutated(() => {})).warnings.some((w) => /machine-written|team's work/.test(w.message)), 'the fixture reads clean')
})

test('the single-slide case study is internal-only unless the story opts in', () => {
  const caseSlide = (tier, deck) => viewFor(mutated((s) => { if (deck) s.formats = { ...(s.formats ?? {}), deck } }), tier).formats.deck.case_slide
  assert.deepEqual([caseSlide('internal'), caseSlide('external')], [true, false])
  assert.deepEqual([caseSlide('internal', { case_slide: true }), caseSlide('external', { case_slide: true })], [true, true])
  assert.deepEqual([caseSlide('internal', { case_slide: false }), caseSlide('external', { case_slide: false })], [false, false])
})

test('number tokens normalize hero forms', () => {
  assert.deepEqual(numberTokens('>65% faster, 4x more, $1.2M saved, 1,200 partners').map((t) => t.norm), ['65', '4', '1.2', '1200'])
  assert.equal(forbiddenChars('a \u2013 b').length, 1)
})
