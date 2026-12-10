// Story spec: load, validate (schema + references) and resolve the tier view every renderer consumes.
//
// Narrative text may reference metrics as {{metric-id}}. The placeholder renders the tier's display form ("87%"
// internally, ">80%" externally), so numbers are typed once and always trace to a sourced metric.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import YAML from 'yaml'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import { SCHEMA_FILE } from './paths.mjs'
import { LABELS, methodInfo, pillarInfo } from './brand.mjs'
import { applyEntities, entityRules, numberSet } from './text.mjs'

const schema = JSON.parse(readFileSync(SCHEMA_FILE, 'utf8'))
const ajv = new Ajv2020({ allErrors: true, strict: false })
addFormats(ajv)
const schemaCheck = ajv.compile(schema)

export const PLACEHOLDER_RE = /\{\{\s*([a-z0-9]+(?:-[a-z0-9]+)*)\s*\}\}/g
export const TIERS = ['internal', 'external']

// What a quote does for the story (December 2026 feedback on Power Harvesting: a quote has to say what changed, what it
// meant or what was learned; generic praise and the problem restated read as filler). Only impact and learning quotes
// appear in any format; problem and praise quotes stay in the spec as context.
export const QUOTE_PURPOSES = ['impact', 'learning', 'problem', 'praise']
export const SHOWN_PURPOSES = ['impact', 'learning']
export const quoteShown = (q) => SHOWN_PURPOSES.includes(q?.purpose)

const SPEC_KEY = { deck: 'deck', onepager: 'one_pager', email: 'email', video: 'video', slide: 'slide' }
const stable = (v) => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v)
const hash16 = (v) => createHash('sha256').update(JSON.stringify(stable(v))).digest('hex').slice(0, 16)
/**
 * Fingerprint of the spec sections a format reads for a tier: everything outside `formats`, `approvals` and
 * `variants`, the format's own `formats.<key>` block, the approvals that set the tier's draft marker (the owner's
 * baseline approval for both tiers, all approvals externally) and the variant built, if any. Builds record it so an
 * amend can rebuild only the formats whose inputs changed.
 */
export function formatInputs(spec, format, tier, variant = null) {
  const { formats = {}, approvals = null, variants = null, ...core } = spec
  const marker = tier === 'external' ? approvals : { baseline: approvals?.baseline ?? null }
  const parts = [core, formats[SPEC_KEY[format] ?? format] ?? null, marker]
  if (variant) parts.push({ variant, ...(variants?.[variant] ?? {}) })
  return hash16(parts)
}

// Media that shows the work itself (slides, process maps, screenshots): artifacts must trace to a source.
export const ARTIFACT_KINDS = ['slide', 'screenshot', 'image']

/**
 * The facts the engagement owner approves at Gate A, the story's baseline: figures (with their sources, dates and the
 * evidence that they held), quotes, other numbers, artifacts and sources. Framing is not a fact: titles, narrative,
 * audience angles, variants, which metrics lead, external forms (approved at Gate C) and consent.
 */
export function baselineFacts(spec) {
  return stable({
    metrics: (spec.metrics ?? []).map(({ external, ...m }) => m),
    quotes: (spec.quotes ?? []).map((q) => ({ id: q.id, text: q.text, speaker: q.speaker, source: q.source })),
    allowed_numbers: (spec.allowed_numbers ?? []).map((n) => ({ value: n.value, source: n.source })),
    artifacts: (spec.media ?? []).filter((m) => ARTIFACT_KINDS.includes(m.kind)).map((m) => ({ id: m.id, kind: m.kind, path: m.path, slide: m.slide ?? null, source: m.source ?? null })),
    sources: (spec.sources ?? []).map((s) => ({ id: s.id, kind: s.kind, title: s.title, path: s.path ?? null, url: s.url ?? null, date: s.date ?? null })),
  })
}
export const factsFingerprint = (spec) => hash16(baselineFacts(spec))

/** Gate A state: 'approved' (the engagement owner approved these facts), 'changed' (facts changed since) or 'pending'. */
export function baselineState(spec) {
  const fp = spec.approvals?.baseline?.fingerprint
  if (!fp) return 'pending'
  return fp === factsFingerprint(spec) ? 'approved' : 'changed'
}

