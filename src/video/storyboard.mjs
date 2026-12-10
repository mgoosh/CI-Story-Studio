// Storyboard: the narrated cut as text, in seconds and without a render. Each scene's narration and what every screen
// shows, the estimated length, the quote decision and why, and editorial flags (December 2026 feedback on Power
// Harvesting: told twice, event-heavy, a hook with no answer, a screen the narration is not saying). The agent reads it
// and fixes story.yaml before it renders, so the first draft it shows is already a good one.
import { logisticsMarkers } from '../lib/lint.mjs'
import { coverage, similarity } from './beats.mjs'
import { BUDGET, PACE, buildScript, estimateScript, repeats, timingOf } from './script.mjs'

const mmss = (s) => {
  const r = Math.round(s)
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`
}
const SCENE = { hook: 'Hook', challenge: 'The challenge', approach: 'What the team did', unlocks: 'What changed', results: 'Results', quote: 'In their words', close: 'The CI lesson', before: 'Before', power: 'The power of CI', clip: 'Clip' }

/** What a screen shows, in a line (no em dashes or arrows). */
function screen(b, data = {}) {
  switch (b.type) {
    case 'hook': return b.kind === 'stat' && b.stat ? `Hook figure: ${b.stat.display}, ${b.stat.label}${b.question ? `; then "${b.question}"` : ''}` : `Hook: "${b.text ?? ''}"${b.question ? `; then "${b.question}"` : ''}`
    case 'statement': return `Card: "${b.text}"`
    case 'stat': return `Figure: ${b.display}, ${b.label}`
    case 'metric': return `Result: ${b.display}, ${b.label}`
    case 'artifact': return `From the work: ${b.media?.caption ?? b.media?.mediaId} (${b.media?.mediaId})`
    case 'path': return `Method path, each step lit in turn with its detail: ${b.steps.map((x) => x.name).join(', ')}`
    case 'changes': return `Before | Now board, a row as the narration reaches it:\n${b.rows.map((r) => `    - Before: ${r.before}. Now: ${r.now}.`).join('\n')}`
    case 'board': return `Results board, each figure lit as it is said: ${b.tiles.map((x) => `${x.display} (${x.label})`).join('; ')}`
    case 'compare': return `Comparison: ${b.before.label} ${b.before.display}, ${b.after.label} ${b.after.display}; badge ${b.badge.display} ${b.badge.label}`
    case 'method': return `Method step: ${data.methods?.[b.index]?.name ?? b.index + 1}`
    case 'unlock': return `Unlock: ${b.title}: "${b.text}"`
    case 'power': return `Lesson: ${b.lead} "${b.text}"`
    case 'speaker': return `Speaker: ${b.name ?? b.attribution ?? ''}`
    case 'quote': return `Quote: "${b.text}"`
    case 'lesson': return `The CI lesson: "${(b.parts ?? []).join(' ')}"`
    default: return b.type
  }
}

/**
 * The storyboard of a tier view: { markdown, flags, seconds, words }. flags are the editorial problems found, each
 * a sentence; an empty list means the cut is ready to render.
 */
export function storyboard(view, { title = view.title, specQuotes = [] } = {}) {
  const s = buildScript(view)
  const P = timingOf(s.pace)
  const flags = []
  const out = [`# Storyboard: ${title} (${view.tier}${view.variant ? `, ${view.variant}` : ''})`, '']
  out.push(`About ${mmss(s.estSeconds)} (estimate), ${s.words} words, ${s.scenes.length} scenes, ${s.pace?.name ?? 'measured'} pace. Narration runs as long as the story needs, up to ${mmss(BUDGET.maxSeconds)}.`, '')

  // The quote decision.
  out.push('## Quote', '')
  const q = view.quotes.video
  if (q) out.push(`- Shown in the video: "${q.text}" (${q.attribution}; ${q.purpose}).`)
  else out.push('- No quote in the video: no impact or learning quote is cleared for this tier.')
  const hidden = specQuotes.filter((x) => !['impact', 'learning'].includes(x.purpose))
  for (const x of hidden) out.push(`- Kept as context, not shown: ${x.id} (${x.purpose ?? 'no purpose set'}).`)
  out.push('')

  // Scenes, with estimated start times.
  out.push('## Scenes', '')
  let i = 0
  const said = []
  for (const sc of s.scenes) {
    const start = i ? Math.max(0, estimateScript(s.scenes.slice(0, i), s.speed, s.pace) - (P.tail ?? PACE.tail) + P.sceneGap) : 0
    i++
    out.push(`### ${i}. ${SCENE[sc.type] ?? sc.type} (${mmss(start)})`, '')
    if (sc.lines.length) {
      out.push('Narration:', '')
      for (const l of sc.lines) out.push(`> ${l.text}`, '')
    }
    out.push('Screens:', '')
    for (const b of sc.beats) out.push(`- ${screen(b, sc.data ?? {})}`)
    if (!sc.beats.length) out.push('- (none)')
    out.push('')

    // Editorial checks per scene.
    const narration = sc.lines.map((l) => l.text).join(' ')
    for (const l of sc.lines) {
      if (['hook', 'quote', 'close'].includes(sc.type) || l.authored) { said.push(l.text); continue }
      const twin = said.find((x) => similarity(x, l.text) >= 0.6)
      if (twin || repeats(l.text, said)) flags.push(`Told twice: "${l.text}" repeats what was already said${twin ? ` ("${twin}")` : ''}.`)
      said.push(l.text)
    }
    for (const b of sc.beats) {
      if (b.type === 'statement' && narration && coverage(b.text, narration) < 0.3) flags.push(`Screen not narrated: the ${SCENE[sc.type] ?? sc.type} card "${b.text}" says something the narration does not.`)
    }
    if (sc.type === 'approach' && sc.lines[0] && logisticsMarkers(sc.lines[0].text) >= 2) flags.push(`Event-heavy: "${sc.lines[0].text}" sets up the event (when, how long, how many) instead of saying what the team did and found.`)
  }

  for (const n of s.notes) if (n.startsWith('hook:')) flags.push(`No payoff: ${n.replace(/^hook:\s*/, '')}.`)
  if (s.estSeconds > BUDGET.maxSeconds) flags.push(`Too long: about ${mmss(s.estSeconds)}, over ${mmss(BUDGET.maxSeconds)}.`)
  const skipped = s.notes.filter((n) => /^artifact /.test(n))
  if (s.dropped.length || skipped.length) {
    out.push('## Left out', '')
    for (const d of s.dropped) out.push(`- Not narrated (over the time cap): "${d.text}"`)
    for (const n of skipped) out.push(`- ${n.charAt(0).toUpperCase()}${n.slice(1)}.`)
    out.push('')
  }
  out.push('## Editorial checks', '')
  if (flags.length) for (const f of flags) out.push(`- ${f}`)
  else out.push('- None: the story is told once, the hook has its answer, and every screen matches its narration.')
  out.push('')
  return { markdown: out.join('\n'), flags, seconds: s.estSeconds, words: s.words }
}
