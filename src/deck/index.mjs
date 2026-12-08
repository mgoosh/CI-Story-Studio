// Deck formats, built through PPTX Builder from the tier view: the one-slide case study (the slide format, slideData)
// and the 5-8 slide CI-format story deck with speaker notes (the deck format, storyDeckData).
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asset, C as BC, LABELS, hex, slideColors } from '../lib/brand.mjs'
import { capFirst, estimateWidth, fitPt, overlap, sentences, textHeight } from '../lib/fit.mjs'
import { PPT_BUILDER, ROOT } from '../lib/paths.mjs'
import { strings } from '../lib/spec.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const METHOD_ICONS = { gemba: 'footprints', vsm: 'workflow', bowler: 'target', kaizen: 'users', 'problem-solving': 'search', 'impact-effort': 'grid-2x2', experiment: 'flask-conical', sustainment: 'repeat', 'ai-prototyping': 'bot' }
export const UNLOCK_ICONS = { ai: 'bot', automation: 'sparkles', policy: 'shield-check', process: 'workflow', decision: 'scale', tooling: 'wrench' }
const ICON_ALTERNATES = { 'shield-check': ['key-round', 'share-2', 'badge-check'], bot: ['sparkles', 'scan-search'], workflow: ['route', 'git-branch'], sparkles: ['rocket', 'gauge'], scale: ['target', 'list-checks'], wrench: ['gauge', 'rocket'] }
const BEFORE_ICONS = ['route', 'circle-alert', 'hourglass', 'repeat']
const AUDIENCE_HEADINGS = { ebc: 'What it means for your organization', frontier: 'What it means for your AI transformation', cvp: 'What it means for your organization' }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-06" or "2026-06-30" as "Jun 2026"; anything else unchanged. */
const monthYear = (s) => { const m = String(s ?? '').match(/^(\d{4})-(\d{2})/); return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : s }

/** One icon per item, swapping in an alternate when two items of the same kind would repeat an icon. */
function distinctIcons(names) {
  const used = new Set()
  return names.map((n) => {
    const pick = [n, ...(ICON_ALTERNATES[n] ?? [])].find((c) => !used.has(c)) ?? n
    used.add(pick)
    return pick
  })
}

const quoteMark = (t) => `\u201C${t}\u201D`
// Keys in the deck data that hold text shown on a slide (everything else is layout, style or ids).
const VISIBLE = /(^|\.)variables\.[^.]+$|\.(text|title|context|body|label|value|attribution|lead|angle|ask|heading|next|nextHeading|trend|footer|accomplishedHeading|discuss)$|\.(points|contacts|accomplished)\[\d+\]$/

/**
 * The one-slide case study (sprint review, December 2026: keep a slide that drops into EBC and Frontier Co. decks, but
 * not the text-heavy kind). It reads left to right in three parts, the challenge, what we did and the impact, with
 * big numbers, the CI method path instead of paragraphs, one real artifact when one fits, and the CI lesson as a band.
 * Every box is sized up front (PowerPoint never shrinks text written by scripts). `artifacts` are the candidates from
 * slideArtifacts with their exported picture ({ media, column, png, size }); the first that has room is shown.
 */
