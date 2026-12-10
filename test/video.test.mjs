import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadStory, viewFor } from '../src/lib/spec.mjs'
import { SCREEN_WORDS, planBeats, screenParts, screenWords } from '../src/video/beats.mjs'
import { cameraBeats } from '../src/video/camera-script.mjs'
import { alignSentences, presenterTexts, presenterTimeline, screenTake } from '../src/video/presenter.mjs'
import { paceStats } from '../src/video/qa.mjs'
import { BUDGET, PACES, buildScript, captionChunks, hookFor, screenTexts, sentences, spoken } from '../src/video/script.mjs'
import { storyboard } from '../src/video/storyboard.mjs'
import { plantedLine, withPresenter } from '../src/video/testclip.mjs'

const FIXTURE = fileURLToPath(new URL('../fixtures/contoso/story.yaml', import.meta.url))
const loaded = loadStory(FIXTURE)
const views = { internal: viewFor(loaded, 'internal'), external: viewFor(loaded, 'external') }
const scripts = { internal: buildScript(views.internal), external: buildScript(views.external) }
const lines = (s) => s.scenes.flatMap((sc) => sc.lines)

test('the script tells the story once in the storyline order, within the cap, and narrates every hero metric', () => {
  for (const tier of ['internal', 'external']) {
    const s = scripts[tier]
    assert.ok(s.words <= BUDGET.maxWords, `${tier}: ${s.words} words`)
    assert.ok(s.estSeconds <= BUDGET.targetSeconds, `${tier}: about ${s.estSeconds}s`)
    assert.deepEqual(s.scenes.map((x) => x.type), ['hook', 'challenge', 'approach', 'unlocks', 'results', 'quote', 'close'])
    const narration = lines(s).map((l) => l.text).join(' ')
    for (const m of views[tier].results.hero) assert.ok(narration.includes(m.display), `${tier}: narration lacks ${m.display}`)
  }
})

test('a tight budget drops optional lines first and never the required ones', () => {
  const s = buildScript(views.internal, { maxWords: 120 })
  assert.ok(s.dropped.length > 0)
  assert.ok(s.dropped.every((d) => d.priority < 100))
  const kept = lines(s).map((l) => l.text).join(' ')
  assert.match(kept, /The results: a 68% reduction/)
  assert.ok(!s.scenes.some((x) => x.type === 'unlocks'), 'a scene whose narration is all dropped is removed')
})

test('the spoken form applies pronunciations while captions keep the written form', () => {
  const say = spoken('Contoso ran a gemba walk and a kaizen: >65% faster, 4x more, $1.2M saved, ~119 days, 1.1 GW, 20+ weeks, 25K+ makers.', { Contoso: 'con toe so' })
  assert.equal(say, 'con-toe-so ran a ghemba walk and a kai-zen: more than 65 percent faster, four times more, 1.2 million dollars saved, about 119 days, 1.1 gigawatts, more than 20 weeks, more than 25 thousand makers.')
  const results = lines(scripts.internal).find((l) => l.text.startsWith('The results:'))
  assert.match(results.say, /68 percent reduction/)
  assert.match(results.say, /four times more partners/)
  assert.ok(results.chunks.some((c) => c.includes('68%')) && !results.chunks.some((c) => /percent|four times/.test(c)))
  const approach = lines(scripts.internal).find((l) => l.text.includes('gemba walk'))
  assert.match(approach.say, /gem-bah walk/, 'the story pronunciation wins over the default')
})

test('the external script carries only external numbers and no names', () => {
  const s = scripts.external
  const all = [...lines(s).flatMap((l) => [l.text, l.say, ...l.chunks]), ...screenTexts(s).map((x) => x.text)].join('\n')
  assert.ok(all.includes('>65%'))
  for (const banned of ['68%', '25 days', '2x', '$1.2M', 'Adele', 'Megan Bowen', 'Lee Gu', 'Contoso', 'Lighthouse']) assert.ok(!all.includes(banned), `external text contains ${banned}`)
  assert.equal(s.marker, 'DRAFT, pending approval for external use')
  assert.ok(screenTexts(s).some((x) => x.where === 'screen.marker'))
})

test('caption chunks join back to the line text and stay short', () => {
  for (const s of Object.values(scripts)) {
    for (const l of lines(s)) {
      assert.equal(l.chunks.join(' '), l.text, l.id)
      assert.ok(l.chunks.every((c) => c.length <= 66), `${l.id}: ${l.chunks.find((c) => c.length > 66)}`)
    }
  }
  const long = 'Makers ran into approvals designed for enterprise software products, with up to nine separate reviews and policies that changed from one org to the next.'
  assert.equal(captionChunks(long).join(' '), long)
})

