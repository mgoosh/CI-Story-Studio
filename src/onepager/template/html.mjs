// One-pager HTML: two 8.5x11 portrait pages in the CI format. Layout and print rules live in onepager.css and
// autofit.js shrinks type per region until it fits. Elements marked data-x are exported to PowerPoint by
// ../html2pptx.mjs, so every visible string sits inside a data-x="text" element.
import { G, asset, cssVars } from '../../lib/brand.mjs'
import { iconSvg } from '../icons.mjs'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const quoted = (s) => (/^["\u201C]/.test(s) ? esc(s) : `\u201C${esc(s)}\u201D`)

export const HERO = 'hero-art-cropped.jpg'
export const LOGO = 'microsoft-logo.png'

const img = (cls, name, url, path, alt = '') =>
  `<img class="${cls}" data-x="image" data-name="${esc(name)}" data-path="${esc(path)}" src="${esc(url)}" alt="${esc(alt)}">`

function front(m, photoUrl) {
  const marker = m.marker ? `<div class="marker" data-x="text" data-name="Draft marker" data-valign="middle">${esc(m.marker)}</div>` : ''
  const metrics = m.metrics.map((x, i) =>
    `<div class="metric" data-x="text" data-name="Metric ${i + 1}"><div class="mv">${esc(x.value)}</div><div class="ml">${esc(x.label)}</div></div>`).join('')
  const col = (cls, name, field, s) =>
    `<div class="col ${cls}" data-x="text" data-name="${name}" data-field="${field}"><h2>${esc(s.heading)}</h2>${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}</div>`
  const quote = m.quote
    ? `<div class="quote${m.photo ? '' : ' wide'}${m.quote.callout ? ' callout' : ''}" data-field="${esc(m.quote.field)}">` +
      '<div class="qbar" data-x="shape" data-name="Quote bar"></div>' +
      (m.quote.callout
        ? `<div class="qtext" data-x="text" data-name="Audience callout"><p class="qh">${esc(m.quote.heading)}</p><p class="q">${esc(m.quote.text)}</p>${m.quote.attribution ? `<p class="qa">${esc(m.quote.attribution)}</p>` : ''}</div>`
        : `<div class="qtext" data-x="text" data-name="Opening quote"><p class="q">${quoted(m.quote.text)}</p><p class="qa">${esc(m.quote.attribution)}</p></div>`) +
      (m.photo ? img('photo', 'Quote photo', photoUrl, m.photo.path, m.photo.alt) : '') +
      '</div>'
    : ''
  return `<section class="page front" data-name="front">
${img('hero', 'Hero art', `/assets/${HERO}`, asset(HERO))}
${img('logo', 'Microsoft logo', `/assets/${LOGO}`, asset(LOGO), 'Microsoft')}
${marker}
<div class="label" data-x="text" data-name="Label">${esc(m.label)}</div>
<h1 class="title" data-x="text" data-name="Title" data-grad="title" data-stops="${esc(JSON.stringify(G.title.stops))}" data-field="meta.title">${esc(m.title)}</h1>
<p class="summary" data-x="text" data-name="Summary" data-field="meta.summary">${esc(m.summary)}</p>
<div class="metrics" data-field="story.results.hero_metrics">${metrics}</div>
${col('challenge', 'Challenge', 'story.challenge.summary', m.challenge)}
${col('approach', 'Approach', 'story.approach.summary', m.approach)}
${quote}
</section>`
}

function back(m) {
  const marker = m.marker ? `<div class="marker" data-x="text" data-name="Draft marker" data-valign="middle">${esc(m.marker)}</div>` : ''
  const { card, unlocks, power, backQuote, lesson } = m
  const list = (cls, glyph, points) => `<ul class="${cls}">${points.map((p) => `<li><span class="bul">${glyph}</span>${esc(p)}</li>`).join('')}</ul>`
  const bodyParts = []
  if (card.before) bodyParts.push(`<h3 class="before-h">${esc(card.before.heading)}</h3>${list('bullets', '\u2022', card.before.points)}`)
  if (card.accomplished) bodyParts.push(`<h3 class="acc-h">${esc(card.accomplished.heading)}</h3>${list('checks', '\u2713', card.accomplished.points)}`)
  const bodyField = [card.before && 'story.before.points', card.accomplished && 'story.results.accomplished'].filter(Boolean).join(' / ')
  const cardHtml = `<div class="card" data-x="shape" data-name="Card" data-grad="card"></div>
<div class="card-content">
<div class="card-title" data-x="text" data-name="Card title" data-field="${card.titleField}">${esc(card.title)}</div>
${bodyParts.length ? `<div class="card-body" data-x="text" data-name="Card body" data-field="${bodyField}">${bodyParts.join('')}</div>` : ''}
</div>`
  const items = unlocks.items.map((u, i) => `<div class="unlock">` +
    `<div class="tile" data-x="shape" data-name="Icon tile ${i + 1}"></div>${iconSvg(u.icon, `class="icon" data-x="svg" data-name="Icon ${i + 1}"`)}` +
    `<div class="utext" data-x="text" data-name="${unlocks.fromMethods ? 'Method' : 'Unlock'} ${i + 1}"><p class="ut">${esc(u.title)}</p><p class="ud">${esc(u.text)}</p></div></div>`).join('')
  const unlocksHtml = `<div class="unlocks" data-field="${unlocks.field}"><div class="unlocks-h" data-x="text" data-name="Unlocks heading">${esc(unlocks.heading)}</div>${items}</div>`
  const powerHtml = power
    ? `<div class="power-h" data-x="text" data-name="Power of CI heading" data-field="${power.headingField}">${power.lines ? power.lines.map(esc).join('<br>') : esc(power.heading)}</div>` +
      `<ol class="power${power.numbered ? '' : ' plain'}" data-x="text" data-name="${power.numbered ? 'Power of CI lessons' : 'Results'}" data-field="${power.field}">${power.items.map((p, i) =>
        `<li>${power.numbered ? `<span class="bul" data-bullet="num">${i + 1}.</span>` : ''}${p.lead ? `<b>${esc(p.lead)}</b> ` : ''}${esc(p.text)}</li>`).join('')}</ol>`
    : ''
  // With a lesson, the closing quote and the lesson share the bottom of the band side by side.
  const bq = backQuote
    ? `<div class="bquote${lesson ? ' half' : ''}" data-field="${esc(backQuote.field)}"><div class="qbar" data-x="shape" data-name="Closing quote bar"></div>` +
      `<div class="bq" data-x="text" data-name="Closing quote"><p class="q">${quoted(backQuote.text)}</p><p class="qa">${esc(backQuote.attribution)}</p></div></div>`
    : ''
  const lessonHtml = lesson
    ? `<div class="blesson${backQuote ? ' half' : ''}" data-field="${esc(lesson.field)}"><div class="lbar" data-x="shape" data-name="Lesson bar"></div>` +
      `<div class="bl" data-x="text" data-name="CI lesson"><p class="lh">${esc(lesson.heading)}</p><p class="lt">${esc(lesson.text)}</p></div></div>`
    : ''
  return `<section class="page back" data-name="back">
<div class="band" data-x="shape" data-name="Navy band"></div>
<div class="rule" data-x="shape" data-name="Brand rule" data-grad="rule"></div>
${cardHtml}
${unlocksHtml}
${powerHtml}
${bq}
${lessonHtml}
<div class="copyright" data-x="text" data-name="Copyright">${esc(m.copyright)}</div>
${marker}
</section>`
}

/** Full HTML document for a one-pager model (see ../model.mjs). URLs are resolved by the local server in index.mjs. */
export function pageHtml(m, { fontCss = '', photoUrl = '/media/photo' } = {}) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(m.title)}</title>
<style>${fontCss}
${cssVars()}</style>
<link rel="stylesheet" href="/template/onepager.css">
</head><body class="tier-${esc(m.tier)}">
${front(m, photoUrl)}
${back(m)}
<script src="/template/autofit.js"></script>
</body></html>
`
}
