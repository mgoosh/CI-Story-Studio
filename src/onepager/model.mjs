// One-pager content model: which view fields fill which part of the CI format, with fallbacks for optional parts.
import { existsSync } from 'node:fs'
import { LABELS, copyright } from '../lib/brand.mjs'
import { distinctKinds } from './icons.mjs'

export const ACCOMPLISHED_HEADING = 'What we\u2019ve already accomplished'
// The format sets the band heading on four short lines.
const POWER_LINES = ['The Power of CI', 'to Transform', 'the Way', 'We Work']

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const AUDIENCE_HEADINGS = { ebc: 'What it means for you', frontier: 'What it means for your AI transformation', cvp: 'What it means for your organization' }

/**
 * Map a resolved view to the one-pager model. Returns { model, notes }. `audience` (ebc, frontier, cvp) picks the
 * angle that fills the front-page quote slot when the tier has no cleared opening quote.
 */
export function buildModel(view, { audience = view.tier === 'external' ? 'ebc' : 'cvp' } = {}) {
  const notes = []
  const r = view.results
  const metrics = r.hero.slice(0, 3).map((m) => ({ id: m.id, value: m.display, label: cap(m.label) }))
  if (r.heroDropped?.length) notes.push(`Hero metric(s) ${r.heroDropped.join(', ')} are not available in the ${view.tier} tier and were left out.`)
  if (!metrics.length) notes.push('No hero metric in this tier: the front-page metric stack is empty (the CI format expects 2-3).')
  else if (metrics.length === 1) notes.push('Only one hero metric in this tier (the CI format expects 2-3).')

  const opening = view.quotes.opening
  let quote = opening ? { id: opening.id, text: opening.text, attribution: opening.attribution, field: `quotes.${opening.id}.text` } : null
  let photo = null
  if (quote && view.quotePhoto?.path) {
    if (existsSync(view.quotePhoto.path)) photo = { path: view.quotePhoto.path, alt: view.quotePhoto.alt ?? '' }
    else notes.push(`Quote photo not found (${view.quotePhoto.path}): the quote runs without it.`)
  }
  const angle = view.audiences?.[audience]
  if (!quote && angle?.angle) {
    // No cleared quote: the slot carries the audience beat instead, without quotation marks.
    quote = { id: `audience-${audience}`, callout: true, heading: AUDIENCE_HEADINGS[audience] ?? 'What it means for you', text: angle.angle, attribution: angle.ask ?? '', field: `audiences.${audience}.angle` }
    notes.push(`No opening quote in this tier: the quote slot shows the ${audience} audience angle.`)
  } else if (!quote) notes.push('No opening quote in this tier: the front columns run to the bottom of the page.')

  const accent = view.formats?.onePager?.accentHeading
  const accomplished = r.accomplished.length ? r.accomplished : r.changePoints?.length ? r.changePoints : r.summary
  const card = {
    title: view.headline,
    titleField: 'meta.headline',
    before: view.before?.points?.length ? { heading: view.before.heading, points: view.before.points } : null,
    // accent_heading is the format's accent-colored card heading ("What we've already accomplished").
    accomplished: accomplished?.length ? { heading: accent || ACCOMPLISHED_HEADING, points: accomplished } : null,
  }
  if (!card.before) notes.push('No story.before: the back card shows results only.')

  const methods = view.approach.methods.map((m) => ({ title: m.name, text: m.text, icon: m.method }))
  const unlockItems = view.unlocks?.items?.slice(0, 3) ?? []
  const unlockIcons = distinctKinds(unlockItems.map((u) => u.kind ?? 'process'))
  const unlocks = unlockItems.length
    ? { heading: view.unlocks.heading, field: 'story.unlocks.items', items: unlockItems.map((u, i) => ({ title: u.title, text: u.text, icon: unlockIcons[i] })) }
    : { heading: view.approach.heading, field: 'story.approach.methods', items: methods.slice(0, 4), fromMethods: true }
  if (unlocks.fromMethods) notes.push('No story.unlocks: the back page lists the CI methods under the approach heading instead.')

  let power = null
  if (view.powerOfCi?.items?.length) {
    power = { heading: view.powerOfCi.heading, headingField: 'story.power_of_ci.heading', items: view.powerOfCi.items.map(({ lead, text }) => ({ lead, text })), field: 'story.power_of_ci.items', numbered: true }
  } else if (!unlocks.fromMethods) {
    power = { heading: LABELS.powerOfCi, headingField: 'labels.powerOfCi', items: methods.map((m) => ({ lead: `${m.title}.`, text: m.text })), field: 'story.approach.methods', numbered: true }
    notes.push('No story.power_of_ci: the navy band lists the CI methods; add 2-3 lessons for the full CI format.')
  } else {
    const lines = [...(r.summary ?? []), view.next].filter(Boolean)
    if (lines.length) {
      power = { heading: r.heading ?? LABELS.results, headingField: 'story.results.heading', items: lines.map((text) => ({ lead: null, text })), field: 'story.results.summary / story.next', numbered: false }
      notes.push('No story.power_of_ci and no story.unlocks: the navy band shows the results summary instead of CI lessons.')
    } else {
      notes.push('No story.power_of_ci, story.unlocks or results summary: the navy band carries only the closing quote, if any.')
    }
  }
  if (power) power.lines = power.heading === LABELS.powerOfCi ? POWER_LINES : null

  const bq = view.backQuote && view.backQuote.id !== opening?.id ? view.backQuote : null
  const backQuote = bq ? { id: bq.id, text: bq.text, attribution: bq.attribution, field: `quotes.${bq.id}.text` } : null

  return {
    notes,
    model: {
      tier: view.tier,
      marker: view.marker ?? null,
      label: view.label,
      title: view.title,
      summary: view.summary,
      metrics,
      challenge: { heading: view.challenge.heading, paragraphs: view.challenge.summary },
      approach: { heading: view.approach.heading, paragraphs: view.approach.summary },
      quote,
      photo,
      card,
      unlocks,
      power,
      backQuote,
      lesson: view.lesson ? { heading: 'The CI lesson', text: view.lesson, field: 'story.lesson' } : null,
      copyright: copyright(view.year),
    },
  }
}