test('authored narration is used verbatim, with the hook and close added and metric cues resolved', () => {
  const view = viewFor(loaded, 'internal')
  view.formats.video.script = [
    { scene: 'challenge', lines: ['Partners waited weeks because four teams checked the same documents.'] },
    { scene: 'results', lines: ['Onboarding got 68% faster, with 3 handoffs gone and 4x more partners each month.'] },
  ]
  const s = buildScript(view, { maxWords: 10 })
  assert.deepEqual(s.scenes.map((x) => x.type), ['hook', 'challenge', 'results', 'close'])
  assert.equal(s.dropped.length, 0, 'authored lines are never dropped')
  const results = s.scenes.find((x) => x.type === 'results').lines[0]
  assert.equal(results.text, 'Onboarding got 68% faster, with 3 handoffs gone and 4x more partners each month.')
  assert.deepEqual(Object.keys(results.cues), ['metric-0', 'metric-1', 'metric-2'])
  assert.ok(s.notes.some((n) => /over budget/.test(n)))
})

test('a real clip that carries the opening quote replaces the narrated quote scene', () => {
  const view = viewFor(loaded, 'external')
  view.media.byId['clip-1'] = { id: 'clip-1', kind: 'video-clip', path: 'C:\\clips\\interview.mp4', caption: null, clip: { in: '00:01:02', out: '00:01:14.5', quote: 'q-adele' } }
  view.formats.video.clips = ['clip-1']
  const s = buildScript(view)
  assert.ok(!s.scenes.some((x) => x.type === 'quote'))
  const clip = s.scenes.find((x) => x.type === 'clip')
  assert.equal(clip.lines.length, 0)
  assert.deepEqual([clip.data.in, clip.data.out], [62, 74.5])
  assert.equal(clip.data.attribution, 'Partner Operations leader, Microsoft')
  assert.equal(clip.data.name, null)
})

test('the hook leads with the biggest challenge gap internally, a question externally, and an authored hook in both tiers', () => {
  const int = hookFor(views.internal)
  assert.equal(int.kind, 'stat')
  assert.equal(int.stat.display, '25 days')
  assert.equal(int.say, 'Partners waited 25 days on average to go live.')
  assert.ok(screenWords(int.stat.label) <= 8, int.stat.label)
  const ext = hookFor(views.external)
  assert.equal(ext.source, 'question')
  assert.equal(ext.say, 'Partners waited several weeks on average to go live.')
  assert.equal(ext.question, 'Why?')
  // The challenge goes on with the reason instead of repeating the sentence the hook took.
  assert.equal(scripts.external.scenes.find((x) => x.type === 'challenge').lines[0].text, 'Onboarding passed through four teams, each checking the same documents.')
  for (const tier of ['internal', 'external']) {
    const view = viewFor(loaded, tier)
    view.formats.video.hook = 'Partners waited weeks to go live. What changed?'
    const h = hookFor(view)
    assert.deepEqual([h.say, h.question], ['Partners waited weeks to go live.', 'What changed?'])
    assert.deepEqual(buildScript(view).scenes[0].lines.map((l) => l.text), ['Partners waited weeks to go live.', 'What changed?'])
  }
})

test('every block of text on screen stays within the word limit, using the short screen forms', () => {
  for (const s of Object.values(scripts)) {
    for (const sc of s.scenes) {
      for (const b of sc.beats) {
        // A calm pace shows a quote a sentence at a time (the pace's quote limit); everything else keeps the screen limit.
        for (const t of [b.text, b.lead, ...(b.parts ?? []), ...(b.rows ?? []).flatMap((r) => [r.before, r.now])].filter(Boolean)) assert.ok(screenWords(t) <= (b.type === 'quote' ? s.pace.quoteWords : SCREEN_WORDS), `${s.tier} ${sc.id} ${b.type}: ${t}`)
        for (const l of [b.label, ...(b.tiles ?? []).map((x) => x.label)].filter((x) => x && ['stat', 'metric', 'board'].includes(b.type))) assert.ok(screenWords(l) <= 8, l)
      }
    }
  }
  // Without a Before | Now board, each unlock shows its short screen form.
  const tiles = buildScript({ ...views.internal, before: null }).scenes.find((x) => x.type === 'unlocks')
  assert.equal(tiles.beats[0].text, 'An agent flags document gaps before anyone opens the case')
  const long = 'We stopped asking partners for the same document four times. The kaizen gave us one owner and one intake, and partners noticed within weeks, which mattered more than any number we tracked.'
  const parts = screenParts(long)
  assert.equal(parts.join(' '), long)
  assert.ok(parts.length >= 3 && parts.every((p) => screenWords(p) <= SCREEN_WORDS), parts.join(' | '))
})

