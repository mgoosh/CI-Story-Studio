// Gate A checks: what must be fixed in story.yaml before any format is generated, plus warnings worth a look.
// An error with `tier: 'external'` blocks external builds only.
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { ARTIFACT_KINDS, PLACEHOLDER_RE, baselineFacts, baselineState, factChanges, mediaBlock, quoteShown, strings, validateSpec, viewFor } from './spec.mjs'
import { entityHits, entityRules, forbiddenChars, numberTokens } from './text.mjs'

// Fields whose strings are shown to an audience (numbers there must trace to a metric or allowed_numbers).
const NARRATIVE = /^(meta\.(title|headline|summary)|story\.|audiences\.|quotes\[\d+\]\.text|formats\.video\.(script|hook|presenter\.role)|formats\.one_pager\.accent_heading|variants\.[^.]+\.(headline|summary|hook|lesson))/
// Words the video may show at once (one idea per screen); longer on-screen text needs a `screen:` short form.
export const SCREEN_WORDS = 14
// Words on each side of a Before | Now row (two sides share the screen with the other rows).
export const CHANGE_WORDS = 10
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
// Praise says the team did well without saying what changed ("great job team", "the v-team did all the hard work").
export const PRAISE = /\b(great (?:job|work)|good job|nice work|well done|kudos|congrat\w*|thanks?|thank you|proud|hard work|shout[- ]?outs?|amazing|awesome|rock ?stars?|hats off|bravo)\b/i
// Event logistics: when, how long, how many and which sessions. The video narrates only the first approach sentence, so
// it should say what the team did and found, not set up the event (the Power Harvesting video spent its time there).
const LOGISTICS = [
  /^(?:in|on|during|over)\s+(?:early |late |mid-?)?(?:january|february|march|april|may|june|july|august|september|october|november|december|q[1-4]|fy\s?\d+|\d{4}|day one|the first)\b/i,
  /\b(?:one|two|three|four|five|six|seven|\d+)[- ](?:day|week|hour)\b/i,
  /(?:\b\d+\+?|\{\{[^}]+\}\})\s+(?:people|participants|attendees|leaders|stakeholders)\b/i,
  /\b(?:leader walk|agenda|kick-?off|report[- ]out|sessions?|workshop|offsite)\b/i,
  /\bfacilitated an?\b/i,
]
export const logisticsMarkers = (s) => LOGISTICS.filter((re) => re.test(s)).length

/** Same-tier number check: numbers in text that are not in the allowed set. */
function untraced(text, allowed) {
  return numberTokens(text.replace(PLACEHOLDER_RE, '')).filter((t) => !allowed.has(t.norm)).map((t) => t.raw)
}

// A Customer Zero story shows results that lasted, not just a completed event: a hero result should have held this long.
export const SUSTAIN_DAYS = 90
const DAY = 86400000
/** "2026-06" or "2026-06-15" as a UTC time, or null. */
export function dateOf(s) {
  const m = String(s ?? '').match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/)
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3] ?? 1)) : null
}
/**
 * Whether a result has shown it held: { ok, days, plan, why }. A target is a plan, not a result; otherwise the result
 * needs `sustained.since` and a later measurement (`sustained.through`, else the metric's as_of) at least
 * SUSTAIN_DAYS apart.
 */