/** What differs between two baselineFacts snapshots, as readable lines ("metrics: fast-tracked changed"). */
export function factChanges(before, after) {
  const out = []
  for (const section of ['metrics', 'quotes', 'allowed_numbers', 'artifacts', 'sources']) {
    const key = (x, i) => String(x.id ?? x.value ?? i)
    const A = new Map((before?.[section] ?? []).map((x, i) => [key(x, i), JSON.stringify(x)]))
    const B = new Map((after?.[section] ?? []).map((x, i) => [key(x, i), JSON.stringify(x)]))
    for (const [k, v] of B) if (!A.has(k)) out.push(`${section}: ${k} added`); else if (A.get(k) !== v) out.push(`${section}: ${k} changed`)
    for (const k of A.keys()) if (!B.has(k)) out.push(`${section}: ${k} removed`)
  }
  return out
}

/** Parse story.yaml. Returns { spec, file, dir }. */
export function loadStory(file) {
  const path = resolve(file)
  const doc = YAML.parseDocument(readFileSync(path, 'utf8'))
  if (doc.errors.length) throw new Error(`YAML errors in ${path}:\n${doc.errors.map((e) => e.message).join('\n')}`)
  return { spec: doc.toJS(), file: path, dir: dirname(path) }
}

const byId = (list = []) => Object.fromEntries(list.map((x) => [x.id, x]))

/** Walk every string in an object: [{path, value}]. */
export function strings(obj, path = '') {
  const out = []
  if (typeof obj === 'string') out.push({ path, value: obj })
  else if (Array.isArray(obj)) obj.forEach((v, i) => out.push(...strings(v, `${path}[${i}]`)))
  else if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) out.push(...strings(v, path ? `${path}.${k}` : k))
  return out
}

/** Settings an earlier or locally edited toolchain wrote that the spec does not take, with what to do instead. */
function legacyKeys(spec) {
  const out = []
  const op = spec?.formats?.one_pager
  if (op && Object.hasOwn(op, 'quote')) out.push({ path: 'formats.one_pager.quote', message: "is not a story setting: remove it. To keep a quote out of every format, set that quote's purpose to problem or praise (only impact and learning quotes appear)" })
  if (op && op.back_quote === false) out.push({ path: 'formats.one_pager.back_quote', message: 'false is not a setting (back_quote names a quote id): remove it. Quotes with purpose problem or praise never appear' })
  return out
}
// Schema errors a legacyKeys message already explains.
const legacyExplains = (e) => (e.instancePath === '/formats/one_pager' && e.params?.additionalProperty === 'quote') || e.instancePath === '/formats/one_pager/back_quote'