test('a scene whose opening line matches no statement opens on its own words, not an unrelated point', () => {
  const opening = 'Microsoft set an ambition for every employee to build and use AI agents for their own work.'
  const lines = [
    { text: opening, chunks: ['Microsoft set an ambition for every employee', 'to build and use AI agents for their own work.'] },
    { text: 'Most agents were never published, and 94% saw no use.', chunks: ['Most agents were never published,', 'and 94% saw no use.'] },
  ]
  const unrelated = { type: 'statement', text: 'Up to nine reviews built for software products applied to every agent' }
  const { beats } = planBeats(lines, { pool: [unrelated], anchored: [{ needle: '94%', beat: { type: 'stat', display: '94%' } }] }, { dur: (c) => 0.4 * c.split(' ').length })
  assert.equal(beats[0].type, 'statement')
  assert.ok(opening.startsWith(beats[0].text) && screenWords(beats[0].text) <= SCREEN_WORDS, beats[0].text)
  assert.equal(beats.find((b) => b.type === 'stat')?.li, 1)
})

test('a long sentence with nothing else to show gets a card of the part being said instead of a long hold', () => {
  const text = 'Each blocker was driven to its root cause, either a product gap or a legacy policy written for software products and read differently by each org.'
  const chunks = ['Each blocker was driven to its root cause,', 'either a product gap or a legacy policy written', 'for software products and read differently by each org.']
  const { beats } = planBeats([{ text, chunks }], { methods: [{ beat: { type: 'method', index: 0 }, keys: ['root cause'] }] }, { dur: (c) => 0.45 * c.split(' ').length })
  assert.deepEqual(beats.map((b) => b.type), ['method', 'statement'])
  assert.equal(beats[1].text, 'Either a product gap or a legacy policy written for software products')
  assert.equal(beats[1].ci, 1)
  // A lead-in clause ("With security, legal and product teams,") is not a card, even when the hold is long.
  const lead = planBeats([
    { text: 'Each blocker was traced to its root cause by the team.', chunks: ['Each blocker was traced to its root cause', 'by the team.'] },
    { text: 'With security, legal and product teams, the CI team aligned on near-term fixes across every barrier we found.', chunks: ['With security, legal and product teams,', 'the CI team aligned on near-term fixes', 'across every barrier we found.'] },
  ], { methods: [{ beat: { type: 'method', index: 0 }, keys: ['root cause'] }, { beat: { type: 'method', index: 1 }, keys: ['aligned'] }] }, { dur: (c) => 0.45 * c.split(' ').length })
  assert.deepEqual(lead.beats.map((b) => b.text ?? b.type), ['method', 'method'])
  // Nor is the rest of a list split at its comma ("security, | legal and product leaders...").
  const list = planBeats([{ text: 'Following real makers through every blocker turned anecdotes into evidence that security, legal and product leaders could act on together.', chunks: ['Following real makers through every blocker', 'turned anecdotes into evidence that security,', 'legal and product leaders could act on together.'] }],
    { methods: [{ beat: { type: 'method', index: 0 }, keys: ['blocker'] }] }, { dur: (c) => 0.45 * c.split(' ').length })
  assert.deepEqual(list.beats.map((b) => b.text ?? b.type), ['method'])
})

test('a results statement that restates a hero metric is not shown after the results board', () => {
  const restated = 'Partner onboarding cycle time cut by 68% since the kaizen'
  const v = { ...views.internal, results: { ...views.internal.results, screenAccomplished: [restated, ...(views.internal.results.screenAccomplished ?? [])] } }
  const results = buildScript(v).scenes.find((x) => x.type === 'results')
  assert.ok(results.beats.some((b) => b.type === 'board' && b.tiles.some((t) => t.display === '68%')))
  assert.ok(!results.beats.some((b) => b.text === restated), results.beats.map((b) => b.text ?? b.type).join(' | '))
})