export function heldFor(m) {
  if (m.direction === 'target') return { ok: false, plan: true, days: null, why: 'is a target, not a result' }
  const since = dateOf(m.sustained?.since)
  const through = dateOf(m.sustained?.through ?? m.as_of)
  if (since == null) return { ok: false, days: null, why: 'has no evidence that it held: add sustained: { since, through, source }' }
  if (through == null) return { ok: false, days: null, why: `has held since ${m.sustained.since}, but no later measurement: add sustained.through` }
  const days = Math.round((through - since) / DAY)
  return days >= SUSTAIN_DAYS ? { ok: true, days } : { ok: false, days, why: `has held ${days} days (${m.sustained.since} to ${m.sustained.through ?? m.as_of}); results need ${SUSTAIN_DAYS}` }
}
/** Story readiness from its hero results: 'ready', 'too-early' (a result has not shown it held) or 'plan' (a target leads). */
export function readiness(spec) {
  const M = Object.fromEntries((spec.metrics ?? []).map((m) => [m.id, m]))
  const ids = [...new Set([...(spec.story?.results?.hero_metrics ?? []), ...Object.values(spec.variants ?? {}).flatMap((v) => v.lead_metrics ?? [])])]
  const checks = ids.map((id) => M[id]).filter((m) => m && m.direction !== 'baseline').map((m) => ({ id: m.id, ...heldFor(m) }))
  const status = checks.some((c) => c.plan) ? 'plan' : checks.every((c) => c.ok) ? 'ready' : 'too-early'
  return { status, checks }
}