export function slideData(view, { artifacts = [] } = {}) {
  const L = 0.64
  const W = 12.05
  const gap = 0.35
  const colW = (W - 2 * gap) / 3
  const x = [0, 1, 2].map((i) => L + i * (colW + gap))
  const bottom = 6.02
  const title = view.headline
  const titlePt = fitPt(title, { w: W, h: 0.9, pt: 30, min: 22, em: 0.55, leading: 1.1 })
  // A one-line headline gives the three parts more room.
  const top = Math.max(1.5, 0.76 + textHeight(title, { w: W, pt: titlePt, em: 0.55, leading: 1.1 }) + 0.3)
  const body = top + 0.66
  const MIN_ART = 1.15

  // 1. The challenge: one sentence of context and the figure that frames the problem (one the sentence does not say).
  const context = sentences(view.challenge.summary[0] ?? view.challenge.points[0] ?? '', 1)
  const contextPt = fitPt(context, { w: colW, h: 1.1, pt: 15, min: 12 })
  const contextH = Math.min(1.1, textHeight(context, { w: colW, pt: contextPt }) + 0.08)
  const heroIds = new Set(view.results.hero.map((m) => m.id))
  const stat = view.challenge.metrics.find((m) => !heroIds.has(m.id) && !context.includes(m.display)) ?? null
  let y1 = body + contextH + 0.15
  let statData = null
  if (stat) {
    const label = capFirst(stat.label)
    const valueW = Math.min(1.75, Math.max(0.9, estimateWidth(stat.display, 30) + 0.3))
    const box = { x: x[0], y: y1, w: colW, h: 0.95 }
    statData = { value: stat.display, valuePt: fitPt(stat.display, { w: valueW, h: 0.7, pt: 30, min: 22, em: 0.6 }), valueW, label, labelPt: fitPt(label, { w: colW - valueW - 0.45, h: 0.8, pt: 12.5, min: 10 }), box }
    y1 += box.h + 0.15
  }

  // One real artifact from the work, under the part it shows, scaled to fit without cropping: the first candidate with
  // room to be seen (under the challenge after the stat, or under the first three methods).
  const METHOD_ROW = 0.62
  const room = (column) => (column === 'approach' ? bottom - (body + 3 * METHOD_ROW + 0.1) : bottom - y1) - 0.34
  const art = artifacts.filter((a) => a?.png).find((a) => room(a.column) >= MIN_ART) ?? null
  let artData = null
  if (art) {
    const col = art.column === 'approach' ? 1 : 0
    const y = col === 1 ? body + 3 * METHOD_ROW + 0.1 : y1
    const ratio = art.size ? art.size.w / art.size.h : 16 / 9
    const w = Math.min(colW, room(art.column) * ratio)
    const h = w / ratio
    const caption = art.media.caption ?? null
    artData = { id: art.media.id, path: art.png, x: x[col], y, w, h, tag: LABELS_LOCAL.artifact, footY: y + h + 0.07, caption, captionPt: caption ? fitPt(caption, { w: colW - 1.15, h: 0.26, pt: 9, min: 7.5 }) : null }
  }

  // 2. What we did: the CI methods as a path of badges, each with one short line.
  const methods = view.approach.methods.slice(0, artData && art.column === 'approach' ? 3 : 4)
  const methodRow = artData && art.column === 'approach' ? METHOD_ROW : Math.min(0.84, (bottom - body) / Math.max(1, methods.length))
  const methodPt = Math.min(...methods.map((m) => fitPt(m.text, { w: colW - 0.62, h: methodRow - 0.3, pt: 12, min: 10 })))
  const methodData = methods.map((m, i) => ({ icon: METHOD_ICONS[m.method] ?? 'sparkles', name: m.name, text: m.text, y: body + i * methodRow }))

  // Without an artifact under the challenge, up to two challenge points fill that column (none the context or the
  // stat already says).
  let pointsData = null
  if (!artData || art.column !== 'challenge') {
    const pts = view.challenge.points.filter((p) => overlap(p, context) < 0.6 && !(stat && p.includes(stat.display))).slice(0, 2)
    const h = bottom - y1 - 0.05
    if (pts.length && h >= 0.6) pointsData = { items: pts, y: y1, h, pt: fitPt(pts.join('\n'), { w: colW - 0.3, h, pt: 13, min: 10.5, indent: 0.3, paraGap: 0.45 }) }
  }

  // 3. The impact: two hero numbers and what changed.
  const hero = view.results.hero.slice(0, 2)
  const cardH = 1.24
  const heroData = hero.map((m, i) => {
    const label = capFirst(m.label)
    return { value: m.display, valuePt: fitPt(m.display, { w: colW - 0.5, h: 0.62, pt: 38, min: 26, em: 0.6 }), label, labelPt: fitPt(label, { w: colW - 0.5, h: 0.46, pt: 12.5, min: 10 }), y: body + i * (cardH + 0.16) }
  })
  const change = view.results.changePoints[0] ?? view.results.accomplished[0] ?? null
  const changeY = body + hero.length * (cardH + 0.16) + 0.05
  const changeData = change ? { heading: 'What changed', text: change, y: changeY, pt: fitPt(change, { w: colW, h: Math.max(0.4, bottom - changeY - 0.3), pt: 13, min: 10.5 }) } : null

  const lesson = view.lesson ? { label: 'The CI lesson', text: view.lesson, pt: fitPt(view.lesson, { w: W - 2.05, h: 0.52, pt: 14, min: 10.5, em: 0.53, leading: 1.1 }) } : null
  return {
    eyebrow: `${LABELS.customerZero} | ${view.label}`.toUpperCase(),
    title, titlePt,
    columns: { x, w: colW, top, headings: ['The challenge', 'What we did', 'The impact'] },
    context: { text: context, pt: contextPt, y: body, h: contextH },
    stat: statData,
    points: pointsData,
    methods: { rows: methodData, pt: methodPt, row: methodRow },
    artifact: artData,
    hero: { items: heroData, cardH },
    change: changeData,
    lesson,
    marker: view.marker,
  }
}

