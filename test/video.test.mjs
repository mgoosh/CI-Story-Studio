import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadStory, viewFor } from '../src/lib/spec.mjs'
import { BUDGET, buildScript, captionChunks, screenTexts, spoken } from '../src/video/script.mjs'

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
    assert.equal(order[0], 'title')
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
  const say = spoken('Contoso ran a gemba walk and a kaizen: >65% faster, 4x more, $1.2M saved, ~119 days, 1.1 GW, 20+ weeks.', { Contoso: 'con toe so' })
  assert.equal(say, 'con-toe-so ran a ghemba walk and a kai-zen: more than 65 percent faster, four times more, 1.2 million dollars saved, about 119 days, 1.1 gigawatts, more than 20 weeks.')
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

test('authored narration is used verbatim, with title and close added and metric cues resolved', () => {
  const view = viewFor(loaded, 'internal')
  view.formats.video.script = [
    { scene: 'challenge', lines: ['Partners waited weeks because four teams checked the same documents.'] },
    { scene: 'results', lines: ['Onboarding got 68% faster, with 3 handoffs gone and 4x more partners each month.'] },
  ]
  const s = buildScript(view, { maxWords: 10 })
  assert.deepEqual(s.scenes.map((x) => x.type), ['title', 'challenge', 'results', 'close'])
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