/** Schema and cross-reference errors. Empty array means the spec is structurally sound. */
export function validateSpec(spec) {
  const errors = []
  const legacy = legacyKeys(spec)
  if (!schemaCheck(spec)) {
    for (const e of schemaCheck.errors) {
      if (legacy.length && legacyExplains(e)) continue
      errors.push({ path: e.instancePath || '/', message: `${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ''}` })
    }
    // Lint stops at schema errors, so name the quote purposes it would ask for next in the same pass.
    const purposes = legacy.length ? (spec.quotes ?? []).filter((q) => q && !q.purpose).map((q) => ({ path: `quotes.${q.id}`, message: 'no purpose: set purpose to impact, learning, problem or praise (only impact and learning quotes appear in outputs)' })) : []
    return [...legacy, ...purposes, ...errors]
  }
  const dupes = (list, kind) => {
    const seen = new Set()
    for (const x of list ?? []) {
      if (seen.has(x.id)) errors.push({ path: kind, message: `duplicate id '${x.id}'` })
      seen.add(x.id)
    }
  }
  dupes(spec.metrics, 'metrics'); dupes(spec.quotes, 'quotes'); dupes(spec.media, 'media'); dupes(spec.sources, 'sources')
  const M = byId(spec.metrics), Q = byId(spec.quotes), MD = byId(spec.media), S = byId(spec.sources)
  const need = (map, id, path, kind) => { if (id && !map[id]) errors.push({ path, message: `unknown ${kind} '${id}'` }) }

  spec.story.results.hero_metrics.forEach((id, i) => need(M, id, `story.results.hero_metrics[${i}]`, 'metric'))
  need(Q, spec.story.quotes?.opening, 'story.quotes.opening', 'quote')
  need(Q, spec.story.quotes?.closing, 'story.quotes.closing', 'quote')
  spec.metrics.forEach((m, i) => {
    need(S, m.source.ref, `metrics[${i}].source.ref`, 'source')
    if (m.is_cost && m.external.allowed) errors.push({ path: `metrics[${i}]`, message: `cost metric '${m.id}' cannot be allowed externally` })
  })
  ;(spec.quotes ?? []).forEach((q, i) => need(S, q.source.ref, `quotes[${i}].source.ref`, 'source'))
  ;(spec.allowed_numbers ?? []).forEach((n, i) => need(S, n.source.ref, `allowed_numbers[${i}].source.ref`, 'source'))
  ;(spec.metrics ?? []).forEach((m, i) => need(S, m.sustained?.source?.ref, `metrics[${i}].sustained.source.ref`, 'source'))
  ;(spec.media ?? []).forEach((m, i) => need(S, m.source?.ref, `media[${i}].source.ref`, 'source'))
  for (const [name, v] of Object.entries(spec.variants ?? {})) (v.lead_metrics ?? []).forEach((id, i) => need(M, id, `variants.${name}.lead_metrics[${i}]`, 'metric'))
  need(MD, spec.formats?.one_pager?.quote_photo, 'formats.one_pager.quote_photo', 'media')
  need(Q, spec.formats?.one_pager?.back_quote, 'formats.one_pager.back_quote', 'quote')
  need(MD, spec.formats?.deck?.challenge_visual, 'formats.deck.challenge_visual', 'media')
  if (typeof spec.formats?.slide?.artifact === 'string') need(MD, spec.formats.slide.artifact, 'formats.slide.artifact', 'media')
  ;(spec.formats?.video?.clips ?? []).forEach((id, i) => need(MD, id, `formats.video.clips[${i}]`, 'media'))
  ;(spec.formats?.video?.artifacts ?? []).forEach((x, i) => {
    need(MD, x.media, `formats.video.artifacts[${i}].media`, 'media')
    if (MD[x.media] && !['slide', 'screenshot', 'image'].includes(MD[x.media].kind)) errors.push({ path: `formats.video.artifacts[${i}].media`, message: `media '${x.media}' is a ${MD[x.media].kind}; artifacts are slides, screenshots or images` })
  })
  ;(spec.formats?.video?.script ?? []).forEach((s, i) => need(MD, s.media, `formats.video.script[${i}].media`, 'media'))
  const presenter = spec.formats?.video?.presenter
  if (presenter) {
    need(MD, presenter.media, 'formats.video.presenter.media', 'media')
    const pm = MD[presenter.media]
    if (pm && !['video-clip', 'audio'].includes(pm.kind)) errors.push({ path: 'formats.video.presenter.media', message: `media '${pm.id}' is a ${pm.kind}; a presenter take is a video-clip or audio` })
  }
  ;(spec.media ?? []).forEach((m, i) => {
    if (m.kind === 'slide' && (!m.slide || !/\.pptx$/i.test(m.path))) errors.push({ path: `media[${i}]`, message: `slide media '${m.id}' needs a .pptx path and a slide number` })
    if (m.kind !== 'slide' && m.slide) errors.push({ path: `media[${i}]`, message: `'slide' applies only to kind slide (media '${m.id}' is a ${m.kind})` })
  })

  for (const { path, value } of strings(spec)) {
    for (const m of value.matchAll(PLACEHOLDER_RE)) if (!M[m[1]]) errors.push({ path, message: `placeholder {{${m[1]}}} names no metric` })
  }
  return errors
}

/** Display form of a metric for a tier, or null when the metric is not usable in that tier. */
export function metricDisplay(m, tier) {
  if (tier === 'external') return m.external.allowed && !m.is_cost ? (m.external.display ?? m.display) : null
  return m.display
}

/** Replace {{metric}} placeholders for a tier. Throws when an external placeholder has no allowed form or fallback. */
export function fillPlaceholders(text, spec, tier, where = '') {
  if (typeof text !== 'string') return text
  const M = byId(spec.metrics)
  return text.replace(PLACEHOLDER_RE, (_, id, offset, str) => {
    const m = M[id]
    if (!m) throw new Error(`${where}: placeholder {{${id}}} names no metric`)
    let out = metricDisplay(m, tier) ?? m.external.fallback
    if (out == null) throw new Error(`${where}: {{${id}}} is not allowed externally and has no external.fallback`)
    if (/(^\s*|[.!?:]\s+)$/.test(str.slice(0, offset))) out = out[0].toUpperCase() + out.slice(1)
    return out
  })
}