const LABELS_LOCAL = { artifact: 'From the work' }

/**
 * Real artifacts a case slide may show, in order, as { media, column }: formats.slide.artifact alone when set (under
 * artifact_column), else the deck's challenge visual and then the video's artifacts in scene order, each under the
 * part it shows. Only media the tier may show is in the view, so internal-only artifacts never reach the external slide.
 */
export function slideArtifacts(view) {
  const s = view.formats.slide ?? {}
  if (s.artifact === false) return []
  if (s.artifact) return view.media.byId[s.artifact] ? [{ media: view.media.byId[s.artifact], column: s.artifact_column ?? 'challenge' }] : []
  const order = ['challenge', 'before', 'approach', 'unlocks', 'results', 'power']
  const out = view.challengeVisual ? [{ media: view.challengeVisual, column: 'challenge' }] : []
  for (const a of [...(view.formats.video.artifacts ?? [])].sort((p, q) => order.indexOf(p.scene) - order.indexOf(q.scene))) {
    if (!out.some((o) => o.media.id === a.media.id)) out.push({ media: a.media, column: ['challenge', 'before'].includes(a.scene) ? 'challenge' : 'approach' })
  }
  return out
}

/** Every string the case slide shows, for the vetting gate. */
export function slideTexts(d) {
  return [
    ['eyebrow', d.eyebrow], ['title', d.title], ...d.columns.headings.map((h, i) => [`heading[${i}]`, h]), ['context', d.context.text],
    ...(d.stat ? [['stat.value', d.stat.value], ['stat.label', d.stat.label]] : []),
    ...(d.points?.items ?? []).map((p, i) => [`points[${i}]`, p]),
    ...d.methods.rows.flatMap((m, i) => [[`methods[${i}].name`, m.name], [`methods[${i}].text`, m.text]]),
    ...(d.artifact ? [['artifact.tag', d.artifact.tag], ...(d.artifact.caption ? [['artifact.caption', d.artifact.caption]] : [])] : []),
    ...d.hero.items.flatMap((m, i) => [[`hero[${i}].value`, m.value], [`hero[${i}].label`, m.label]]),
    ...(d.change ? [['change.heading', d.change.heading], ['change.text', d.change.text]] : []),
    ...(d.lesson ? [['lesson.label', d.lesson.label], ['lesson.text', d.lesson.text]] : []),
    ...(d.marker ? [['marker', d.marker]] : []),
  ].map(([where, text]) => ({ where: `case-slide:${where}`, text }))
}

// PowerPoint spaces lines at the line-spacing multiple times Segoe UI's single spacing (about 1.2 times the size), and
// the box width must be the text box the slide draws, or the attribution below lands on the quote's last lines.
function quoteFor(q, box, base, lineSpacing = 1.15) {
  if (!q) return null
  const leading = lineSpacing * 1.2
  const pt = fitPt(quoteMark(q.text), { ...box, pt: base, min: base - 6, em: 0.54, leading })
  return { text: q.text, attribution: q.attribution, pt, height: Math.min(box.h, textHeight(quoteMark(q.text), { w: box.w, pt, em: 0.54, leading }) + 0.1) }
}

