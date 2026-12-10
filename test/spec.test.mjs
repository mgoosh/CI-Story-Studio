import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import YAML from 'yaml'
import { blockingErrors, heldFor, lintStory, readiness } from '../src/lib/lint.mjs'
import { baselineState, factsFingerprint, formatInputs, loadStory, TIERS, viewFor } from '../src/lib/spec.mjs'
import { applyEntities, entityRules, forbiddenChars, numberTokens } from '../src/lib/text.mjs'
import { recordBaseline, withBaseline } from '../src/vetting/baseline.mjs'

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

test('Gate A asks what each quote does, flags a question or praise shown as impact, and points old quote switches to purposes', () => {
  const r = lintStory(mutated((s) => {
    delete s.quotes[0].purpose
    s.quotes[1].text = 'Why do we wait for a region to get escalated vs. doing it proactively?'
  }))
  assert.ok(r.errors.some((e) => e.path === 'quotes.q-adele' && /^no purpose: set purpose to impact/.test(e.message)))
  assert.ok(r.warnings.some((w) => w.path === 'quotes.q-lee' && /^is a question/.test(w.message)))
  const praise = lintStory(mutated((s) => { s.quotes[1].text = 'The v-team did all the hard work.' }))
  assert.ok(praise.warnings.some((w) => w.path === 'quotes.q-lee' && /^"hard work" reads as praise/.test(w.message)))
  // Kept as context: noted, with no consent chase, and a story left with no quote to show is told so.
  const hidden = lintStory(mutated((s) => { s.quotes[0].purpose = 'problem'; s.quotes[1].purpose = 'praise' }))
  assert.ok(hidden.info.some((x) => x.path === 'quotes.q-adele' && x.message === 'a problem quote: kept as context, never shown'))
  assert.ok(!hidden.warnings.some((w) => w.path.startsWith('quotes.')))
  assert.ok(hidden.warnings.some((w) => w.path === 'quotes' && /^no impact or learning quote/.test(w.message)))
  // A locally added one-pager switch fails with the fix, not a bare schema error.
  const legacy = lintStory(mutated((s) => { s.formats.one_pager = { quote: false, back_quote: false } }))
  assert.deepEqual(legacy.errors.map((e) => e.path), ['formats.one_pager.quote', 'formats.one_pager.back_quote'])
  assert.match(legacy.errors[0].message, /set that quote's purpose to problem or praise/)
})

test('Gate A warns when the approach opens on event logistics, which is all the video would narrate', () => {
  const event = lintStory(mutated((s) => { s.story.approach.summary[0] = 'In March 2026 CI facilitated a three-day kaizen with all four teams. Megan Bowen led a gemba walk first.' }))
  assert.ok(event.warnings.some((w) => w.path === 'story.approach.summary' && /sets up the event/.test(w.message)))
  assert.ok(!lintStory(loadStory(FIXTURE)).warnings.some((w) => w.path === 'story.approach.summary'))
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
  // The owner's approval sets the internal draft marker too; a variant is not part of the base story's inputs.
  assert.equal(changed((s) => { delete s.approvals.baseline }).length, 8)
  assert.deepEqual(changed((s) => { s.variants.frontier.headline = 'Partners onboarded faster every month' }), [])
  assert.notEqual(formatInputs(spec, 'onepager', 'internal', 'frontier'), base['onepager/internal'])
})

test("Gate A is the engagement owner's: drafts until they approve the facts, and a changed fact needs them again", () => {
  const ok = loadStory(FIXTURE)
  assert.equal(baselineState(ok.spec), 'approved')
  assert.equal(viewFor(ok, 'internal').marker, null)
  const pending = mutated((s) => { delete s.approvals.baseline })
  assert.equal(viewFor(pending, 'internal').marker, 'DRAFT, pending owner approval')
  assert.ok(lintStory(pending).warnings.some((w) => w.path === 'approvals.baseline' && /Megan Bowen has not approved/.test(w.message)))
  // Framing is not a fact: a new headline, audience angle or lead order keeps the approval.
  assert.equal(baselineState(mutated((s) => { s.meta.headline = 'Partners go live {{onboarding-cycle}} faster'; s.audiences.ebc.ask = 'Who owns your intake?'; s.story.results.hero_metrics.reverse() }).spec), 'approved')
  // A changed figure is: Gate A lists it and blocks every tier until the owner approves again.
  const changed = mutated((s) => { s.metrics.find((m) => m.id === 'onboarding-cycle').value = 70 })
  const r = lintStory(changed)
  const e = r.errors.find((x) => x.path === 'approvals.baseline')
  assert.match(e.message, /facts changed since Megan Bowen approved them on 2026-11-30 \(metrics: onboarding-cycle changed\)/)
  assert.ok(TIERS.every((t) => blockingErrors(r, t).includes(e)))
  assert.equal(viewFor(changed, 'internal').marker, 'DRAFT, pending owner approval')
  // Only the engagement owner approves, and external approval waits for theirs.
  assert.ok(lintStory(mutated((s) => { s.approvals.baseline.approved_by = 'Nestor Wilke' })).errors.some((x) => /approved by Nestor Wilke, but the engagement owner is Megan Bowen/.test(x.message)))
  assert.ok(lintStory(mutated((s) => { delete s.approvals.baseline; s.approvals.status = 'approved' })).errors.some((x) => x.path === 'approvals.status'))
  assert.throws(() => recordBaseline(changed, { by: 'Nestor Wilke' }), /--by must be Megan Bowen/)
  const again = recordBaseline(changed, { by: 'megan bowen', on: '2026-12-08' })
  assert.equal(again.fingerprint, factsFingerprint(changed.spec))
  assert.equal(baselineState(loadStory(changed.file).spec), 'approved')
})

test('recording an approval edits only the approvals block and replaces an earlier approval', () => {
  const text = ['meta:', '  slug: x', '  status: draft', '  tags: [a, b]', '', 'approvals:', '  status: not-requested', '  notes: keep me', ''].join('\n')
  const once = withBaseline(text, { by: 'Megan Bowen', on: '2026-12-01', fingerprint: '0123456789abcdef' })
  assert.deepEqual(once.split('\n'), ['meta:', '  slug: x', '  status: gate-a-approved', '  tags: [a, b]', '', 'approvals:', '  baseline:', '    approved_by: "Megan Bowen"', '    approved_on: 2026-12-01', '    fingerprint: 0123456789abcdef', '  status: not-requested', '  notes: keep me', ''])
  const twice = withBaseline(once, { by: 'Megan Bowen', on: '2026-12-08', fingerprint: 'fedcba9876543210', note: 'Re-approved the new figure' })
  assert.deepEqual(YAML.parse(twice).approvals, { baseline: { approved_by: 'Megan Bowen', approved_on: '2026-12-08', fingerprint: 'fedcba9876543210', notes: 'Re-approved the new figure' }, status: 'not-requested', notes: 'keep me' })
  assert.match(withBaseline('meta:\n  slug: x\n', { by: 'A B', on: '2026-12-01', fingerprint: '0123456789abcdef' }), /\napprovals:\n {2}baseline:\n/)
})

test('a variant reframes the approved story for an audience but cannot add facts', () => {
  const loaded = loadStory(FIXTURE)
  const v = viewFor(loaded, 'external', { variant: 'frontier' })
  assert.deepEqual([v.headline, v.audience, v.results.hero.map((m) => m.id)], ['Partners onboarded 4x more each month', 'frontier', ['partners-per-month', 'onboarding-cycle']])
  assert.equal(viewFor(loaded, 'external').headline, 'Partner onboarding >65% faster in one quarter')
  assert.throws(() => viewFor(loaded, 'internal', { variant: 'cvp' }), /unknown variant 'cvp'/)
  const added = lintStory(mutated((s) => { s.variants.frontier.summary = 'Contoso Partner Operations onboarded 12 more partners a month with Continuous Improvement.' }))
  assert.ok(added.errors.some((e) => e.path.startsWith('variants.frontier.summary') && /untraced number\(s\) 12/.test(e.message)))
  assert.ok(added.errors.some((e) => e.path === 'external:variants.frontier.summary' && /12 are not approved for external use/.test(e.message)))
  assert.match(viewFor(mutated((s) => { s.variants.frontier.summary = 'Contoso Partner Operations onboarded partners faster with Continuous Improvement.' }), 'external', { variant: 'frontier' }).summary, /^A partner operations team at Microsoft onboarded/)
  // A variant is framing, so it does not touch the approved facts.
  assert.equal(baselineState(mutated((s) => { s.variants.cvp = { audience: 'cvp', lead_metrics: ['handoffs-removed'] } }).spec), 'approved')
})

test('an artifact traces to a source: a slide from a source deck, or a source reference', () => {
  const r = lintStory(mutated((s) => { delete s.media.find((m) => m.id === 'flow-chart').source }))
  assert.ok(r.errors.some((e) => e.path === 'media.flow-chart' && /does not trace to a source/.test(e.message)))
  const slide = lintStory(mutated((s) => {
    s.sources[0].path = 'sources/readout.pptx'
    s.media.push({ id: 'slide-map', kind: 'slide', path: 'sources/readout.pptx', slide: 4, tiers: ['internal'], consent: 'not-needed' })
  }))
  assert.ok(!slide.errors.some((e) => e.path === 'media.slide-map' && /trace/.test(e.message)))
})

test('a story leads with results that held: a warning internally, an external error', () => {
  const m = (extra) => ({ id: 'x', display: '1', label: 'x', kind: 'count', source: { ref: 's' }, confidence: 'verified', external: { allowed: true }, ...extra })
  assert.deepEqual(heldFor(m({ direction: 'target' })).plan, true)
  assert.match(heldFor(m({})).why, /no evidence that it held/)
  assert.deepEqual(heldFor(m({ sustained: { since: '2026-09-01', through: '2026-10-31' } })).days, 60)
  assert.deepEqual([heldFor(m({ as_of: '2026-09', sustained: { since: '2026-06' } })).ok, heldFor(m({ as_of: '2026-09', sustained: { since: '2026-06' } })).days], [true, 92])
  assert.equal(readiness(loadStory(FIXTURE).spec).status, 'ready')
  // (Held evidence is a fact, so the test drops the recorded approval instead of tripping the baseline lock.)
  const early = mutated((s) => { s.metrics.find((x) => x.id === 'handoffs-removed').sustained = { since: '2026-08', through: '2026-09' }; delete s.approvals.baseline })
  const r = lintStory(early)
  assert.equal(readiness(early.spec).status, 'too-early')
  assert.ok(r.warnings.some((w) => w.path === 'metrics.handoffs-removed' && /held 31 days/.test(w.message)))
  const ext = r.errors.find((e) => e.path === 'metrics.handoffs-removed')
  assert.equal(ext.tier, 'external')
  assert.deepEqual([blockingErrors(r, 'internal').length, blockingErrors(r, 'external').length], [0, 1])
  assert.equal(readiness(mutated((s) => { s.metrics.find((x) => x.id === 'handoffs-removed').direction = 'target' }).spec).status, 'plan')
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

test('the case slide is its own format for both tiers; the retired deck options only leave a note', () => {
  const loaded = mutated((s) => { s.formats = { ...(s.formats ?? {}), deck: { case_slide: 'internal', story_deck: true }, slide: { artifact_column: 'approach' } } })
  assert.deepEqual(TIERS.map((t) => viewFor(loaded, t).formats.slide), [{ artifact_column: 'approach' }, { artifact_column: 'approach' }])
  const r = lintStory(loaded)
  assert.deepEqual(r.errors, [])
  assert.deepEqual(r.info.filter((x) => x.path.startsWith('formats.deck')).map((x) => x.path), ['formats.deck.case_slide', 'formats.deck.story_deck'])
})

test('number tokens normalize hero forms', () => {
  assert.deepEqual(numberTokens('>65% faster, 4x more, $1.2M saved, 1,200 partners').map((t) => t.norm), ['65', '4', '1.2', '1200'])
  assert.equal(forbiddenChars('a \u2013 b').length, 1)
})
