// Deck format: the EBC case slide (PPTX Builder template `ebc-case-slide`) and a short CI-format story deck with
// speaker notes, both built through PPTX Builder from the tier view.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import YAML from 'yaml'
import { asset, C as BC, LABELS, hex } from '../lib/brand.mjs'
import { capFirst, estimateWidth, fitPt, overlap, sentences, textHeight } from '../lib/fit.mjs'
import { PPT_BUILDER, ROOT } from '../lib/paths.mjs'
import { strings } from '../lib/spec.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const TEMPLATE = 'ebc-case-slide'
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

function templateFields() {
  const file = join(PPT_BUILDER, 'templates', TEMPLATE, 'fields.yml')
  if (!existsSync(file)) throw new Error(`PPTX Builder template '${TEMPLATE}' is missing: run node src/deck/setup-template.mjs`)
  return Object.fromEntries(YAML.parse(readFileSync(file, 'utf8')).fields.map((f) => [f.id, f]))
}

/** Template variables and overrides for the one-slide EBC case study. */
export function caseSlideData(view) {
  const F = templateFields()
  const variables = { title: view.headline, 'challenge-heading': 'The Challenge', 'approach-heading': 'How CI Transformed' }
  const overrides = []
  const style = (target, fontSize) => overrides.push({ op: 'styleText', target, fontSize })

  // The CI lesson runs under the assertion title, in the space above the two panels.
  if (view.lesson) {
    const text = `The CI lesson: ${view.lesson}`
    overrides.push({ op: 'addText', id: 'ci-lesson', text, x: 0.534, y: 1.0, w: 12.27, h: 0.46, style: { fontFace: 'Segoe UI Semibold', fontSize: fitPt(text, { w: 12.2, h: 0.44, pt: 14, min: 11 }), color: hex(BC.plum), align: 'left' } })
  }

  const points = view.challenge.points.slice(0, 3)
  variables['challenge-bullets'] = points.join('\n')
  const bp = fitPt(points.join('\n'), { w: 6.0, h: 1.45, pt: 14, min: 11, indent: 0.25 })
  if (bp < 14) style('challenge-bullets', bp)

  const shown = points.join(' ')
  const stat = view.challenge.metrics.find((m) => !shown.includes(m.display)) ?? null
  if (view.challengeVisual?.path) {
    overrides.push({ op: 'replaceImage', target: 'challenge-visual', path: view.challengeVisual.path })
    variables['challenge-caption'] = view.challengeVisual.caption ?? ''
  } else {
    for (const t of ['challenge-visual', 'challenge-chevron', 'challenge-caption']) overrides.push({ op: 'delete', target: t })
    if (stat) {
      const valuePt = fitPt(stat.display, { w: 2.4, h: 0.9, pt: 40, min: 28, em: 0.6 })
      // Place the label just after the value's estimated width instead of at a fixed column.
      const valueW = Math.min(2.7, Math.max(1.2, estimateWidth(stat.display, valuePt) + 0.35))
      const labelX = 0.95 + valueW + 0.2
      overrides.push(
        { op: 'addText', id: 'challenge-stat-value', text: stat.display, x: 0.95, y: 3.5, w: valueW, h: 0.95, style: { fontFace: 'Segoe UI Semibold', fontSize: valuePt, color: hex(BC.burgundy), align: 'left' } },
        { op: 'addText', id: 'challenge-stat-label', text: capFirst(stat.label), x: labelX, y: 3.6, w: 6.55 - labelX, h: 1.1, style: { fontFace: 'Segoe UI', fontSize: fitPt(capFirst(stat.label), { w: 6.5 - labelX, h: 1.0, pt: 14, min: 11 }), color: '000000' } },
      )
    }
  }

  const methods = view.approach.methods.slice(0, 4)
  // Right-column boxes in the source slide run past the panel edge; keep them inside it.
  const methodBox = { 1: { w: 2.04, h: 1.25 }, 2: { w: 2.15, h: 1.2 }, 3: { w: 1.93, h: 1.3 }, 4: { w: 2.15, h: 1.4 } }
  const methodPt = Math.min(...methods.map((m, i) => fitPt(m.text, { ...methodBox[i + 1], pt: 14, min: 11 })))
  methods.forEach((m, i) => {
    const n = i + 1
    variables[`method-${n}`] = m.text
    if (methodPt < 14) style(`method-${n}`, methodPt)
    if (n === 2 || n === 4) overrides.push({ op: 'resize', target: `method-${n}`, w: methodBox[n].w, h: methodBox[n].h })
    const badge = F[`badge-${n}`]
    overrides.push({ op: 'delete', target: `glyph-${n}` })
    // Template overrides embed the SVG file as-is, so icons are pre-colored white (see writeIcons).
    if (badge) overrides.push({ op: 'addIcon', id: `method-icon-${n}`, icon: `icons/${METHOD_ICONS[m.method] ?? 'sparkles'}-ffffff.svg`, x: badge.x + 0.1, y: badge.y + 0.1, w: badge.w - 0.2, h: badge.h - 0.2 })
  })
  for (let n = methods.length + 1; n <= 4; n++) for (const t of [`method-${n}`, `badge-${n}`, `glyph-${n}`]) overrides.push({ op: 'delete', target: t })

  const change = view.results.changePoints.slice(0, 2)
  if (change.length) {
    variables['change-bullets'] = change.join('\n')
    const cp = fitPt(change.join('\n'), { w: 5.5, h: 1.25, pt: 16, min: 12, indent: 0.25 })
    if (cp < 16) style('change-bullets', cp)
  } else {
    overrides.push({ op: 'delete', target: 'change-bullets' }, { op: 'delete', target: 'change-arrow' })
  }

  const hero = view.results.hero.slice(0, 2)
  const slots = [{ value: 'metric-1-value', label: 'metric-1-label' }, { value: 'metric-2-value', label: 'metric-2-label' }]
  hero.forEach((m, i) => {
    const s = slots[i]
    const lbl = F[s.label]
    variables[s.value] = m.display
    variables[s.label] = capFirst(m.label)
    // The value box is narrower than its label; widen it to the label so longer forms ("~3 days") stay on one line.
    overrides.push({ op: 'move', target: s.value, x: lbl.x, y: F[s.value].y }, { op: 'resize', target: s.value, w: lbl.w, h: F[s.value].h })
    const vp = fitPt(m.display, { w: lbl.w - 0.1, h: 0.5, pt: 24, min: 18, em: 0.58 })
    if (vp < 24) style(s.value, vp)
    overrides.push({ op: 'resize', target: s.label, w: lbl.w, h: 1.0 })
    const lp = fitPt(capFirst(m.label), { w: lbl.w - 0.1, h: 0.98, pt: 16, min: 12 })
    if (lp < 16) style(s.label, lp)
  })
  for (const s of slots.slice(hero.length)) overrides.push({ op: 'delete', target: s.value }, { op: 'delete', target: s.label })

  if (view.marker) overrides.push({ op: 'addText', id: 'tier-marker', text: view.marker, x: 0.534, y: 6.98, w: 5.2, h: 0.3, style: { fontFace: 'Segoe UI Semibold', fontSize: 10, color: hex(BC.coral) } })
  return { variables, overrides }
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

function runBuilder(project, log) {
  const tsx = join(PPT_BUILDER, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const out = execFileSync(process.execPath, [tsx, 'src/cli.ts', 'build', '--script', join(project, 'build.ts')], { cwd: PPT_BUILDER, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (out.trim()) log(out.trim())
}

/** Copy every icon a template override references into the project, recolored from currentColor. */
function writeIcons(project, overrides) {
  for (const o of overrides) {
    if (o.op !== 'addIcon') continue
    const m = o.icon.match(/^icons\/(.+)-([0-9a-f]{6})\.svg$/i)
    if (!m) continue
    const svg = readFileSync(join(PPT_BUILDER, 'assets', 'icons', `${m[1]}.svg`), 'utf8').replace(/currentColor/g, `#${m[2].toUpperCase()}`)
    mkdirSync(join(project, 'icons'), { recursive: true })
    writeFileSync(join(project, o.icon), svg)
  }
}

function addNotes(pptx, notes, workDir, label) {
  const file = join(workDir, `${label}-notes.json`)
  writeFileSync(file, JSON.stringify(notes, null, 2))
  return execFileSync('python', [join(HERE, 'add_notes.py'), pptx, file], { encoding: 'utf8' }).trim()
}

/** Renderer contract: see src/lib/spec.mjs viewFor. `name` is the deliverable stem for "Deck". */
export async function build({ view, outDir, workDir, name, log = console.log, options = {} }) {
  const version = options.version ?? (name.match(/\bv\d+$/)?.[0] ?? 'v1')
  const audience = options.audience ?? (view.tier === 'external' ? 'ebc' : 'cvp')
  const project = join(PPT_BUILDER, 'projects', `cz-${view.slug}-${view.tier}-${version}`)
  rmSync(join(project, 'output'), { recursive: true, force: true })
  mkdirSync(project, { recursive: true })

  const brand = {
    navy: hex(BC.navy), sky: hex(BC.sky), quote: hex(BC.quote), quoteBar: hex(BC.quoteBar), plum: hex(BC.plum), coral: hex(BC.coral),
    muted: hex(BC.muted), cardTint: 'FDF0F0', ruleMid: 'C16BFF', logo: asset('microsoft-logo.png'),
  }
  const caseSlide = view.formats.deck.case_slide ? caseSlideData(view) : null
  const storyDeck = view.formats.deck.story_deck ? storyDeckData(view, audience) : null
  const data = { title: view.title, label: view.label, tier: view.tier, marker: view.marker, brand, output: { caseSlide: 'output/case-slide.pptx', storyDeck: 'output/story-deck.pptx' }, caseSlide, storyDeck }
  writeFileSync(join(project, 'data.json'), JSON.stringify(data, null, 2))
  copyFileSync(join(HERE, 'story-deck.ts'), join(project, 'build.ts'))
  if (caseSlide) writeIcons(project, caseSlide.overrides)
  log(`deck: building through PPTX Builder (${project})`)
  runBuilder(project, log)

  const files = []
  const texts = []
  const notes = {}
  const caseName = name.replace(/ - Deck \(/, ' - Case slide (')
  const deckName = name.replace(/ - Deck \(/, ' - Story deck (')
  if (caseSlide) {
    notes.caseSlide = [caseNotes(view, audience)]
    log(`deck: ${addNotes(join(project, data.output.caseSlide), notes.caseSlide, workDir, 'case-slide')}`)
    const dest = join(outDir, `${caseName}.pptx`)
    copyFileSync(join(project, data.output.caseSlide), dest)
    files.push({ path: dest, kind: 'pptx', label: 'EBC case slide' })
    for (const { path, value } of strings(caseSlide)) if (VISIBLE.test(path)) texts.push({ where: `case-slide:${path}`, text: value })
    texts.push({ where: 'case-slide:notes', text: notes.caseSlide[0] })
  }
  if (storyDeck) {
    notes.storyDeck = notesFor(view, storyDeck.slides, audience)
    log(`deck: ${addNotes(join(project, data.output.storyDeck), notes.storyDeck, workDir, 'story-deck')}`)
    const dest = join(outDir, `${deckName}.pptx`)
    copyFileSync(join(project, data.output.storyDeck), dest)
    files.push({ path: dest, kind: 'pptx', label: `Story deck (${storyDeck.slides.length} slides)` })
    for (const { path, value } of strings(storyDeck)) if (VISIBLE.test(path)) texts.push({ where: `story-deck:${path}`, text: value })
    notes.storyDeck.forEach((n, i) => texts.push({ where: `story-deck:notes[${i + 1}]`, text: n }))
  }
  writeFileSync(join(workDir, 'deck-data.json'), JSON.stringify({ ...data, notes }, null, 2))
  return { files, texts, notes: [`PPTX Builder project: ${project}`, `audience angle: ${audience}`] }
}

export { ROOT, LABELS }