/** The 5-8 slide story deck: one slide per CI-format beat the view has content for. */
export function storyDeckData(view, audience) {
  const slides = []
  const titleLines = fitPt(view.title, { w: 9.4, h: 1.7, pt: 40, min: 28, em: 0.55 })
  slides.push({
    kind: 'cover',
    variables: { 'templates-colors': view.title },
    overrides: [
      { op: 'move', target: 'templates-colors', x: 0.64, y: 2.45 },
      { op: 'resize', target: 'templates-colors', w: 9.6, h: 1.8 },
      { op: 'styleText', target: 'templates-colors', fontSize: titleLines, color: hex(BC.burgundy) },
      { op: 'addText', id: 'cover-label', text: view.label, x: 0.64, y: 1.85, w: 8, h: 0.45, style: { fontFace: 'Segoe UI Semibold', fontSize: 16, color: hex(BC.ink), margin: 0 } },
      { op: 'addText', id: 'cover-summary', text: view.summary, x: 0.64, y: 4.45, w: 8.6, h: 1.0, style: { fontFace: 'Segoe UI', fontSize: fitPt(view.summary, { w: 8.5, h: 0.95, pt: 18, min: 14 }), color: hex(BC.ink), margin: 0 } },
      ...(view.marker ? [{ op: 'addText', id: 'cover-marker', text: view.marker, x: 0.64, y: 6.6, w: 6, h: 0.35, style: { fontFace: 'Segoe UI Semibold', fontSize: 11, color: hex(BC.coral), margin: 0 } }] : []),
    ],
  })

  const ch = view.challenge
  const shown = ch.points.join(' ')
  const stats = ch.metrics.filter((m) => !shown.includes(m.display)).slice(0, 2)
  const statsFallback = stats.length ? stats : ch.metrics.slice(0, 2)
  const leftW = statsFallback.length ? 7.2 : 12.0
  // A paragraph that mostly repeats the bullets adds nothing on the slide (the notes still carry it).
  const body = ch.summary.slice(1).filter((p) => overlap(p, shown) < 0.6).join(' ')
  slides.push({
    kind: 'challenge', title: ch.heading, context: sentences(ch.summary[0], 1),
    points: ch.points, pointsPt: fitPt(ch.points.join('\n'), { w: leftW, h: 2.5, pt: 20, min: 14, indent: 0.3, paraGap: 0.55 }),
    body, bodyPt: fitPt(body, { w: leftW, h: 2.0, pt: 14, min: 11 }),
    stats: statsFallback.map((m) => ({ value: m.display, valuePt: fitPt(m.display, { w: 3.9, h: 0.9, pt: 44, min: 28, em: 0.56 }), label: capFirst(m.label), labelPt: fitPt(capFirst(m.label), { w: 3.8, h: 0.8, pt: 14, min: 11 }) })),
  })

  if (view.before) {
    const items = view.before.points.slice(0, 4).map((text, i) => ({ text, icon: BEFORE_ICONS[i % BEFORE_ICONS.length] }))
    const opening = view.quotes.opening
    const gridW = opening ? 7.55 : 12.05
    // Three items stack in one column next to a quote; four use a 2x2 grid.
    const cols = items.length === 4 || (!opening && items.length > 1) ? 2 : 1
    const rows = Math.ceil(items.length / cols)
    const cardW = (gridW - 0.25 * (cols - 1)) / cols
    const cardH = (4.75 - 0.25 * (rows - 1)) / rows
    slides.push({
      kind: 'before', title: view.before.heading, context: null, items, cols, gridW,
      itemPt: Math.min(...items.map((it) => fitPt(it.text, { w: cardW - 1.25, h: cardH - 0.45, pt: 16, min: 11 }))),
      quote: quoteFor(opening, { w: 3.75, h: 3.6 }, 20),
    })
  }

  const methods = view.approach.methods
  const cw = (12.05 - 0.3 * (methods.length - 1)) / methods.length
  const footer = view.approach.summary[1] ? sentences(view.approach.summary[1], 2) : null
  slides.push({
    kind: 'approach', title: view.approach.heading, context: sentences(view.approach.summary[0], 1),
    items: methods.map((m) => ({ icon: METHOD_ICONS[m.method] ?? 'sparkles', title: m.name, text: m.text })),
    titlePt: 18, textPt: Math.min(...methods.map((m) => fitPt(m.text, { w: cw - 0.6, h: (footer ? 3.6 : 4.75) - 2.05, pt: 16, min: 12 }))),
    footer, footerPt: footer ? fitPt(footer, { w: 11.4, h: 0.85, pt: 14, min: 11 }) : null,
  })

  if (view.unlocks) {
    const items = view.unlocks.items
    const uw = (12.05 - 0.3 * (items.length - 1)) / items.length
    const textPt = Math.min(...items.map((u) => fitPt(u.text, { w: uw - 0.6, h: 2.7, pt: 16, min: 12 })))
    const textH = Math.max(...items.map((u) => textHeight(u.text, { w: uw - 0.6, pt: textPt, leading: 1.25 })))
    const icons = distinctIcons(items.map((u) => UNLOCK_ICONS[u.kind] ?? 'sparkles'))
    slides.push({
      kind: 'unlocks', title: view.unlocks.heading, context: null,
      items: items.map((u, i) => ({ icon: icons[i], title: u.title, text: u.text })),
      titlePt: 18, textPt, footer: null, cardH: Math.min(4.75, Math.max(3.0, 2.3 + textH)),
    })
  }

  const hero = view.results.hero
  const mw = (12.05 - 0.3 * (hero.length - 1)) / hero.length
  slides.push({
    kind: 'results', title: view.headline, context: view.results.summary[0] ? sentences(view.results.summary[0], 1) : null,
    metrics: hero.map((m) => ({
      value: m.display, label: capFirst(m.label),
      trend: m.baseline?.display && m.after?.display ? `${m.baseline.display}${m.baseline.as_of ? ` (${monthYear(m.baseline.as_of)})` : ''} to ${m.after.display}${m.after.as_of ? ` (${monthYear(m.after.as_of)})` : ''}` : null,
    })),
    valuePt: Math.min(...hero.map((m) => fitPt(m.display, { w: mw - 0.6, h: 0.9, pt: 48, min: 32, em: 0.56 }))),
    labelPt: Math.min(...hero.map((m) => fitPt(capFirst(m.label), { w: mw - 0.6, h: 0.72, pt: 14, min: 11 }))),
    accomplishedHeading: view.formats.onePager.accentHeading ?? 'What we have accomplished',
    accomplished: view.results.accomplished.slice(0, 6),
    accomplishedPt: Math.min(14, ...view.results.accomplished.slice(0, 6).map((t) => fitPt(t, { w: 5.4, h: 0.64, pt: 14, min: 11 }))),
  })

  if (view.powerOfCi) {
    const items = view.powerOfCi.items
    const itemPt = Math.min(...items.map((it) => fitPt(`${it.lead} ${it.text}`, { w: 7.0, h: items.length >= 3 ? 1.25 : 1.8, pt: 16, min: 12 })))
    // Stack items by their own height so a short lesson does not leave a gap.
    let y = 0.8
    const placed = items.map((it) => {
      const h = textHeight(`${it.lead} ${it.text}`, { w: 7.0, pt: itemPt, leading: 1.25 })
      const at = { ...it, y, h: h + 0.1 }
      y += h + 0.45
      return at
    })
    const a = view.audiences[audience] ?? null
    slides.push({
      kind: 'power', title: view.powerOfCi.heading, items: placed, itemPt,
      audience: a ? { heading: AUDIENCE_HEADINGS[audience], angle: a.angle, ask: a.ask, pt: fitPt(a.angle, { w: 11.4, h: 0.55, pt: 14, min: 11 }) } : null,
    })
  }

  const closing = view.quotes.closing
  const ask = view.audiences[audience]?.ask ?? null
  if (closing || view.next || ask || view.lesson) {
    // With a lesson band on the slide, the quote and discussion prompt get less height so the next steps still fit
    // above the label.
    let lesson = null
    if (view.lesson) {
      const pt = fitPt(view.lesson, { w: 11.6, h: 0.62, pt: 20, min: 14, leading: 1.15 })
      lesson = { heading: 'The CI lesson', text: view.lesson, pt, h: 0.55 + textHeight(view.lesson, { w: 11.6, pt, leading: 1.15 }) }
    }
    const discuss = closing ? null : ask
    const discussPt = discuss ? fitPt(discuss, { w: 10.8, h: lesson ? 1.1 : 1.7, pt: 32, min: 22 }) : null
    slides.push({
      kind: 'close', quote: quoteFor(closing, { w: 10.8, h: lesson ? 1.35 : 2.4 }, 28, 1.1), nextHeading: "What's next", next: view.next,
      // Without a cleared quote the close becomes a discussion prompt for the practitioner-led conversation.
      discuss, discussPt, discussH: discuss ? Math.min(lesson ? 1.1 : 1.7, textHeight(discuss, { w: 10.8, pt: discussPt }) + 0.1) : null,
      lesson,
      contacts: view.contacts.map((c) => [c.name, c.role, c.email].filter(Boolean).join(', ')),
    })
  }
  return { slides }
}

