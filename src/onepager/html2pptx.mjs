// DOM-to-PPTX converter: measures the elements a template marks with data-x in a rendered page and emits native,
// editable PowerPoint objects (text boxes with runs, bullets and numbering, shapes, pictures).
//
// Marking contract:
//   data-x="text"   text box. Each leaf block inside is a paragraph and each styled text node a run. An element with
//                   class "bul" in a paragraph is its bullet (data-bullet="num" for automatic numbering). A background
//                   or border turns the box into a filled shape that holds the text (data-valign="middle" centers it).
//   data-x="shape"  rectangle, rounded rectangle or ellipse from background, border, border-radius and box-shadow.
//   data-x="image"  <img> with data-path (file on disk); object-fit cover is cropped, border-radius 50% is a circle.
//   data-x="svg"    inline <svg>, rasterized to a transparent PNG (icons only, never text).
//   data-name       object name in PowerPoint's selection pane. data-grad="<token>" fills a shape, or the runs of a
//                   text box, with a brand gradient from brand/tokens.json.
//
// pptxgenjs builds the package. Text bodies are written as DrawingML here (pptxgenjs writes one <a:pPr> per run in
// multi-run paragraphs and has no bullet color, bullet font or gradient text), then patched into the slide XML.
import { writeFileSync } from 'node:fs'
import PptxGenJS from 'pptxgenjs'
import JSZip from 'jszip'
import { G, hex } from '../lib/brand.mjs'
import { pptFont } from './fonts.mjs'

const EMU_IN = 914400
const emu = (inches) => Math.round((inches || 0) * EMU_IN)
const hund = (pts) => Math.round((pts || 0) * 100)
const r4 = (v) => Math.round(v * 10000) / 10000
// Kerning from 1pt up, as Chrome kerns every size (PowerPoint reads kern="0" as kerning off).
const KERN = 1
const xmlEsc = (s) => String(s)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Runs in the browser (passed to page.evaluate): every element under `pageSelector` pages becomes a scene item with
 * inch geometry relative to its page. Self-contained on purpose.
 */
