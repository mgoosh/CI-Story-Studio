import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadStory, viewFor } from '../src/lib/spec.mjs'
import { SCREEN_WORDS, planBeats, screenParts, screenWords } from '../src/video/beats.mjs'
import { cameraBeats } from '../src/video/camera-script.mjs'
import { alignSentences, presenterTexts, presenterTimeline, screenTake } from '../src/video/presenter.mjs'
import { paceStats } from '../src/video/qa.mjs'
import { BUDGET, PACES, buildScript, captionChunks, hookFor, screenTexts, sentences, spoken } from '../src/video/script.mjs'
import { plantedLine, withPresenter } from '../src/video/testclip.mjs'

const FIXTURE = fileURLToPath(new URL('../fixtures/contoso/story.yaml', import.meta.url))
const loaded = loadStory(FIXTURE)
const views = { internal: viewFor(loaded, 'internal'), external: viewFor(loaded, 'external') }
const scripts = { internal: buildScript(views.internal), external: buildScript(views.external) }
const lines = (s) => s.scenes.flatMap((sc) => sc.lines)

test('the script fits the word budget, keeps CI scene order and narrates every hero metric', () => {
  for (const tier of ['internal', 'external']) {
    const s = scripts[tier]
    assert.ok(s.words <= BUDGET.maxWords, `${tier}: ${s.words} words`)
    assert.ok(s.estSeconds <= BUDGET.targetSeconds, `${tier}: about ${s.estSeconds}s`)
    const order = s.scenes.map((x) => x.type)
    assert.equal(order[0], 'hook')
    assert.equal(order.at(-1), 'close')
    assert.ok(order.indexOf('challenge') < order.indexOf('approach') && order.indexOf('approach') < order.indexOf('results') && order.indexOf('results') < order.indexOf('power'))
    const narration = lines(s).map((l) => l.text).join(' ')
    for (const m of views[tier].results.hero) assert.ok(narration.includes(m.display), `${tier}: narration lacks ${m.display}`)
  }
})

test('a tight budget drops optional lines first and never the required ones', () => {
  const s = buildScript(views.internal, { maxWords: 150 })
  assert.ok(s.dropped.length > 0)
  assert.ok(s.dropped.every((d) => d.priority < 100))
  const kept = lines(s).map((l) => l.text).join(' ')
  assert.match(kept, /The results: a 68% reduction/)
  assert.ok(!s.scenes.some((x) => x.type === 'before'), 'a scene whose narration is all dropped is removed')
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
        for (const t of [b.text, b.lead, ...(b.parts ?? [])].filter(Boolean)) assert.ok(screenWords(t) <= (b.type === 'quote' ? s.pace.quoteWords : SCREEN_WORDS), `${s.tier} ${sc.id} ${b.type}: ${t}`)
        if (['stat', 'metric'].includes(b.type)) assert.ok(screenWords(b.label) <= 8, b.label)
      }
    }
  }
  assert.equal(scripts.internal.scenes.find((x) => x.type === 'unlocks').beats[0].text, 'An agent flags document gaps before anyone opens the case')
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

test('a results statement that restates a hero metric is not shown after its metric card', () => {
  const restated = 'Partner onboarding cycle time cut by 68% since the kaizen'
  const v = { ...views.internal, results: { ...views.internal.results, screenAccomplished: [restated, ...(views.internal.results.screenAccomplished ?? [])] } }
  const results = buildScript(v).scenes.find((x) => x.type === 'results')
  assert.ok(results.beats.some((b) => b.type === 'metric' && b.display === '68%'))
  assert.ok(!results.beats.some((b) => b.text === restated), results.beats.map((b) => b.text ?? b.display).join(' | '))
})

test('a challenge point keeps its card when the narration never says its figure', () => {
  const extra = { id: 'handoffs', display: '7 handoffs', label: 'per application', kind: 'count' }
  const point = 'Partners waited through 7 handoffs across four teams'
  const ch = views.internal.challenge
  // The explainer pace shows every point; a measured pace may leave a point's card out for time (tested below).
  const v = { ...views.internal, formats: { ...views.internal.formats, video: { ...views.internal.formats.video, pace: 'punchy' } }, challenge: { ...ch, metrics: [extra, ...ch.metrics], points: [point, ...ch.points], screenPoints: [point, ...(ch.screenPoints ?? ch.points)] } }
  const challenge = buildScript(v).scenes.find((x) => x.type === 'challenge')
  const shown = challenge.beats.map((b) => b.text ?? b.display).join(' | ')
  assert.ok(challenge.beats.some((b) => b.type === 'statement' && b.text === point), shown)
  assert.ok(!challenge.beats.some((b) => b.display === '7 handoffs'), shown)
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