/** Talk track per slide. Internal notes cite sources so presenters can answer "where is that number from?" */
export function notesFor(view, slides, audience) {
  const internal = view.tier === 'internal'
  const metricLine = (m) => `${m.display} ${m.label}.${internal && m.sourceNote ? ` (Source: ${m.sourceNote}.)` : ''}`
  return slides.map((s) => {
    switch (s.kind) {
      case 'cover': return `${view.summary} This is a Customer Zero story: Microsoft applying Continuous Improvement to its own work, so you can see what worked before you try it. I will cover the challenge, how CI approached it, and what changed.`
      case 'challenge': return [...view.challenge.summary, internal ? view.challenge.metrics.filter((m) => m.sourceNote).map((m) => `${m.display}: ${m.sourceNote}.`).join(' ') : ''].filter(Boolean).join(' ')
      case 'before': return `Here is what it felt like for the people doing the work. ${view.before.points.map((p) => p.replace(/[.]?$/, '.')).join(' ')}${view.quotes.opening ? ` As ${view.quotes.opening.attribution} put it: ${quoteMark(view.quotes.opening.text)}` : ''}`
      case 'approach': return `${view.approach.summary.join(' ')} The CI methods: ${view.approach.methods.map((m) => `${m.name.toLowerCase()}, ${m.text.charAt(0).toLowerCase()}${m.text.slice(1)}`).join('; ')}.`
      case 'unlocks': return `What made the difference: ${view.unlocks.items.map((u) => `${u.title}. ${u.text}`).join(' ')}`
      case 'results': return [...view.results.summary, ...view.results.hero.map(metricLine)].join(' ')
      case 'power': {
        const a = view.audiences[audience]
        return `${view.powerOfCi.items.map((p) => `${p.lead} ${p.text}`).join(' ')}${a ? ` ${a.angle}${a.ask ? ` A question for the room: ${a.ask}` : ''}` : ''}`
      }
      case 'close': return [view.quotes.closing ? `${quoteMark(view.quotes.closing.text)} ${view.quotes.closing.attribution}.` : '', view.lesson ? `If you take one thing away: ${view.lesson}` : '', view.next ?? '', view.contacts.length ? `To learn more, contact ${view.contacts.map((c) => c.name).join(' or ')}.` : ''].filter(Boolean).join(' ')
      default: return ''
    }
  })
}

