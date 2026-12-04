// Gate A checks: what must be fixed in story.yaml before any format is generated, plus warnings worth a look.
import { existsSync } from 'node:fs'
import { PLACEHOLDER_RE, mediaBlock, strings, validateSpec, viewFor } from './spec.mjs'
import { entityHits, entityRules, forbiddenChars, numberTokens } from './text.mjs'

// Fields whose strings are shown to an audience (numbers there must trace to a metric or allowed_numbers).
const NARRATIVE = /^(meta\.(title|headline|summary)|story\.|audiences\.|quotes\[\d+\]\.text|formats\.video\.(script|hook|presenter\.role)|formats\.one_pager\.accent_heading)/
// Words the video may show at once (one idea per screen); longer on-screen text needs a `screen:` short form.
export const SCREEN_WORDS = 14
/** Words on screen, as Gate A and the video planner both count them. */
export const screenWords = (s) => (String(s ?? '').match(/[\p{L}\p{N}][\p{L}\p{N}'.,%$+~-]*/gu) ?? []).length
// Fields that are identifiers, paths or source bookkeeping (no voice rules).
const BOOKKEEPING = /^(sources\[|media\[\d+\]\.path|entities\[|meta\.slug|metrics\[\d+\]\.(id|source)|quotes\[\d+\]\.(id|source)|allowed_numbers)/

// Capitalized phrases that are CI or Microsoft vocabulary, not people.
const KNOWN_PHRASES = /^(Continuous Improvement|Customer Zero|Microsoft \w+|Copilot Studio|Power Platform|Agent Builder|Azure \w+|Frontier \w+|Chief AI|Value Stream|The Challenge|Key Unlocks?|Gemba Walks?|Kaizen \w+|Success Story|Plan Do|Make the|Live Rapid|Set Clear|Design \w+|M365 \w+|Office \w+|Teams \w+|Responsible AI|Data Loss|Service Tree)$/

// Phrasing that reads as machine-written (team review, December 2026): say it plainly instead.
const AI_TELLS = [
  /\bside[- ]quests?\b/i,
  /\bhere (?:are|is) (?:the )?(?:two|three|four|five|\d+)\b/i,
  /\b(?:two|three|four|five) (?:things|takeaways)\b/i,
  /\bgame[- ]changers?\b/i,
  /\bdelv(?:e|es|ed|ing)\b/i,
  /\btapestry\b/i,
  /\bseamless(?:ly)?\b/i,
  /\bin today's\b/i,
  /\bunlock(?:s|ed|ing)? the (?:full )?(?:power|potential)\b/i,
]
// CI facilitates; the team does the redesign and delivers it. A sentence that makes CI the doer of the team's work.
const CI_TAKES_CREDIT = /\b(?:the CI team|CI practitioners|CI)\s+(?:then\s+|also\s+)?(redesigned|rebuilt|built|delivered|launched|implemented|deployed|fixed|cut|reduced|removed|automated|created|shipped|rolled out)\b/i

/** Same-tier number check: numbers in text that are not in the allowed set. */
function untraced(text, allowed) {
  return numberTokens(text.replace(PLACEHOLDER_RE, '')).filter((t) => !allowed.has(t.norm)).map((t) => t.raw)
}

export function lintStory(loaded) {
  const errors = []
  const warnings = []
  const info = []
  const { spec } = loaded
  const schemaErrors = validateSpec(spec)
  if (schemaErrors.length) return { errors: schemaErrors, warnings, info, views: null }

  const views = {}
  for (const tier of ['internal', 'external']) {
    try {
      views[tier] = viewFor(loaded, tier)
    } catch (e) {
      errors.push({ path: tier, message: e.message })
    }
  }
  if (!views.internal || !views.external) return { errors, warnings, info, views }

  const all = strings(spec)
  for (const { path, value } of all) {
    if (/\bTODO\b/.test(value)) errors.push({ path, message: `unfinished: "${value.slice(0, 80)}"` })
    if (BOOKKEEPING.test(path)) continue
    for (const f of forbiddenChars(value)) errors.push({ path, message: `${f.name} in "...${f.context}..." (use a comma, colon or parentheses)` })
    if (NARRATIVE.test(path)) {
      const bad = untraced(value, views.internal.allowedNumbers)
      if (bad.length) errors.push({ path, message: `untraced number(s) ${bad.join(', ')}: use a {{metric}} placeholder or add allowed_numbers with a source` })
      // Voice: quotes are the speaker's own words, so only the story's own text is held to these.
      if (!/^quotes\[/.test(path)) {
        const tell = AI_TELLS.map((re) => value.match(re)?.[0]).find(Boolean)
        if (tell) warnings.push({ path, message: `"${tell}" reads as machine-written: say it plainly` })
        const credit = value.match(CI_TAKES_CREDIT)
        if (credit) warnings.push({ path, message: `"${credit[0]}" gives CI the team's work: CI facilitates, so name the team that ${credit[1]} it` })
      }
    }
  }

  // External view: every number must trace in the external set; no entity may survive genericization.
  const rules = entityRules(spec.entities)
  const extStrings = strings({ title: views.external.title, headline: views.external.headline, summary: views.external.summary, team: views.external.team,
    challenge: views.external.challenge, before: views.external.before, approach: views.external.approach, unlocks: views.external.unlocks,
    results: { ...views.external.results, hero: views.external.results.hero.map((m) => `${m.display} ${m.label}`) }, power: views.external.powerOfCi,
    quotes: views.external.quotes.all.map((q) => `${q.text} ${q.attribution}`), audiences: views.external.audiences, script: views.external.formats.video.script,
    lesson: views.external.lesson, hook: views.external.formats.video.hook, presenter: views.external.presenter?.role ?? null })
  for (const { path, value } of extStrings) {
    const bad = untraced(value, views.external.allowedNumbers)
    if (bad.length) errors.push({ path: `external:${path}`, message: `number(s) ${bad.join(', ')} are not approved for external use` })
    const hits = entityHits(value, rules)
    if (hits.length) errors.push({ path: `external:${path}`, message: `still names ${hits.join(', ')} after genericization` })
  }

  // Every named person must be in the genericization map, or the external tier could leak the name.
  const covered = new Set(rules.filter((r) => r.kind === 'person').map((r) => r.match.toLowerCase()))
  const people = [...(spec.meta.ci_practitioners ?? []), spec.meta.sponsor, ...(spec.quotes ?? []).map((q) => q.speaker), ...(spec.contacts ?? []), spec.approvals?.external_approver, spec.formats?.video?.presenter].filter(Boolean)
  for (const p of people) if (p.name && !covered.has(p.name.toLowerCase())) errors.push({ path: 'entities', message: `person '${p.name}' is not in entities (kind: person); add it with its external wording` })

  // Name-like phrases in narrative text that nothing covers (heuristic, warning only).
  const known = new Set(rules.map((r) => r.match.toLowerCase()))
  for (const { path, value } of all) {
    if (!NARRATIVE.test(path) || /(^meta\.title$|\.heading$|\.lead$|\.title$)/.test(path)) continue
    for (const m of value.matchAll(/\b([A-Z][a-z]+(?:\s[A-Z][a-z]+)+)\b/g)) {
      const phrase = m[1]
      if (known.has(phrase.toLowerCase()) || KNOWN_PHRASES.test(phrase) || /^(The|A|An|In|At|Our|We|This|That|By|From|With|And|But|For|To|It|Today|Through)\s/.test(phrase)) continue
      warnings.push({ path, message: `'${phrase}' may be a person, team or codename: add it to entities if so` })
    }
  }

  // Quotes and consent.
  for (const q of spec.quotes ?? []) {
    if (q.consent.internal === 'pending') warnings.push({ path: `quotes.${q.id}`, message: `internal consent pending from ${q.speaker.name}` })
    if (q.edited) warnings.push({ path: `quotes.${q.id}`, message: 'wording was tightened from the source: confirm with the speaker' })
    if (q.consent.external === 'granted' && !q.external_attribution && !q.speaker.role) errors.push({ path: `quotes.${q.id}`, message: 'external quote needs external_attribution or a speaker role' })
  }
  if (!views.external.quotes.all.length) info.push({ path: 'quotes', message: 'no quote has external consent: external outputs will run without a quote' })

  // Metrics.
  const S = Object.fromEntries(spec.sources.map((s) => [s.id, s]))
  const unapproved = []
  for (const m of spec.metrics) {
    if (spec.story.results.hero_metrics.includes(m.id) && m.confidence === 'estimate') warnings.push({ path: `metrics.${m.id}`, message: 'hero metric is an estimate: state it as such or verify it' })
    const exact = m.kind !== 'count' || (m.value ?? 0) >= 1000
    if (m.external.allowed && !m.external.display && exact) warnings.push({ path: `metrics.${m.id}`, message: 'allowed externally but no rounded external.display: the exact figure will be used' })
    if (m.external.allowed && !m.external.approved_by) unapproved.push(m.id)
    const src = S[m.source.ref]
    if (m.external.allowed && src && (src.encrypted || src.sensitivity === 'highly-confidential')) warnings.push({ path: `metrics.${m.id}`, message: `source '${src.id}' is ${src.encrypted ? 'encrypted' : 'highly confidential'}: confirm the figure may leave Microsoft` })
  }
  if (unapproved.length) info.push({ path: 'metrics', message: `external use not yet approved for ${unapproved.join(', ')} (external outputs stay draft-marked)` })
  if (views.external.results.hero.length < 2) warnings.push({ path: 'story.results', message: `external tier has ${views.external.results.hero.length} hero metric(s); the CI format expects 2-3` })
  if (views.internal.results.hero.length < 2) warnings.push({ path: 'story.results', message: 'the CI format expects 2-3 hero metrics' })

  // Story completeness against the CI-format beats.
  const beats = { before: spec.story.before, unlocks: spec.story.unlocks, power_of_ci: spec.story.power_of_ci, change_points: spec.story.results.change_points, opening_quote: views.internal.quotes.opening }
  for (const [k, v] of Object.entries(beats)) if (!v) warnings.push({ path: `story.${k}`, message: 'beat missing: the CI format uses it (interview guide will ask for it)' })
  for (const a of ['ebc', 'frontier', 'cvp']) if (!spec.audiences?.[a]) warnings.push({ path: `audiences.${a}`, message: 'no audience angle' })
  if (!/\d|\{\{/.test(spec.meta.headline)) warnings.push({ path: 'meta.headline', message: 'headline states no result: action titles lead with the outcome' })
  for (const tier of ['internal', 'external']) {
    const v = views[tier]
    for (const [field, max] of [['title', 70], ['headline', 55], ['summary', 160]]) {
      if (v[field].length > max) errors.push({ path: `meta.${field}`, message: `${tier} ${field} is ${v[field].length} characters once rendered (max ${max}): "${v[field]}"` })
    }
    if (v.lesson && v.lesson.length > 160) errors.push({ path: 'story.lesson', message: `${tier} lesson is ${v.lesson.length} characters once rendered (max 160): "${v.lesson}"` })
  }
  if (!spec.story.lesson) warnings.push({ path: 'story.lesson', message: 'no CI lesson: the case slide, story deck, one-pager, video and email close on one transferable sentence' })

  // One idea per screen: the video shows these texts (or their `screen:` short forms) on their own.
  const s = spec.story
  const onScreen = [
    ['story.challenge.points', (s.challenge.points ?? []).map((p) => (typeof p === 'string' ? p : p.screen ?? p.text))],
    ['story.before.points', (s.before?.points ?? []).map((p) => (typeof p === 'string' ? p : p.screen ?? p.text))],
    ['story.unlocks.items', (s.unlocks?.items ?? []).map((u) => u.screen ?? u.text)],
    ['story.power_of_ci.items', (s.power_of_ci?.items ?? []).map((p) => p.screen ?? p.text)],
  ]
  for (const [path, texts] of onScreen) {
    const long = texts.map((t, i) => [i + 1, screenWords(t)]).filter(([, n]) => n > SCREEN_WORDS)
    if (long.length) warnings.push({ path, message: `video shows item(s) ${long.map(([i, n]) => `${i} (${n} words)`).join(', ')} on screen: add a screen: short form of ${SCREEN_WORDS} words or fewer` })
  }

  // Media files and consent.
  for (const m of views.internal.media.list) if (!existsSync(m.path)) errors.push({ path: `media.${m.id}`, message: `file not found: ${m.path}` })
  const SQ = Object.fromEntries((spec.quotes ?? []).map((q) => [q.id, q]))
  for (const m of spec.media ?? []) for (const tier of m.tiers) {
    const why = mediaBlock(m, tier, SQ)
    if (why) warnings.push({ path: `media.${m.id}`, message: `left out of ${tier} outputs: ${why}` })
  }
  const artifacts = views.external.media.list.filter((m) => ['slide', 'screenshot', 'image'].includes(m.kind)).map((m) => m.id)
  if (artifacts.length) info.push({ path: 'media', message: `external artifact image(s) ${artifacts.join(', ')}: text inside images is not checked, so review them for names and internal figures before external use` })
  const P = spec.formats?.video?.presenter
  if (P && !views.external.presenter && (spec.media ?? []).some((m) => m.id === P.media)) info.push({ path: 'formats.video.presenter', message: "the presenter's take is not cleared for external use: the external video is narrated" })
  if (spec.approvals?.status !== 'approved') info.push({ path: 'approvals', message: `external approver ${spec.approvals?.external_approver?.name ?? 'TBD'}: external outputs are marked "${views.external.marker}"` })

  return { errors, warnings, info, views }
}

/** Human-readable Gate A report. */
export function formatLint(result, title = 'Gate A') {
  const out = [`${title}: ${result.errors.length} error(s), ${result.warnings.length} warning(s), ${result.info.length} note(s)`]
  for (const [label, list] of [['ERROR', result.errors], ['WARN', result.warnings], ['NOTE', result.info]]) {
    for (const x of list) out.push(`  ${label.padEnd(5)} ${x.path}: ${x.message}`)
  }
  return out.join('\n')
}