const resolvePath = (dir, p) => (p ? (isAbsolute(p) ? p : join(dir, p)) : p)

const LIKENESS = ['photo', 'video-clip', 'audio']

/** Entities whose names must not appear in a tier's outputs (external only; contacts cleared for external stay). */
export function leakEntities(spec, tier) {
  if (tier !== 'external') return []
  const cleared = new Set((spec.contacts ?? []).filter((c) => (c.tiers ?? []).includes('external')).map((c) => c.name.toLowerCase()))
  return (spec.entities ?? []).filter((e) => e.external !== e.match && !cleared.has(e.match.toLowerCase()))
}
/**
 * Why a media item stays out of a tier, or null when it may appear. A person's likeness (photo, clip, voice) needs
 * consent granted for external use, other media a stated consent, and a clip that voices a quote is only as cleared
 * as that quote. Declined media appears nowhere.
 */
export function mediaBlock(m, tier, quotesById) {
  if (!m.tiers.includes(tier)) return `not tagged for ${tier}`
  if (m.consent === 'declined') return 'consent declined'
  const said = quotesById[m.clip?.quote]
  if (said && !quoteShown(said)) return `it voices quote '${said.id}', a ${said.purpose ?? 'purpose-less'} quote (only impact and learning quotes appear)`
  if (tier !== 'external') return null
  if (LIKENESS.includes(m.kind) && m.consent !== 'granted') return `a person's ${m.kind} needs consent: granted for external use`
  if (!['granted', 'not-needed'].includes(m.consent)) return 'external use needs consent: granted or not-needed'
  const voiced = quotesById[m.clip?.quote]
  if (voiced && voiced.consent.external !== 'granted') return `it voices quote '${voiced.id}', which has no external consent`
  return null
}

/**
 * The renderer contract: everything a format needs, already resolved for one tier.
 * External views carry no internal-only metrics, cost figures, unconsented quotes or media, and every entity
 * (people, teams, codenames) is replaced by its external wording. A variant (spec.variants) reframes the approved
 * story for an audience: its headline, summary, hook, lesson and lead metrics replace the base ones, and nothing else.
 */
