// Camera script: a 60 to 90 second take (about 150 to 225 words) for a person who tells the story on camera, in five
// beats: hook, the problem, what CI did, results, and the CI lesson with an ask. The lines use the external view's
// wording, so one take serves both tiers. cameraBeats() returns the beats as data; the presenter cut aligns a recorded
// take to them.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { squash, wordCount } from '../lib/text.mjs'
import { similarity } from './beats.mjs'
import { hookFor, plainSpoken, sceneLines, sentences } from './script.mjs'

export const CAMERA = { minWords: 150, maxWords: 225, wordsPerMinute: 150 }
const REQUIRED = 100
const endStop = (s) => (/[.!?:]["\u201D)]?$/.test(s) ? s : `${s.replace(/[,;]$/, '')}.`)

/** The ask that ends the take: the EBC ask, else another audience's. */
const askOf = (view) => view.audiences?.ebc?.ask ?? view.audiences?.cvp?.ask ?? view.audiences?.frontier?.ask ?? null

/**
 * The five beats as data: [{ id, scene, title, lines: [{ text, say }] }]. `text` is the written form (captions use it
 * where the take matches), `say` the teleprompter form ("more than 65 percent"). Optional sentences are dropped, lowest
 * priority first, until the take fits CAMERA.maxWords.
 */
export function cameraBeats(view) {
  const hook = hookFor(view)
  const line = (text, priority) => ({ text: endStop(squash(text)), say: plainSpoken(endStop(squash(text))), priority })
  const firstUnlock = view.unlocks?.items?.[0] ? sentences(view.unlocks.items[0].text)[0] : null
  const lesson = view.lesson ?? view.headline
  const ask = askOf(view)
  const hookLines = sceneLines('hook', view, hook).map((l) => line(l.text, REQUIRED))
  // A problem line that restates the hook would have the presenter say the same thing twice in ten seconds.
  const problem = sceneLines('challenge', view, hook).map((l) => line(l.text, l.priority)).filter((l) => !hookLines.some((h) => similarity(h.text, l.text) >= 0.6))
  const beats = [
    { id: 'hook', scene: 'hook', title: 'Hook', lines: hookLines },
    { id: 'problem', scene: 'challenge', title: 'The problem', lines: problem },
    { id: 'ci', scene: 'approach', title: 'What CI did', lines: [...sceneLines('approach', view, hook).map((l) => line(l.text, l.priority)), ...(firstUnlock ? [line(firstUnlock, 55)] : [])] },
    { id: 'results', scene: 'results', title: 'Results', lines: sceneLines('results', view, hook).map((l) => line(l.text, l.priority)) },
    { id: 'lesson', scene: 'close', title: 'The CI lesson and the ask', lines: [line(lesson, REQUIRED), ...(ask ? [line(ask, REQUIRED)] : [])] },
  ]
  const words = () => beats.reduce((n, b) => n + b.lines.reduce((m, l) => m + wordCount(l.say), 0), 0)
  while (words() > CAMERA.maxWords) {
    let pick = null
    beats.forEach((b, bi) => b.lines.forEach((l, li) => {
      if (l.priority >= REQUIRED) return
      if (!pick || l.priority < pick.l.priority || (l.priority === pick.l.priority && bi * 100 + li > pick.bi * 100 + pick.li)) pick = { b, l, bi, li }
    }))
    if (!pick) break
    pick.b.lines = pick.b.lines.filter((l) => l !== pick.l)
  }
  return beats.map((b) => ({ id: b.id, scene: b.scene, title: b.title, lines: b.lines.map(({ text, say }) => ({ text, say })) }))
}

/** Total teleprompter words and the estimated running time (seconds) of a set of beats. */
export function cameraLength(beats) {
  const words = beats.reduce((n, b) => n + b.lines.reduce((m, l) => m + wordCount(l.say), 0), 0)
  return { words, seconds: Math.round((words / CAMERA.wordsPerMinute) * 60) }
}

/**
 * What the presenter must not say on camera: people's names and other names that stay internal (from the external
 * view's leak list, with the wording to use instead), and internal-only figures (metrics missing from the external
 * view, and exact figures the external view rounds).
 */
export function doNotSay(views) {
  const ext = views.external
  const people = []
  const names = []
  for (const e of ext.leakEntities ?? []) {
    const all = [e.match, ...(e.aliases ?? [])]
    if (e.kind === 'person') people.push(...all)
    else names.push({ names: all, instead: e.external })
  }
  const outside = Object.fromEntries((ext.metrics ?? []).map((m) => [m.id, m]))
  const figures = []
  for (const m of views.internal.metrics ?? []) {
    const x = outside[m.id]
    if (!x) figures.push(`${m.display} (${m.label})`)
    else if (x.display !== m.display) figures.push(`${m.display}: say "${plainSpoken(x.display)}" instead`)
  }
  return { people: [...new Set(people)], names, figures }
}

/** Write the camera script as Markdown; returns its path. */
export async function writeCameraScript({ loaded, views, outFile }) {
  const beats = cameraBeats(views.external)
  const { words, seconds } = cameraLength(beats)
  const dont = doNotSay(views)
  const title = views.external.title
  const out = [
    `# Camera script: ${title}`,
    '',
    `About ${words} words, ${seconds} seconds at a calm pace (aim for 60 to 90). The lines use the wording cleared for external audiences, so one take serves both the internal and the external video. Read them as written; small wording changes are fine, but keep every number exactly as it is.`,
    '',
  ]
  beats.forEach((b, i) => {
    out.push(`## ${i + 1}. ${b.title}`, '')
    for (const l of b.lines) out.push(`> ${l.say}`, '>')
    out.pop()
    out.push('')
  })
  out.push(
    '## Recording tips',
    '',
    '- Landscape (16:9), camera at eye level, about an arm and a half away.',
    '- Plain, uncluttered background; light on your face, not behind you.',
    '- Quiet room; silence notifications and close the door.',
    '- Pause for one full second between beats. The video cuts and changes graphics there.',
    '- Record two complete takes. Send the better one as one file; do not trim it.',
    '',
    '## Do not say',
    '',
  )
  if (dont.people.length) out.push(`- People's names: ${dont.people.join(', ')}. Say their role instead.`)
  for (const n of dont.names) out.push(`- ${n.names.join(' or ')}: say "${n.instead}".`)
  if (dont.figures.length) out.push(`- Internal-only figures: ${dont.figures.join('; ')}.`)
  out.push('- Any other number that is not in the script. Sentences with an unapproved number or name are cut from the video.')
  out.push('', `Generated from ${loaded.file}.`, '')
  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, out.join('\n'))
  return outFile
}