export function extractScene(pageSelector) {
  const IN = 96
  const r4 = (v) => Math.round(v * 10000) / 10000
  const pt = (px) => Math.round(px * 0.75 * 100) / 100
  const num = (v) => parseFloat(v) || 0
  const css = (el) => getComputedStyle(el)
  const color = (s) => {
    const m = String(s || '').match(/rgba?\(([^)]+)\)/)
    if (!m) return null
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    const a = p.length > 3 ? p[3] : 1
    if (!(a > 0)) return null
    return { hex: p.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase(), alpha: Math.round(a * 1000) / 1000 }
  }
  const family = (ff) => String(ff).split(',')[0].trim().replace(/^["']|["']$/g, '')
  const shown = (el) => { const s = css(el); return s.display !== 'none' && s.visibility !== 'hidden' && num(s.opacity) > 0 }
  const isBlock = (el) => { const d = css(el).display; return d !== 'none' && d !== 'contents' && !d.startsWith('inline') }
  const SKIP = '.bul, [data-x-skip]'
  const ALIGN = { left: 'l', start: 'l', right: 'r', end: 'r', center: 'ctr', justify: 'just' }

  const out = []
  for (const pageEl of document.querySelectorAll(pageSelector)) {
    const o = pageEl.getBoundingClientRect()
    const X = (px) => r4((px - o.left) / IN)
    const Y = (px) => r4((px - o.top) / IN)
    const W = (px) => r4(px / IN)
    const boxOf = (r) => ({ x: X(r.left), y: Y(r.top), w: W(r.width), h: W(r.height) })
    const frame = (el) => {
      const s = css(el)
      return { bl: num(s.borderLeftWidth), bt: num(s.borderTopWidth), br: num(s.borderRightWidth), bb: num(s.borderBottomWidth),
        pl: num(s.paddingLeft), pt: num(s.paddingTop), pr: num(s.paddingRight), pb: num(s.paddingBottom) }
    }
    const radius = (el, r) => {
      const v = css(el).borderTopLeftRadius
      const px = v.endsWith('%') ? (num(v) / 100) * Math.min(r.width, r.height) : num(v)
      return W(Math.min(px, Math.min(r.width, r.height) / 2))
    }
    const shadow = (s) => {
      if (!s || s === 'none') return null
      const c = color(s)
      const lens = (s.replace(/rgba?\([^)]*\)/, '').match(/-?[\d.]+px/g) || []).map(num)
      if (!c || lens.length < 3) return null
      const [dx, dy, blur] = lens
      return { color: c.hex, opacity: c.alpha, blur: pt(blur), offset: pt(Math.hypot(dx, dy)), angle: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) }
    }
    const line = (el) => {
      const s = css(el)
      const w = num(s.borderTopWidth)
      const c = color(s.borderTopColor)
      return w && s.borderTopStyle !== 'none' && c ? { color: c.hex, alpha: c.alpha, width: pt(w) } : null
    }
    const runStyle = (el) => {
      const s = css(el)
      const grad = el.closest('[data-grad]')
      return {
        family: family(s.fontFamily), weight: num(s.fontWeight) || 400, italic: s.fontStyle === 'italic', size: pt(num(s.fontSize)),
        color: color(s.webkitTextFillColor) || color(s.color), spacing: s.letterSpacing === 'normal' ? 0 : pt(num(s.letterSpacing)),
        underline: s.textDecorationLine.includes('underline'), grad: grad ? grad.dataset.grad : null,
      }
    }
    const paragraph = (p) => {
      const s = css(p)
      const f = frame(p)
      const r = p.getBoundingClientRect()
      const runs = []
      // Balanced headings break where Chrome balanced them; PowerPoint cannot balance, so those become soft breaks.
      const cuts = new Map()
      if (/balance/.test(`${s.textWrap} ${s.textWrapStyle}`)) {
        const range = document.createRange()
        const tw = document.createTreeWalker(p, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
        let lastTop = null
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (n.nodeType === 1) { if (n.tagName === 'BR') lastTop = null; continue }
          if (n.parentElement.closest(SKIP)) continue
          for (let i = 0; i < n.nodeValue.length; i++) {
            if (/\s/.test(n.nodeValue[i])) continue
            range.setStart(n, i)
            range.setEnd(n, i + 1)
            const cr = range.getClientRects()[0]
            if (!cr) continue
            if (lastTop !== null && cr.top > lastTop + cr.height / 2) cuts.set(n, [...(cuts.get(n) || []), i])
            lastTop = cr.top
          }
        }
      }
      const push = (text, el) => {
        const t = css(el).textTransform
        if (t === 'uppercase') text = text.toUpperCase()
        else if (t === 'lowercase') text = text.toLowerCase()
        const prev = runs[runs.length - 1]
        if ((!prev || prev.br || /\s$/.test(prev.text)) && text.startsWith(' ')) text = text.slice(1)
        if (text) runs.push({ text, ...runStyle(el) })
      }
      const lineBreak = () => {
        const prev = runs[runs.length - 1]
        if (prev && !prev.br) prev.text = prev.text.replace(/\s+$/, '')
        runs.push({ br: true })
      }
      const walk = (node) => {
        for (const n of node.childNodes) {
          if (n.nodeType === 3) {
            let from = 0
            for (const c of cuts.get(n) || []) { push(n.nodeValue.slice(from, c).replace(/\s+/g, ' '), n.parentElement); lineBreak(); from = c }
            push(n.nodeValue.slice(from).replace(/\s+/g, ' '), n.parentElement)
          } else if (n.nodeType === 1 && !n.matches(SKIP) && shown(n)) {
            if (n.tagName === 'BR') lineBreak()
            else walk(n)
          }
        }
      }
      walk(p)
      while (runs.length && runs[runs.length - 1].br) runs.pop()
      const last = runs[runs.length - 1]
      if (last) last.text = last.text.replace(/\s+$/, '')
      // Merge neighbours that differ only by color under a gradient (or not at all).
      const merged = []
      for (const x of runs) {
        const m = merged[merged.length - 1]
        const same = m && !m.br && !x.br && ['family', 'weight', 'italic', 'size', 'spacing', 'underline', 'grad'].every((k) => m[k] === x[k]) &&
          (x.grad || (m.color?.hex === x.color?.hex && m.color?.alpha === x.color?.alpha))
        if (same) m.text += x.text
        else merged.push(x)
      }
      let bullet = null
      const b = p.querySelector(':scope > .bul, :scope > * > .bul')
      if (b && shown(b)) {
        const bs = css(b)
        const c = color(bs.color)
        bullet = {
          kind: b.dataset.bullet === 'num' ? 'num' : 'char', char: b.textContent.trim(), family: family(bs.fontFamily),
          weight: num(bs.fontWeight) || 400, size: pt(num(bs.fontSize)), color: c ? c.hex : null, left: X(b.getBoundingClientRect().left),
        }
      }
      const lh = s.lineHeight === 'normal' ? num(s.fontSize) * 1.2 : num(s.lineHeight)
      return {
        align: ALIGN[s.textAlign] || 'l', lineHeight: pt(lh), runs: merged.filter((x) => x.br || x.text), bullet,
        top: Y(r.top + f.bt + f.pt), bottom: Y(r.bottom - f.bb - f.pb), left: X(r.left + f.bl + f.pl), right: X(r.right - f.br - f.pr),
        lines: Math.max(1, Math.round((r.height - f.bt - f.pt - f.pb - f.bb) / lh)),
      }
    }
    const leafBlocks = (el) => {
      const blocks = [...el.children].filter((k) => !k.matches(SKIP) && shown(k) && isBlock(k))
      return blocks.length ? blocks.flatMap(leafBlocks) : [el]
    }

    const items = []
    for (const el of pageEl.querySelectorAll('[data-x]')) {
      if (!shown(el)) continue
      const kind = el.dataset.x
      const r = el.getBoundingClientRect()
      if (r.width < 0.5 || r.height < 0.5) continue
      const s = css(el)
      const base = { type: kind, name: el.dataset.name || null, box: boxOf(r) }
      if (kind === 'image') {
        items.push({ ...base, path: el.dataset.path || null, alt: el.getAttribute('alt') || '', natural: { w: el.naturalWidth, h: el.naturalHeight },
          fit: s.objectFit, position: s.objectPosition, round: radius(el, r) >= W(Math.min(r.width, r.height) / 2) - 0.01 })
      } else if (kind === 'svg') {
        const clone = el.cloneNode(true)
        clone.setAttribute('width', String(r.width))
        clone.setAttribute('height', String(r.height))
        clone.setAttribute('color', s.color)
        clone.removeAttribute('class')
        clone.removeAttribute('style')
        items.push({ ...base, svg: clone.outerHTML })
      } else if (kind === 'shape') {
        items.push({ ...base, fill: color(s.backgroundColor), grad: el.dataset.grad || null, line: line(el), radius: radius(el, r), shadow: shadow(s.boxShadow) })
      } else if (kind === 'text') {
        const f = frame(el)
        const fill = color(s.backgroundColor)
        const ln = line(el)
        const paragraphs = leafBlocks(el).map(paragraph).filter((p) => p.runs.some((x) => x.text))
        if (!paragraphs.length) continue
        items.push({
          ...base, paragraphs,
          shaped: !!(fill || ln), fill, line: ln, radius: radius(el, r), shadow: shadow(s.boxShadow), valign: el.dataset.valign || 'top',
          nowrap: s.whiteSpace === 'nowrap' || s.whiteSpace === 'pre',
          content: { x: X(r.left + f.bl + f.pl), y: Y(r.top + f.bt + f.pt), w: W(r.width - f.bl - f.pl - f.pr - f.br), h: W(r.height - f.bt - f.pt - f.pb - f.bb) },
        })
      }
    }
    out.push({ name: pageEl.dataset.name || null, w: W(o.width), h: W(o.height), items })
  }
  return out
}

