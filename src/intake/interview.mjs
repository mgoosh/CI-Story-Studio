// 15-minute practitioner interview guide: standard narrative questions plus the gaps Gate A found.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lintStory } from '../lib/lint.mjs'
import { storyDirOf } from '../lib/paths.mjs'
import { quoteShown } from '../lib/spec.mjs'

// The narrative questions behind the "context, analogies, humor and a clear so-what" the Customer Zero meeting asked for,
// and (December 2026) a quote that says what changed: stories only use quotes about the change, its impact or a learning.
const CORE = [
  ['Context (2 min)', ['What was the business trying to do, and why did it matter right then?', 'Who felt the pain most: customers, employees, partners?']],
  ['Before (2 min)', ['Walk me through a day when it went wrong. What happened, step by step?', 'If you had to describe the old way to a friend, what would you compare it to?', 'What workaround did people invent to get by?']],
  ['Turning point (3 min)', ['What did the gemba walk or value stream map show that surprised the team?', 'What was the root cause most people had not seen?', 'Which change did people push back on, and what convinced them?']],
  ['What changed (2 min)', ['What does the same day look like now?', 'Which numbers moved, from what to what, and where can I verify them?', 'What still needs work?']],
  ['In their words (2 min)', ['In a sentence or two, what difference has the change made for you, the team or customers? (We may quote this.)', 'What did you learn that another team should copy?']],
  ['So what (2 min)', ["If a customer's Chief AI Officer asked what to copy first, what would you tell them?", 'In one sentence, what would you want a CVP to remember?']],
  ['Close (2 min)', ['Is there anything we should not say outside Microsoft?', 'May we quote you internally? Externally, with your role instead of your name?', 'May we use a photo, or a short clip of this recording, in the video?']],
]

export function interviewGuide(loaded) {
  const { spec } = loaded
  const r = lintStory(loaded)
  const gaps = [...r.errors, ...r.warnings].filter((x) => !/em dash|en dash|arrow/.test(x.message))
  const pending = (spec.quotes ?? []).filter((q) => quoteShown(q) && (q.consent.internal !== 'granted' || q.consent.external !== 'granted'))
  const estimates = (spec.metrics ?? []).filter((m) => m.confidence !== 'verified')
  const lines = [
    `# Interview guide: ${spec.meta.title}`,
    '',
    `15 minutes with ${spec.meta.ci_practitioners?.map((p) => p.name).join(', ') || 'the practitioner'}${spec.meta.sponsor ? ` (and ideally ${spec.meta.sponsor.name})` : ''}. Record with permission; the transcript becomes a source in story.yaml.`,
    '',
    '## Story questions',
    '',
  ]
  for (const [section, qs] of CORE) {
    lines.push(`**${section}**`, '')
    for (const q of qs) lines.push(`- ${q}`)
    lines.push('')
  }
  lines.push('## Gaps to close for this story', '')
  if (!gaps.length && !estimates.length) lines.push('- None found by Gate A.')
  for (const g of gaps) lines.push(`- ${g.path}: ${g.message}`)
  for (const m of estimates) lines.push(`- Confirm ${m.display} ${m.label} (${m.confidence}): can we get the measured figure and its source?`)
  lines.push('', '## Consent to request', '')
  if (!pending.length) lines.push('- All quotes that appear have internal and external consent.')
  for (const q of pending) lines.push(`- ${q.speaker.name}: "${q.text}" (internal: ${q.consent.internal}, external: ${q.consent.external})`)
  const photos = (spec.media ?? []).filter((m) => ['photo', 'video-clip'].includes(m.kind) && m.consent !== 'granted')
  for (const m of photos) lines.push(`- ${m.kind} "${m.caption ?? m.path}": consent ${m.consent ?? 'not recorded'}`)
  if (!(spec.media ?? []).some((m) => m.kind === 'photo')) lines.push('- A headshot for the one-pager quote (optional).')
  lines.push('')
  const dir = join(storyDirOf(loaded.file), 'interview')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'interview-guide.md')
  writeFileSync(file, lines.join('\n'))
  return file
}