test('a challenge point shows when the narration says it, without a stat card for a figure the narration never says', () => {
  const extra = { id: 'handoffs', display: '7 handoffs', label: 'per application', kind: 'count' }
  const point = 'Partners waited through 7 handoffs across four teams'
  const ch = views.internal.challenge
  const v = { ...views.internal, formats: { ...views.internal.formats, video: { ...views.internal.formats.video, pace: 'punchy', hook: 'Partners waited weeks to go live.' } },
    challenge: { ...ch, summary: ['Every partner waited through handoffs across four teams before going live.'], metrics: [extra, ...ch.metrics], points: [point, ...ch.points], screenPoints: [point, ...(ch.screenPoints ?? ch.points)] } }
  const challenge = buildScript(v).scenes.find((x) => x.type === 'challenge')
  const shown = challenge.beats.map((b) => b.text ?? b.display).join(' | ')
  assert.ok(challenge.beats.some((b) => b.type === 'statement' && b.text === point), shown)
  assert.ok(!challenge.beats.some((b) => b.display === '7 handoffs'), shown)
  // A point the narration does not say is never shown, even on a long hold.
  assert.ok(!challenge.beats.some((b) => b.text === 'Growth plans assumed 2x more partners next year'), shown)
})

test('the storyline says each fact once: no repeat of the hook, the results answer it, and a year in a label drops nothing', () => {
  const hero = views.internal.results.hero.map((m) => (m.id === 'partners-per-month' ? { ...m, label: 'more partners onboarded per month in 2026' } : m))
  const v = { ...views.internal,
    formats: { ...views.internal.formats, video: { ...views.internal.formats.video, hook: '25 days: that is how long a partner used to wait to go live.' } },
    challenge: { ...views.internal.challenge, summary: ['Onboarding passed through four teams, each checking the same documents.', 'Getting a partner live took 25 days on average.'] },
    results: { ...views.internal.results, hero, summary: ['By September 2026 partners went live in 8 days instead of 25 days.'] } }
  const s = buildScript(v)
  const said = (type) => s.scenes.find((x) => x.type === type).lines.map((l) => l.text)
  assert.ok(!said('challenge').some((t) => t.includes('25 days')), said('challenge').join(' | '))
  assert.deepEqual(said('results'), ['By September 2026 partners went live in 8 days instead of 25 days.', 'The results also include 3 handoffs removed from the onboarding flow and 4x more partners onboarded per month in 2026.'])
  assert.ok(!s.notes.some((n) => n.startsWith('hook:')), s.notes.join('\n'))
  // The answer shows as a comparison, then the results board lights each figure as it is said.
  const results = s.scenes.find((x) => x.type === 'results')
  assert.deepEqual(results.beats.map((b) => b.type), ['compare', 'board'])
  assert.deepEqual([results.beats[0].before.display, results.beats[0].after.display, results.beats[0].badge.display], ['25 days', '8 days', '68%'])
  assert.equal(results.beats[1].partCues.length, 3)
  // Without that sentence the cut still runs, and the build notes say the hook has no answer.
  assert.ok(scripts.internal.notes.some((n) => n.startsWith('hook: it opens on 25 days')))
})

test('the what-changed board shows only rows the narration reaches, and the method path one step per method', () => {
  const s = scripts.internal
  const board = s.scenes.find((x) => x.type === 'unlocks').beats[0]
  assert.equal(board.type, 'changes')
  assert.ok(board.rows.length >= 2 && board.rows.length === board.partCues.length)
  assert.ok(board.rows.some((r) => /four times/.test(r.before) && /One intake/.test(r.now)), JSON.stringify(board.rows))
  const path = s.scenes.find((x) => x.type === 'approach').beats[0]
  assert.deepEqual([path.type, path.steps.map((x) => x.key), path.partCues.length], ['path', ['gemba', 'vsm', 'kaizen', 'ai-prototyping'], 4])
  // Story-written rows replace the derived ones.
  const own = buildScript({ ...views.internal, changes: [{ before: 'Four document requests', now: 'One intake' }, { before: 'Errors found late', now: 'An agent checks on day one' }] })
  assert.deepEqual(own.scenes.find((x) => x.type === 'unlocks').beats[0].rows.map((r) => r.now), ['One intake', 'An agent checks on day one'])
})