/** Measure a rendered page: [{ name, w, h, items }] per page element. */
export const sceneFromPage = (page, pageSelector = '.page') => page.evaluate(extractScene, pageSelector)

/** Replace every svg item's markup with a transparent PNG rendered at `scale` x its CSS size. */
export async function rasterizeSvgs(browser, pages, { scale = 6 } = {}) {
  const items = pages.flatMap((p) => p.items.filter((i) => i.type === 'svg' && i.svg && !i.data))
  if (!items.length) return pages
  const tab = await browser.newPage()
  try {
    for (const it of items) {
      const w = it.box.w * 96, h = it.box.h * 96
      await tab.setViewport({ width: Math.max(8, Math.ceil(w)), height: Math.max(8, Math.ceil(h)), deviceScaleFactor: scale })
      await tab.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${it.svg}</body></html>`)
      const png = await tab.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h }, encoding: 'base64' })
      it.data = `image/png;base64,${png}`
    }
  } finally {
    await tab.close()
  }
  return pages
}

// ---------- DrawingML ----------

const solidFill = (c, alpha = 1) => `<a:solidFill><a:srgbClr val="${hex(c)}">${alpha < 1 ? `<a:alpha val="${Math.round(alpha * 100000)}"/>` : ''}</a:srgbClr></a:solidFill>`

/** <a:gradFill> for a brand gradient token ({ stops: [[color, pos]], angle }). */
export function gradFillXml(g) {
  const stops = [...g.stops]
  if (stops[0][1] > 0) stops.unshift([stops[0][0], 0])
  const gs = stops.map(([c, p]) => `<a:gs pos="${Math.round(p * 100000)}"><a:srgbClr val="${hex(c)}"/></a:gs>`).join('')
  return `<a:gradFill flip="none" rotWithShape="1"><a:gsLst>${gs}</a:gsLst><a:lin ang="${Math.round((g.angle ?? 0) * 60000)}" scaled="0"/></a:gradFill>`
}

function fontXml(face) {
  const f = xmlEsc(face)
  return `<a:latin typeface="${f}"/><a:cs typeface="${f}"/>`
}

function runXml(r, { gradients = G, kern = KERN } = {}) {
  const f = pptFont(r.family, r.weight)
  const attrs = [`lang="en-US"`, `sz="${hund(r.size)}"`, `b="${f.bold ? 1 : 0}"`, `i="${r.italic ? 1 : 0}"`]
  if (r.underline) attrs.push('u="sng"')
  if (r.spacing) attrs.push(`spc="${hund(r.spacing)}"`)
  if (kern != null) attrs.push(`kern="${hund(kern)}"`)
  attrs.push('dirty="0"')
  const g = r.grad && gradients[r.grad]
  const fill = g ? gradFillXml(g) : r.color ? solidFill(r.color.hex, r.color.alpha) : ''
  return `<a:r><a:rPr ${attrs.join(' ')}>${fill}${fontXml(f.face)}</a:rPr><a:t>${xmlEsc(r.text)}</a:t></a:r>`
}

/**
 * One paragraph. Margins are measured against the text box content edges (left/right in inches), so widening the
 * box for PowerPoint's slightly different text metrics adds slack without moving the text.
 */
export function paragraphXml(p, { left, right, spaceBefore = 0, gradients = G, kern = KERN } = {}) {
  const first = p.runs.find((r) => r.text) ?? {}
  const marL = Math.max(0, p.left - left)
  const marR = Math.max(0, right - p.right)
  const indent = p.bullet ? Math.min(0, p.bullet.left - p.left) : 0
  let ppr = `<a:pPr marL="${emu(marL)}" marR="${emu(marR)}" indent="${emu(indent)}" algn="${p.align}">`
  ppr += `<a:lnSpc><a:spcPts val="${hund(p.lineHeight)}"/></a:lnSpc>`
  ppr += `<a:spcBef><a:spcPts val="${hund(Math.max(0, spaceBefore))}"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft>`
  if (p.bullet) {
    const b = p.bullet
    if (b.color) ppr += `<a:buClr><a:srgbClr val="${b.color}"/></a:buClr>`
    const pct = first.size ? Math.min(400, Math.max(25, (b.size / first.size) * 100)) : 100
    ppr += `<a:buSzPct val="${Math.round(pct * 1000)}"/><a:buFont typeface="${xmlEsc(pptFont(b.family, b.weight).face)}"/>`
    ppr += b.kind === 'num' ? '<a:buAutoNum type="arabicPeriod"/>' : `<a:buChar char="${xmlEsc(b.char || '\u2022')}"/>`
  } else {
    ppr += '<a:buNone/>'
  }
  ppr += '</a:pPr>'
  let body = ''
  let size = first.size ?? 12
  for (const r of p.runs) {
    if (r.br) body += `<a:br><a:rPr lang="en-US" sz="${hund(size)}" dirty="0"/></a:br>`
    else { body += runXml(r, { gradients, kern }); size = r.size }
  }
  const f = pptFont(first.family, first.weight)
  return `<a:p>${ppr}${body}<a:endParaRPr lang="en-US" sz="${hund(size)}" dirty="0">${fontXml(f.face)}</a:endParaRPr></a:p>`
}

/**
 * Where PowerPoint puts a line's baseline relative to Chrome for the same exact line height, in points (positive is
 * lower). Calibrated against PowerPoint renders of Segoe Sans: they agree near 1.2x the font size; with tighter
 * leading PowerPoint sits higher, with looser leading it puts more of the extra space above the text.
 */
export function baselineOffset(p) {
  const size = p.runs.find((r) => r.text)?.size ?? 12
  const ratio = p.lineHeight / size
  if (ratio < 1.06) return -(1.06 - ratio) * size * 0.83
  if (ratio > 1.3) return 0.25 * (p.lineHeight - 1.2 * size)
  return 0
}

/** <p:txBody> for a text item laid out by textGeometry(). */
export function txBodyXml(it, geo, { gradients = G, kern = KERN, offset = baselineOffset } = {}) {
  const ins = geo.insets
  const wrap = it.nowrap ? 'none' : 'square'
  let xml = `<p:txBody><a:bodyPr wrap="${wrap}" lIns="${emu(ins.l)}" tIns="${emu(ins.t)}" rIns="${emu(ins.r)}" bIns="${emu(ins.b)}" rtlCol="0" anchor="${geo.anchor}" anchorCtr="0">${it.shaped ? '' : '<a:spAutoFit/>'}</a:bodyPr><a:lstStyle/>`
  it.paragraphs.forEach((p, i) => {
    const prev = it.paragraphs[i - 1]
    // The box shift covers the first paragraph; later ones absorb any change of baseline offset in their spacing.
    const spaceBefore = prev ? (p.top - prev.bottom) * 72 - (it.shaped ? 0 : offset(p) - offset(prev)) : 0
    xml += paragraphXml(p, { left: it.content.x, right: it.content.x + it.content.w, spaceBefore, gradients, kern })
  })
  return `${xml}</p:txBody>`
}

/**
 * PowerPoint geometry for a text item. Plain text boxes hug their paragraphs, grow by `slack` inches on the side
 * away from the alignment (insurance against PowerPoint breaking a line earlier than Chrome) and shift so the first
 * baseline lands where Chrome put it.
 */
export function textGeometry(it, { slack = 0.01, offset = baselineOffset } = {}) {
  if (it.shaped) {
    const c = it.content, b = it.box
    return { x: b.x, y: b.y, w: b.w, h: b.h, anchor: it.valign === 'middle' ? 'ctr' : 't',
      insets: { l: c.x - b.x, t: c.y - b.y, r: b.x + b.w - (c.x + c.w), b: b.y + b.h - (c.y + c.h) } }
  }
  const ps = it.paragraphs
  const top = Math.min(...ps.map((p) => p.top))
  const bottom = Math.max(...ps.map((p) => p.bottom))
  const align = ps[0].align
  const extra = it.nowrap ? 0 : slack
  const x = it.content.x - (align === 'r' ? extra : align === 'ctr' ? extra / 2 : 0)
  return { x: r4(x), y: r4(top - offset(ps[0]) / 72), w: r4(it.content.w + extra), h: r4(bottom - top), anchor: 't', insets: { l: 0, t: 0, r: 0, b: 0 } }
}

// ---------- pptxgenjs ----------

const safeName = (s) => String(s || 'Item').replace(/[^\w .,:()#-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Item'

function imageOptions(it, name) {
  const { x, y, w, h } = it.box
  // pptxgenjs writes the source path as the description when alt text is empty.
  const o = { path: it.path, x, y, w, h, objectName: name, altText: it.alt || name }
  if (it.data) { delete o.path; o.data = it.data }
  if (it.round) o.rounding = true
  const nw = it.natural?.w, nh = it.natural?.h
  if (it.fit === 'cover' && nw && nh && Math.abs(nw / nh - w / h) > 0.002) {
    const s = Math.max(w / nw, h / nh)
    const fw = nw * s, fh = nh * s
    const [px, py] = String(it.position || '50% 50%').split(/\s+/).map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : 0.5))
    o.w = r4(fw); o.h = r4(fh)
    o.sizing = { type: 'crop', x: r4((fw - w) * (px ?? 0.5)), y: r4((fh - h) * (py ?? 0.5)), w, h }
  }
  return o
}

function shapeOptions(it, name) {
  const o = { x: it.box.x, y: it.box.y, w: it.box.w, h: it.box.h, objectName: name }
  if (it.grad) o.fill = { color: hex(G[it.grad]?.stops?.[0]?.[0] ?? '#FFFFFF') }
  else if (it.fill) o.fill = { color: it.fill.hex, transparency: Math.round((1 - it.fill.alpha) * 100) }
  if (it.line) o.line = { color: it.line.color, width: it.line.width, transparency: Math.round((1 - it.line.alpha) * 100) }
  if (it.radius > 0.001) o.rectRadius = it.radius
  if (it.shadow) o.shadow = { type: 'outer', ...it.shadow }
  return o
}

function shapeType(pptx, it) {
  const { w, h } = it.box
  if (it.radius >= Math.min(w, h) / 2 - 0.005 && Math.abs(w - h) < 0.01) return pptx.ShapeType.ellipse
  return it.radius > 0.001 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect
}

/**
 * Write the scene as a PPTX (one slide per page). Returns { file, objects } where objects lists what was emitted
 * per slide: [{ slide, name, type }].
 */
export async function writePptx(pages, file, { title = '', subject = '', author = 'CI Story Studio', company = 'Microsoft',
  headFont = 'Segoe Sans Display Semibold', bodyFont = 'Segoe Sans Text', slack, offset = baselineOffset, kern = KERN, gradients = G } = {}) {
  const pptx = new PptxGenJS()
  pptx.defineLayout({ name: 'PAGE', width: pages[0].w, height: pages[0].h })
  pptx.layout = 'PAGE'
  pptx.theme = { headFontFace: headFont, bodyFontFace: bodyFont }
  Object.assign(pptx, { title, subject, author, company })
  const patches = []
  const objects = []
  pages.forEach((pg, si) => {
    const slide = pptx.addSlide()
    slide.background = { color: 'FFFFFF' }
    const map = new Map()
    const used = new Set()
    patches.push(map)
    for (const it of pg.items) {
      let name = safeName(it.name || it.type)
      for (let k = 2; used.has(name); k++) name = `${safeName(it.name || it.type)} ${k}`
      used.add(name)
      if (it.type === 'image' && (it.path || it.data)) slide.addImage(imageOptions(it, name))
      else if (it.type === 'svg' && it.data) slide.addImage({ data: it.data, ...it.box, objectName: name, altText: name })
      else if (it.type === 'shape') {
        slide.addShape(shapeType(pptx, it), shapeOptions(it, name))
        if (it.grad && gradients[it.grad]) map.set(name, { fill: gradFillXml(gradients[it.grad]) })
      } else if (it.type === 'text') {
        const geo = textGeometry(it, { slack, offset })
        const opts = { x: geo.x, y: geo.y, w: geo.w, h: geo.h, objectName: name, margin: 0, valign: 'top' }
        if (it.shaped) Object.assign(opts, shapeOptions({ ...it, box: { x: geo.x, y: geo.y, w: geo.w, h: geo.h } }, name),
          { shape: it.radius > 0.001 ? pptx.ShapeType.roundRect : pptx.ShapeType.rect })
        else opts.isTextBox = true
        slide.addText(' ', opts)
        map.set(name, { txBody: txBodyXml(it, geo, { gradients, kern, offset }) })
      } else continue
      objects.push({ slide: si + 1, name, type: it.type })
    }
  })
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: 'nodebuffer' }))
  for (let i = 0; i < patches.length; i++) {
    const part = `ppt/slides/slide${i + 1}.xml`
    let xml = await zip.file(part).async('string')
    xml = xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (sp) => {
      const m = sp.match(/<p:cNvPr id="\d+" name="([^"]*)"/)
      const patch = m && patches[i].get(m[1].replace(/&amp;/g, '&'))
      if (!patch) return sp
      let s = sp
      if (patch.txBody) s = s.replace(/<p:txBody>[\s\S]*<\/p:txBody>/, () => patch.txBody)
      if (patch.fill) s = s.replace(/(<\/a:prstGeom>)(?:<a:solidFill>[\s\S]*?<\/a:solidFill>|<a:noFill\/>)/, (_, g1) => g1 + patch.fill)
      return s
    })
    zip.file(part, xml)
  }
  // pptxgenjs's default master bullets some levels with an en dash; the CI voice rules keep dashes out of every file.
  const master = 'ppt/slideMasters/slideMaster1.xml'
  if (zip.file(master)) zip.file(master, (await zip.file(master).async('string')).replace(/<a:buChar char="[^"]*"\/>/g, '<a:buChar char="\u2022"/>'))
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  return { file, objects }
}