const normPath = (dir, p) => resolve(isAbsolute(p) ? p : join(dir, p)).toLowerCase()
/** The previous baseline approval's snapshot (approvals/baseline.json next to the story), or null. */
export function baselineSnapshot(loaded) {
  const file = join(loaded.dir, 'approvals', 'baseline.json')
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null } catch { return null }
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
    lesson: views.external.lesson, hook: views.external.formats.video.hook, presenter: views.external.presenter?.role ?? null, changes: views.external.changes })
  for (const { path, value } of extStrings) {
    const bad = untraced(value, views.external.allowedNumbers)
    if (bad.length) errors.push({ path: `external:${path}`, message: `number(s) ${bad.join(', ')} are not approved for external use` })
    const hits = entityHits(value, rules)
    if (hits.length) errors.push({ path: `external:${path}`, message: `still names ${hits.join(', ')} after genericization` })
  }

  // Every named person must be in the genericization map, or the external tier could leak the name.
  const covered = new Set(rules.filter((r) => r.kind === 'person').map((r) => r.match.toLowerCase()))
  const people = [...(spec.meta.ci_practitioners ?? []), spec.meta.sponsor, spec.meta.engagement_owner, ...(spec.quotes ?? []).map((q) => q.speaker), ...(spec.contacts ?? []), spec.approvals?.external_approver, spec.formats?.video?.presenter].filter(Boolean)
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

  // Quotes and consent. Only quotes that say what changed or what was learned appear (December 2026 feedback), so
  // consent and wording only matter for those.
  for (const q of spec.quotes ?? []) {
    const path = `quotes.${q.id}`
    if (!q.purpose) {
      errors.push({ path, message: 'no purpose: set purpose to impact (what changed or what it meant), learning (an insight another team can use), problem (the pain before) or praise (thanks or recognition). Only impact and learning quotes appear in outputs' })
      continue
    }
    if (!quoteShown(q)) {
      info.push({ path, message: `a ${q.purpose} quote: kept as context, never shown` })
      continue
    }
    if (/\?["\u201D)]?$/.test(q.text.trim())) warnings.push({ path, message: 'is a question: a quote that appears says what changed, what it meant or what was learned. If it describes the problem, set purpose: problem' })
    const praise = q.text.match(PRAISE)
    if (praise) warnings.push({ path, message: `"${praise[0]}" reads as praise: if the quote thanks the team rather than saying what changed, set purpose: praise and look for one that names the change` })
    if (q.consent.internal === 'pending') warnings.push({ path, message: `internal consent pending from ${q.speaker.name}` })
    if (q.edited) warnings.push({ path, message: 'wording was tightened from the source: confirm with the speaker' })
    if (q.consent.external === 'granted' && !q.external_attribution && !q.speaker.role) errors.push({ path, message: 'external quote needs external_attribution or a speaker role' })
  }
  const SQ0 = Object.fromEntries((spec.quotes ?? []).map((q) => [q.id, q]))
  for (const slot of ['opening', 'closing']) {
    const q = SQ0[spec.story.quotes?.[slot]]
    if (q?.purpose && !quoteShown(q)) info.push({ path: `story.quotes.${slot}`, message: `'${q.id}' is a ${q.purpose} quote, so the ${slot} slot takes another impact or learning quote, or runs without one` })
  }
  if (!views.internal.quotes.all.length) warnings.push({ path: 'quotes', message: 'no impact or learning quote: every format runs without a quote. Look for one that says what changed or what was learned (close-out replies, sustainment reviews, the practitioner interview); never use praise or the problem restated' })
  else if (!views.external.quotes.all.length) info.push({ path: 'quotes', message: 'no quote has external consent: external outputs will run without a quote' })

  // The video narrates the first approach sentence alone: it should say what the team did and found, not the event.
  const firstApproach = (spec.story.approach.summary ?? []).find((p) => typeof p === 'string' || (p.tiers ?? ['internal', 'external']).includes('internal'))
  const lead = String(typeof firstApproach === 'string' ? firstApproach : firstApproach?.text ?? '').split(/(?<=[.!?])\s+/)[0]
  if (lead && logisticsMarkers(lead) >= 2) warnings.push({ path: 'story.approach.summary', message: `the first sentence sets up the event (when, how long, how many): the video narrates only this sentence, so lead with what the team did and found ("People from every phase mapped the response end to end and traced each wait to its cause"), and keep dates, length and headcount for later sentences` })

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

  // Results that held (sprint review, December 2026): a story waits until its results have shown they last. Internally
  // that is a warning; an external story cannot lead with a result that has not held or with a target.
  const SM = Object.fromEntries(spec.metrics.map((m) => [m.id, m]))
  for (const c of readiness(spec).checks) {
    if (c.ok) continue
    const m = SM[c.id]
    warnings.push({ path: `metrics.${c.id}`, message: `hero result ${c.why}` })
    if (m.external.allowed && !m.is_cost) errors.push({ path: `metrics.${c.id}`, tier: 'external', message: `an external story leads only with results that held ${SUSTAIN_DAYS} days or more: this one ${c.why}` })
  }

  // Story completeness against the CI-format beats.
  const beats = { before: spec.story.before, unlocks: spec.story.unlocks, power_of_ci: spec.story.power_of_ci, change_points: spec.story.results.change_points }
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
  for (const k of ['case_slide', 'story_deck']) if (spec.formats?.deck?.[k] != null) info.push({ path: `formats.deck.${k}`, message: 'no longer used: the case slide is its own format (slide, in the standard package) and the deck format is the story deck' })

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
  // The Before | Now board shows both sides of a row at once, so each side stays short.
  const longRows = (s.changes ?? []).flatMap((c, i) => ['before', 'now'].filter((k) => screenWords(c[k]) > CHANGE_WORDS).map((k) => `${i + 1} ${k}`))
  if (longRows.length) warnings.push({ path: 'story.changes', message: `row(s) ${longRows.join(', ')} run over ${CHANGE_WORDS} words: the video's Before | Now board needs short sides` })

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

  // Artifacts show the work, so each one traces to a source: a slide from a source deck, or a `source` reference.
  const sourcePaths = new Set(spec.sources.filter((x) => x.path).map((x) => normPath(loaded.dir, x.path)))
  for (const m of spec.media ?? []) {
    if (!ARTIFACT_KINDS.includes(m.kind) || m.source?.ref || sourcePaths.has(normPath(loaded.dir, m.path))) continue
    errors.push({ path: `media.${m.id}`, message: 'artifact does not trace to a source: add source: { ref: <sources id>, locator } (what a story shows as the work must come from the work, never be made up)' })
  }

  // Gate A is the engagement owner's approval of the facts (sprint review, December 2026: the person who led the work
  // validates the story, and nobody approves on their behalf). The approval locks the facts with a fingerprint.
  const owner = spec.meta.engagement_owner?.name ?? null
  const B = spec.approvals?.baseline
  const state = baselineState(spec)
  if (!owner) warnings.push({ path: 'meta.engagement_owner', message: 'no engagement owner: name the person who led the engagement; Gate A is their approval of the facts' })
  if (B && owner && B.approved_by.trim().toLowerCase() !== owner.trim().toLowerCase()) errors.push({ path: 'approvals.baseline', message: `approved by ${B.approved_by}, but the engagement owner is ${owner}: Gate A is the engagement owner's approval` })
  if (state === 'pending') warnings.push({ path: 'approvals.baseline', message: `${owner ?? 'the engagement owner'} has not approved the story's facts yet, so outputs are marked "${views.internal.marker}": send the Gate A packet (baseline command), then record the approval (approve-baseline)` })
  if (state === 'changed') {
    const snap = baselineSnapshot(loaded)
    const changes = snap?.fingerprint === B.fingerprint ? factChanges(snap.facts, baselineFacts(spec)) : []
    errors.push({ path: 'approvals.baseline', message: `facts changed since ${B.approved_by} approved them on ${B.approved_on}${changes.length ? ` (${changes.join('; ')})` : ''}: get ${owner ?? B.approved_by}'s approval for the change (baseline command), then record it with approve-baseline, or undo the change` })
  }
  if (spec.approvals?.status === 'approved' && state !== 'approved') errors.push({ path: 'approvals.status', message: "external approval needs the engagement owner's current approval of the facts first (Gate A before Gate C)" })

  // Variants reframe the approved story for an audience. They cannot add facts, and their text is checked like the
  // rest (numbers traced, names genericized externally, rendered lengths), so they need no new Gate A.
  for (const name of Object.keys(spec.variants ?? {})) {
    const V = spec.variants[name]
    if (V.audience && !spec.audiences?.[V.audience]) warnings.push({ path: `variants.${name}.audience`, message: `no ${V.audience} audience angle in audiences` })
    for (const tier of ['internal', 'external']) {
      let v
      try { v = viewFor(loaded, tier, { variant: name }) } catch (e) { errors.push({ path: `variants.${name}`, message: e.message }); break }
      for (const id of V.lead_metrics ?? []) if (!v.metrics.some((m) => m.id === id)) warnings.push({ path: `variants.${name}.lead_metrics`, message: `${id} is not available in the ${tier} tier, so the ${tier} ${name} variant leads without it` })
      for (const [field, max] of [['headline', 55], ['summary', 160]]) if (v[field].length > max) errors.push({ path: `variants.${name}.${field}`, message: `${tier} ${field} is ${v[field].length} characters once rendered (max ${max}): "${v[field]}"` })
      if (v.lesson && v.lesson.length > 160) errors.push({ path: `variants.${name}.lesson`, message: `${tier} lesson is ${v.lesson.length} characters once rendered (max 160): "${v.lesson}"` })
      if (tier !== 'external') continue
      for (const { path, value } of strings({ headline: v.headline, summary: v.summary, lesson: v.lesson, hook: v.formats.video.hook })) {
        const bad = untraced(value, v.allowedNumbers)
        if (bad.length) errors.push({ path: `external:variants.${name}.${path}`, message: `number(s) ${bad.join(', ')} are not approved for external use` })
        const hits = entityHits(value, rules)
        if (hits.length) errors.push({ path: `external:variants.${name}.${path}`, message: `still names ${hits.join(', ')} after genericization` })
      }
    }
  }

  return { errors, warnings, info, views }
}

/** Gate A errors that block building a tier: every error not scoped to another tier. */
export const blockingErrors = (result, tier) => result.errors.filter((e) => !e.tier || e.tier === tier)

/** Human-readable Gate A report. */
export function formatLint(result, title = 'Gate A') {
  const out = [`${title}: ${result.errors.length} error(s), ${result.warnings.length} warning(s), ${result.info.length} note(s)`]
  for (const [label, list] of [['ERROR', result.errors], ['WARN', result.warnings], ['NOTE', result.info]]) {
    for (const x of list) out.push(`  ${label.padEnd(5)} ${x.tier ? `[${x.tier} only] ` : ''}${x.path}: ${x.message}`)
  }
  return out.join('\n')
}