test('the storyboard shows the quote decision and flags a hook with no answer and an approach that sets up the event', () => {
  const int = storyboard(views.internal, { specQuotes: loaded.spec.quotes })
  assert.match(int.markdown, /## Quote\n\n- Shown in the video: "We stopped asking partners/)
  assert.ok(int.flags.some((f) => f.startsWith('No payoff: it opens on 25 days')), int.flags.join('\n'))
  assert.deepEqual(storyboard(views.external).flags, [])
  const event = { ...views.external, approach: { ...views.external.approach, summary: ['In March 2026 CI facilitated a three-day kaizen with all four teams.'] } }
  assert.ok(storyboard(event).flags.some((f) => f.startsWith('Event-heavy:')))
})

test('a results board still follows a comparison on a short last line, a bare figure needs its label, and an approach artifact shows', () => {
  const two = views.internal.results.hero.filter((m) => m.id !== 'handoffs-removed')
  const v1 = { ...views.internal, results: { ...views.internal.results, hero: two, summary: ['Partners now go live in 8 days instead of 25 days.'] } }
  assert.deepEqual(buildScript(v1).scenes.find((x) => x.type === 'results').beats.map((b) => b.type), ['compare', 'board'])
  // "3" in "3-day" is not the 3 handoffs, so they are still narrated.
  const v2 = { ...views.internal, results: { ...views.internal.results, summary: ['Three months after the 3-day kaizen, partners onboard 4x more each month.'] } }
  assert.match(buildScript(v2).scenes.find((x) => x.type === 'results').lines.map((l) => l.text).join(' '), /3 handoffs removed/)
  // An artifact the story places in the one-line approach gets the room the method path would take.
  const v3 = { ...views.internal, formats: { ...views.internal.formats, video: { ...views.internal.formats.video, artifacts: [{ media: views.internal.media.byId['flow-chart'], scene: 'approach' }] } } }
  const approach = buildScript(v3).scenes.find((x) => x.type === 'approach')
  assert.deepEqual(approach.beats.map((b) => b.type), ['method', 'method', 'artifact'])
})

test('a method the narration never names gets no screen of its own', () => {
  const lines = [{ text: 'The team mapped every step and wait with the people doing the work.', chunks: ['The team mapped every step and wait', 'with the people doing the work.'] }]
  const items = { methods: [{ beat: { type: 'method', index: 0 }, keys: ['mapped'] }, { beat: { type: 'method', index: 1 }, keys: ['bowler'] }], pool: [{ type: 'statement', text: 'Up to nine reviews for every agent' }] }
  const { beats } = planBeats(lines, items, { dur: (c) => 0.4 * c.split(' ').length })
  assert.deepEqual(beats.map((b) => [b.type, b.index ?? b.text]), [['method', 0]])
})

test('a measured pace keeps each card up long enough to land and every figure, and lets an artifact follow the opening card', () => {
  const lines = [
    { text: 'Makers waited weeks for approvals built for software products.', chunks: ['Makers waited weeks for approvals', 'built for software products.'] },
    { text: 'Every agent went through up to nine reviews, and 94% saw no use.', chunks: ['Every agent went through up to nine reviews,', 'and 94% saw no use.'] },
    { text: 'Nobody could say which review mattered.', chunks: ['Nobody could say which review mattered.'] },
  ]
  const items = {
    pool: ['Makers waited weeks for approvals', 'Up to nine reviews for every agent', 'Nobody could say which review mattered'].map((text) => ({ type: 'statement', text })),
    anchored: [{ needle: '94%', beat: { type: 'stat', display: '94%' } }],
    artifacts: [{ type: 'artifact', media: { mediaId: 'journey-map' } }],
  }
  const dur = (c) => 0.4 * c.split(' ').length
  const punchy = planBeats(lines, items, { dur })
  const { hold, gap } = PACES.measured
  const calm = planBeats(lines, items, { dur, gap, hold })
  assert.deepEqual(punchy.beats.map((b) => b.type), ['statement', 'artifact', 'statement', 'stat', 'statement'])
  assert.deepEqual(calm.beats.map((b) => b.type), ['statement', 'artifact', 'stat'])
  assert.equal(calm.beats[0].text, 'Makers waited weeks for approvals')
  assert.ok(calm.beats[1].at - calm.beats[0].at >= hold.min, 'the opening card holds before the artifact replaces it')
  // The default story pace is measured: more air between lines and fewer cards than the explainer pace.
  const count = (s) => s.scenes.reduce((n, x) => n + x.beats.length, 0)
  const fast = buildScript({ ...views.internal, formats: { ...views.internal.formats, video: { ...views.internal.formats.video, pace: 'punchy' } } })
  assert.deepEqual([scripts.internal.pace.name, fast.pace.name], ['measured', 'punchy'])
  assert.ok(scripts.internal.pace.gap > fast.pace.gap && scripts.internal.pace.sceneGap > fast.pace.sceneGap)
  assert.ok(count(scripts.internal) < count(fast), `${count(scripts.internal)} cards measured, ${count(fast)} punchy`)
})

test('pace counts picture changes a minute and the longest hold on 43x24 grayscale frames', () => {
  const frame = (v) => new Uint8Array(43 * 24).fill(v)
  // One frame a second: a big change every 4 s with a flicker (mean difference 5) between, then a 12 s hold to the end.
  const frames = Array.from({ length: 60 }, (_, i) => frame(i < 48 ? 40 * (Math.floor(i / 4) % 2) + (i % 4 === 2 ? 5 : 0) : 200))
  frames[50] = frame(208)
  const p = paceStats(frames)
  assert.equal(p.changes, 12, 'flickers and a difference of exactly 8 are not changes')
  assert.equal(p.perMinute, 12)
  assert.deepEqual([p.longestHold, p.longestHoldAt], [12, 48])
  // A dissolve that straddles two samples is one picture change, not two.
  assert.equal(paceStats([frame(0), frame(0), frame(60), frame(120), frame(120)]).changes, 1)
})

test('spoken sentences align to the camera-script beats in order; a stray sentence joins the beat before it', () => {
  const beats = cameraBeats(views.external)
  const say = (id, k) => beats.find((b) => b.id === id).lines[k].say
  const spoken = [
    { text: say('hook', 0), start: 0.5, end: 3 },
    { text: 'Onboarding passed through four teams, each one checking the same documents.', start: 4, end: 8 },
    { text: 'Honestly, it was frustrating for everyone involved.', start: 8.5, end: 10.5 },
    { text: say('ci', 0).replace('gemba', 'JEMBA'), start: 12, end: 20 },
    { text: say('results', 0), start: 22, end: 30 },
    { text: say('lesson', 0), start: 32, end: 37 },
  ]
  const a = alignSentences(spoken, beats)
  assert.deepEqual(a.map((s) => s.beat), ['hook', 'problem', 'problem', 'ci', 'results', 'lesson'])
  assert.equal(a[1].ref.text, 'Onboarding passed through four teams, each checking the same documents.')
  assert.equal(a[2].ref, null)
  assert.equal(a[3].ref.index, 0)
})

test('the camera script does not have the presenter restate the hook in the problem beat', () => {
  const first = sentences(views.external.challenge.summary[0])[0]
  const v = { ...views.external, formats: { ...views.external.formats, video: { ...views.external.formats?.video, hook: first } } }
  const beats = cameraBeats(v)
  const bare = (s) => s.replace(/[.!?]$/, '')
  assert.ok(beats.find((b) => b.id === 'hook').lines.some((l) => bare(l.text) === bare(first)))
  assert.ok(!beats.find((b) => b.id === 'problem').lines.some((l) => bare(l.text) === bare(first)))
})

test('a planted internal-only line in a presenter take is cut externally and never reaches the texts', () => {
  const planted = plantedLine(views)
  assert.equal(planted, 'Adele Vance said the internal figure was 25 days.')
  const beats = cameraBeats(views.external)
  const said = beats.flatMap((b) => b.lines.map((l) => l.say))
  said.splice(3, 0, planted)
  let t = 0.5
  const spoken = said.map((text) => {
    const s = { text, start: t, end: t + 0.3 * text.split(' ').length }
    t = s.end + 0.6
    return s
  })
  const take = { samples: new Float32Array(Math.ceil((t + 1) * 16000)), rate: 16000 }
  for (const tier of ['internal', 'external']) {
    const view = withPresenter(viewFor(loaded, tier), { path: 'take.mp4', audioOnly: false }, { name: 'Megan Bowen', role: 'CI practitioner' })
    const screened = screenTake(spoken, beats, view)
    const texts = presenterTexts(presenterTimeline(view, take, screened, { external: views.external }).timeline).map((x) => x.text).join('\n')
    if (tier === 'external') {
      assert.deepEqual(screened.dropped.map((s) => s.text), [planted])
      for (const leak of ['25 days', 'Adele']) assert.ok(!texts.includes(leak), `external texts carry ${leak}`)
    } else {
      assert.equal(screened.dropped.length, 0)
      assert.ok(texts.includes(planted))
    }
  }
})