export function viewFor(loaded, tier, { variant = null } = {}) {
  if (!TIERS.includes(tier)) throw new Error(`unknown tier '${tier}'`)
  const { spec, dir, file } = loaded
  const V = variant ? spec.variants?.[variant] : null
  if (variant && !V) throw new Error(`unknown variant '${variant}' (story variants: ${Object.keys(spec.variants ?? {}).join(', ') || 'none'})`)
  const ext = tier === 'external'
  const rules = ext ? entityRules(spec.entities) : []
  const T = (s, where) => (typeof s === 'string' ? applyEntities(fillPlaceholders(s, spec, tier, where), rules) : s)
  const inTier = (s) => typeof s === 'string' || (s.tiers ?? TIERS).includes(tier)
  // Paragraph and bullet items may be { text, tiers } to keep a line in some tiers only.
  const TA = (arr, where) => (arr ?? []).filter(inTier).map((s, i) => T(typeof s === 'string' ? s : s.text, `${where}[${i}]`))
  // On-screen forms for video: a bullet's `screen` short form, else its text (kept aligned with TA's filtering).
  const TS = (arr, where) => (arr ?? []).filter(inTier).map((s, i) => T(typeof s === 'string' ? s : s.screen ?? s.text, `${where}[${i}].screen`))
  // A tierText value, or a list of them where the first one for the tier wins; null when none applies.
  const T1 = (v, where) => {
    const pick = (Array.isArray(v) ? v : v == null ? [] : [v]).find(inTier)
    return pick == null ? null : T(typeof pick === 'string' ? pick : pick.text, where) || null
  }

  // External metrics expose only the approved display and label: exact values and before/after points stay internal.
  const SRC = byId(spec.sources)
  const metricView = (m) => ({
    id: m.id,
    display: metricDisplay(m, tier),
    label: T(ext ? (m.external.label ?? m.label) : m.label, `metrics.${m.id}.label`),
    value: ext ? null : m.value ?? null,
    kind: m.kind,
    direction: m.direction ?? null,
    scope: T(m.scope ?? '', `metrics.${m.id}.scope`) || null,
    asOf: m.as_of ?? null,
    confidence: m.confidence,
    baseline: ext ? null : m.baseline ?? null,
    after: ext ? null : m.after ?? null,
    isCost: !!m.is_cost,
    sourceNote: ext ? null : [SRC[m.source.ref]?.title, m.source.locator, m.as_of && `as of ${m.as_of}`].filter(Boolean).join(', '),
    sourceTitle: ext ? null : SRC[m.source.ref]?.title ?? null,
  })
  const metrics = spec.metrics.filter((m) => metricDisplay(m, tier) != null).map(metricView)
  const M = byId(metrics)
  // A change metric whose before and after figures are metrics of their own (84 days and ~22 days for a 73% faster
  // response): the video can draw them as a comparison, and a sentence that says both has stated the change. Pairs
  // are found on the spec values but carry ids only, so they are tier-safe.
  const unitOf = (d) => String(d ?? '').replace(/^[^\d]*[\d.,]+\s*/, '').trim().toLowerCase()
  for (const m of spec.metrics) {
    if (!M[m.id] || m.baseline?.value == null || m.after?.value == null) continue
    const match = (p) => spec.metrics.find((x) => x.id !== m.id && M[x.id] && x.value === p.value && unitOf(x.display) === unitOf(p.display))
    const before = match(m.baseline)
    const after = match(m.after)
    if (before && after && before.id !== after.id) M[m.id].pair = { before: before.id, after: after.id }
  }

  const quoteOk = (q) => quoteShown(q) && (ext ? q.consent.external === 'granted' : q.consent.internal !== 'declined')
  const quoteView = (q) => ({
    id: q.id,
    text: T(q.text, `quotes.${q.id}`),
    name: ext ? null : q.speaker.name,
    role: T(q.speaker.role ?? '', `quotes.${q.id}.role`) || null,
    attribution: ext
      ? (q.external_attribution ?? T([q.speaker.role, q.speaker.org].filter(Boolean).join(', '), `quotes.${q.id}`)) || 'Microsoft'
      : [q.speaker.name, q.speaker.role].filter(Boolean).join(', '),
    purpose: q.purpose,
    pending: q.consent.internal === 'pending',
    use: q.use ?? [],
  })
  const quotes = (spec.quotes ?? []).filter(quoteOk).map(quoteView)
  const Q = byId(quotes)
  const pick = (id, use, exclude) => (id && Q[id]) || quotes.find((q) => q.use.includes(use) && q.id !== exclude) || null
  const opening = pick(spec.story.quotes?.opening, 'opening', null)
  const closing = pick(spec.story.quotes?.closing, 'closing', opening?.id)
  // The video carries one quote, after the results: an impact quote first, then a learning quote; among equals the
  // opening, the closing, then any quote tagged for video.
  const rank = (q) => (q.purpose === 'impact' ? 0 : 1)
  const video = [opening, closing, ...quotes.filter((q) => q.use.includes('video'))].filter(Boolean).sort((a, b) => rank(a) - rank(b))[0] ?? null

  const SPEC_Q = byId(spec.quotes ?? [])
  const media = (spec.media ?? []).filter((m) => !mediaBlock(m, tier, SPEC_Q)).map((m) => ({
    id: m.id, kind: m.kind, path: resolvePath(dir, m.path), slide: m.slide ?? null, caption: T(m.caption ?? '', `media.${m.id}`) || null,
    alt: T(m.alt ?? m.caption ?? '', `media.${m.id}.alt`) || null, credit: T(m.credit ?? '', `media.${m.id}.credit`) || null,
    // A transcript given as free text (not a quote id) is genericized like any other line.
    clip: m.clip ? { ...m.clip, ...(m.clip.quote && !SPEC_Q[m.clip.quote] ? { quote: T(m.clip.quote, `media.${m.id}.clip`) } : {}) } : null,
  }))
  const MD = byId(media)

  const s = spec.story
  const section = (obj, fallbackHeading) => (obj ? { heading: T(obj.heading ?? fallbackHeading, 'heading') } : null)
  // Metrics a beat's text references, in order, limited to the tier (used for stat callouts).
  const referenced = (...texts) => {
    const ids = []
    for (const t of strings(texts)) for (const m of t.value.matchAll(PLACEHOLDER_RE)) if (!ids.includes(m[1])) ids.push(m[1])
    return ids.map((id) => M[id]).filter(Boolean)
  }
  const audiences = Object.fromEntries(Object.entries(spec.audiences ?? {}).map(([k, a]) => [k, { angle: T(a.angle, `audiences.${k}`), ask: T(a.ask ?? '', `audiences.${k}.ask`) || null }]))

  const allowedTexts = []
  for (const m of spec.metrics) {
    if (metricDisplay(m, tier) == null) continue
    const label = ext ? (m.external.label ?? m.label) : m.label
    allowedTexts.push(metricDisplay(m, tier), label, m.scope ?? '')
    if (!ext) {
      allowedTexts.push(String(m.value ?? ''), m.as_of ?? '')
      // The approved external forms round the same sourced figure, so internal outputs may use them too (one camera
      // take in external-safe wording serves both tiers).
      allowedTexts.push(m.external.display ?? '', m.external.label ?? '', m.external.fallback ?? '')
      for (const p of [m.baseline, m.after]) if (p) allowedTexts.push(p.display ?? '', String(p.value ?? ''), p.as_of ?? '')
      // Internal speaker notes cite sources; their slide numbers and dates are bookkeeping, not claims.
      allowedTexts.push(SRC[m.source.ref]?.title ?? '', m.source.locator ?? '')
    }
  }
  for (const n of spec.allowed_numbers ?? []) if (!ext || n.external !== false) allowedTexts.push(String(n.value))
  const year = new Date().getFullYear()
  allowedTexts.push(String(year), spec.meta.period?.start ?? '', spec.meta.period?.end ?? '')
  const allowedNumbers = numberSet(allowedTexts)
  for (const m of spec.metrics) if (ext && metricDisplay(m, tier) == null && m.external.fallback) for (const n of numberSet([m.external.fallback])) allowedNumbers.add(n)

  const fmt = spec.formats ?? {}
  const P = fmt.video?.presenter
  const presenter = P && MD[P.media] ? { media: MD[P.media], name: ext ? null : P.name ?? null, role: T(P.role ?? '', 'formats.video.presenter.role') || null } : null
  const heroIds = V?.lead_metrics ?? s.results.hero_metrics
  const vw = variant ? `variants.${variant}` : null
  // Internal outputs are drafts until the engagement owner approves the story's facts (Gate A); external outputs until
  // the external approver signs off as well (Gate C).
  const baseline = baselineState(spec)
  return {
    tier,
    variant: variant ?? null,
    audience: V?.audience ?? null,
    baseline,
    draft: ext ? spec.approvals?.status !== 'approved' : baseline !== 'approved',
    marker: ext ? (spec.approvals?.status !== 'approved' ? LABELS.draftExternal : null) : baseline !== 'approved' ? LABELS.draftOwner : null,
    storyFile: file,
    storyDir: dir,
    slug: spec.meta.slug,
    label: T(spec.meta.label ?? LABELS.successStory, 'meta.label'),
    title: T(spec.meta.title, 'meta.title'),
    headline: T(V?.headline ?? spec.meta.headline, V?.headline ? `${vw}.headline` : 'meta.headline'),
    summary: T(V?.summary ?? spec.meta.summary, V?.summary ? `${vw}.summary` : 'meta.summary'),
    team: T(spec.meta.team, 'meta.team'),
    period: spec.meta.period ?? null,
    challenge: { ...section(s.challenge, LABELS.challenge), summary: TA(s.challenge.summary, 'story.challenge.summary'), points: TA(s.challenge.points, 'story.challenge.points'), screenPoints: TS(s.challenge.points, 'story.challenge.points'), metrics: referenced(s.challenge.summary, s.challenge.points) },
    before: s.before ? { ...section(s.before, LABELS.before), points: TA(s.before.points, 'story.before.points'), screenPoints: TS(s.before.points, 'story.before.points') } : null,
    approach: {
      ...section(s.approach, LABELS.approach),
      summary: TA(s.approach.summary, 'story.approach.summary'),
      methods: s.approach.methods.map((m, i) => ({ method: m.method, name: methodInfo(m.method).name, verb: methodInfo(m.method).verb, text: T(m.text, `story.approach.methods[${i}]`) })),
    },
    unlocks: s.unlocks ? { ...section(s.unlocks, LABELS.unlocks), items: s.unlocks.items.map((u, i) => ({ title: T(u.title, `story.unlocks[${i}]`), text: T(u.text, `story.unlocks[${i}]`), screen: T(u.screen ?? '', `story.unlocks[${i}].screen`) || null, kind: u.kind ?? null })) } : null,
    results: {
      ...section(s.results, LABELS.results),
      summary: TA(s.results.summary, 'story.results.summary'),
      hero: heroIds.map((id) => M[id]).filter(Boolean),
      heroDropped: heroIds.filter((id) => !M[id]),
      accomplished: TA(s.results.accomplished, 'story.results.accomplished'),
      screenAccomplished: TS(s.results.accomplished, 'story.results.accomplished'),
      changePoints: TA(s.results.change_points, 'story.results.change_points'),
    },
    powerOfCi: s.power_of_ci ? { heading: T(s.power_of_ci.heading ?? LABELS.powerOfCi, 'power'), items: s.power_of_ci.items.map((p, i) => ({ lead: T(p.lead, `power[${i}]`), text: T(p.text, `power[${i}]`), screen: T(p.screen ?? '', `power[${i}].screen`) || null, pillar: pillarInfo(p.pillar) })) } : null,
    lesson: T1(V?.lesson ?? s.lesson, V?.lesson ? `${vw}.lesson` : 'story.lesson'),
    next: T(s.next ?? '', 'story.next') || null,
    // Before and now pairs for the video's Before | Now board (optional; the video derives pairs without them).
    changes: (s.changes ?? []).filter(inTier).map((c, i) => ({ before: T(c.before, `story.changes[${i}].before`), now: T(c.now, `story.changes[${i}].now`) })),
    quotes: { opening, closing, video, all: quotes },
    audiences,
    metrics,
    media: { list: media, byId: MD },
    quotePhoto: MD[fmt.one_pager?.quote_photo] ?? null,
    backQuote: Q[fmt.one_pager?.back_quote] ?? closing,
    challengeVisual: MD[fmt.deck?.challenge_visual] ?? null,
    // A presenter take: external shows the role only, and a take without external consent leaves the external video
    // narrated (the media is not in the external view).
    presenter,
    // Names that must not appear in this tier's output, for text the spec does not control (a presenter's speech,
    // clip transcripts): entity matches still meant to be replaced, less contacts cleared for the tier.
    leakEntities: ext ? leakEntities(spec, tier) : [],
    // External outputs name a cleared contact and role only; the presenter shares contact details directly.
    contacts: (spec.contacts ?? []).filter((c) => (c.tiers ?? ['internal']).includes(tier)).map((c) => ({ name: c.name, role: c.role, email: ext ? null : c.email ?? null })),
    formats: {
      // hook and presenter are resolved for the tier here; renderers never read them from the raw spec. Speed is left
      // unset unless the story sets it, so the pace profile's narration speed applies (video/script.mjs PACES).
      video: { cut: 'exec-2min', voice: 'af_heart', pronunciations: {}, clips: [], ...(fmt.video ?? {}), script: (fmt.video?.script ?? []).map((sc, i) => ({ ...sc, lines: TA(sc.lines, `formats.video.script[${i}]`) })), hook: T1(V?.hook ?? fmt.video?.hook, V?.hook ? `${vw}.hook` : 'formats.video.hook'), presenter,
        artifacts: (fmt.video?.artifacts ?? []).filter((x) => MD[x.media]).map((x) => ({ media: MD[x.media], scene: x.scene })) },
      // The one-slide case study is its own format (slide), built for both tiers (sprint review, December 2026); the
      // deck format is the story deck.
      deck: { ...(fmt.deck ?? {}) },
      slide: { ...(fmt.slide ?? {}) },
      onePager: { ...(fmt.one_pager ?? {}), accentHeading: T(fmt.one_pager?.accent_heading ?? '', 'formats.one_pager.accent_heading') || null },
      email: { variants: ['cvp-fyi', 'ebc-followup'], ...(fmt.email ?? {}) },
    },
    allowedNumbers,
    year,
  }
}