export function caseNotes(view, audience) {
  const internal = view.tier === 'internal'
  const a = view.audiences[audience]
  const hero = view.results.hero.slice(0, 2).map((m) => `${m.display} ${m.label}${internal && m.sourceNote ? ` (source: ${m.sourceNote})` : ''}`).join('; ')
  return [view.headline + '.', sentences(view.challenge.summary[0], 3), sentences(view.approach.summary.at(-1), 2), hero ? `The results: ${hero}.` : '', view.lesson ? `The lesson: ${view.lesson}` : '', a ? a.angle : ''].filter(Boolean).join(' ')
}

export function runBuilder(project, log) {
  const tsx = join(PPT_BUILDER, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const out = execFileSync(process.execPath, [tsx, 'src/cli.ts', 'build', '--script', join(project, 'build.ts')], { cwd: PPT_BUILDER, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (out.trim()) log(out.trim())
}

export function addNotes(pptx, notes, workDir, label) {
  const file = join(workDir, `${label}-notes.json`)
  writeFileSync(file, JSON.stringify(notes, null, 2))
  return execFileSync('python', [join(HERE, 'add_notes.py'), pptx, file], { encoding: 'utf8' }).trim()
}

/** Brand colors and assets the PPTX Builder build script draws with, for the active theme (slide: case-slide roles). */
export function brandFor() {
  const S = slideColors()
  return {
    navy: hex(BC.navy), sky: hex(BC.sky), quote: hex(BC.quote), quoteBar: hex(BC.quoteBar), plum: hex(BC.plum), coral: hex(BC.coral),
    burgundy: hex(BC.burgundy), magenta: hex(BC.magenta), slate: hex(BC.slate), ink: hex(BC.ink), muted: hex(BC.muted), grey30: hex(BC.grey30), grey60: hex(BC.grey60),
    cardTint: hex(BC.tint), ruleMid: 'C16BFF', logo: asset('microsoft-logo.png'),
    slide: { ...Object.fromEntries(Object.entries(S).filter(([k]) => k !== 'logo').map(([k, v]) => [k, Array.isArray(v) ? v.map(hex) : v == null ? null : hex(v)])), logo: asset(S.logo) },
  }
}

/** A PPTX Builder project for one build: the build script and its data, with a clean output folder. */
export function builderProject(view, version, suffix, data) {
  const project = join(PPT_BUILDER, 'projects', `cz-${view.slug}-${view.tier}-${version}${view.variant ? `-${view.variant}` : ''}${suffix ? `-${suffix}` : ''}`)
  rmSync(join(project, 'output'), { recursive: true, force: true })
  mkdirSync(project, { recursive: true })
  writeFileSync(join(project, 'data.json'), JSON.stringify(data, null, 2))
  copyFileSync(join(HERE, 'story-deck.ts'), join(project, 'build.ts'))
  return project
}

/** Renderer contract: see src/lib/spec.mjs viewFor. The deck format is the 5-8 slide story deck (the case slide is the slide format). */
export async function build({ view, outDir, workDir, name, log = console.log, options = {} }) {
  const version = options.version ?? (name.match(/\bv\d+$/)?.[0] ?? 'v1')
  const audience = options.audience ?? (view.tier === 'external' ? 'ebc' : 'cvp')
  const storyDeck = storyDeckData(view, audience)
  const data = { title: view.title, label: view.label, tier: view.tier, marker: view.marker, brand: brandFor(), output: { storyDeck: 'output/story-deck.pptx' }, caseSlide: null, storyDeck }
  const project = builderProject(view, version, null, data)
  log(`deck: building through PPTX Builder (${project})`)
  runBuilder(project, log)

  const files = []
  const texts = []
  const notes = { storyDeck: notesFor(view, storyDeck.slides, audience) }
  log(`deck: ${addNotes(join(project, data.output.storyDeck), notes.storyDeck, workDir, 'story-deck')}`)
  const dest = join(outDir, `${name.replace(/ - Deck \(/, ' - Story deck (')}.pptx`)
  copyFileSync(join(project, data.output.storyDeck), dest)
  files.push({ path: dest, kind: 'pptx', label: `Story deck (${storyDeck.slides.length} slides)` })
  for (const { path, value } of strings(storyDeck)) if (VISIBLE.test(path)) texts.push({ where: `story-deck:${path}`, text: value })
  notes.storyDeck.forEach((n, i) => texts.push({ where: `story-deck:notes[${i + 1}]`, text: n }))
  writeFileSync(join(workDir, 'deck-data.json'), JSON.stringify({ ...data, notes }, null, 2))
  return { files, texts, notes: [`PPTX Builder project: ${project}`, `audience angle: ${audience}`] }
}

export { ROOT, LABELS }
