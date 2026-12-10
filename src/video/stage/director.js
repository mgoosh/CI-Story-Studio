// Stage director. Every visual is a pure function of time t (seconds): frame(t) sets every style from t alone, so
// frames render deterministically, stills can jump straight to any time, and a crashed render resumes at any frame.
// Scenes, beats, text and timing come from /timeline.json. A scene plays as single-focus beats, each starting on its
// narration cue and replacing the last; a small chapter label and a progress bar stand in for big scene headings.
// Layout is measured and auto-fitted once after the fonts load; nothing visible is hard-coded here (all strings come
// from the timeline).
;(() => {
  const $ = (s, r = document) => r.querySelector(s)
  const $$ = (s, r = document) => [...r.querySelectorAll(s)]
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
  const lerp = (a, b, p) => a + (b - a) * p
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)
  const easeOut = (p) => 1 - Math.pow(1 - p, 3)
  const easeBack = (p) => 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2)
  const prog = (t, t0, d) => (d <= 0 ? (t >= t0 ? 1 : 0) : clamp((t - t0) / d))
  const errors = []
  const warnings = []
  let captionsOn = new URLSearchParams(location.search).get('captions') !== '0'
  const LEAD = 0.5
  // Beat dissolve and motion style come from the timeline's pace profile (setup): a calm pace dissolves longer and
  // drops the overshoot on icons and figures.
  let FADE = 0.28
  let CALM = false
  const SAFE_BOTTOM = 905
  let SCREEN_WORDS = 14

  // ---------- DOM helpers ----------
  function el(tag, cls, parent, text) {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text != null) e.textContent = text
    if (parent) parent.appendChild(e)
    return e
  }
  // A text element whose string is reported to the vetting step (data-w names where it appears). A block is content
  // the viewer reads as one idea, so it is held to the on-screen word limit (or to `block` words when it is a number).
  const tx = (tag, cls, parent, text, where, block = false) => {
    const e = el(tag, cls, parent, text)
    e.dataset.w = where
    if (block) e.dataset.block = typeof block === 'number' ? String(block) : '1'
    return e
  }
  const ICON = {
    eye: '<path d="M4 24s7-12 20-12 20 12 20 12-7 12-20 12S4 24 4 24z"/><circle cx="24" cy="24" r="6"/>',
    flow: '<rect x="3" y="18" width="11" height="12" rx="2.5"/><rect x="18.5" y="18" width="11" height="12" rx="2.5"/><rect x="34" y="18" width="11" height="12" rx="2.5"/><path d="M14 24h4.5M29.5 24H34"/>',
    target: '<circle cx="24" cy="24" r="18"/><circle cx="24" cy="24" r="11"/><circle cx="24" cy="24" r="4"/>',
    cycle: '<path d="M38.5 17A15.5 15.5 0 0 0 10.6 15.5"/><path d="M9.5 8.5v7.5H17"/><path d="M9.5 31a15.5 15.5 0 0 0 27.9 1.5"/><path d="M38.5 39.5V32H31"/>',
    search: '<circle cx="21" cy="21" r="12.5"/><path d="M30.5 30.5 42 42"/>',
    matrix: '<rect x="6" y="6" width="36" height="36" rx="4"/><path d="M24 6v36M6 24h36"/><circle cx="33" cy="15" r="3.2"/>',
    flask: '<path d="M18 5h12M20.5 5v14L9 39.5A3 3 0 0 0 11.7 44h24.6a3 3 0 0 0 2.7-4.5L27.5 19V5"/><path d="M14.5 31h19"/>',
    shield: '<path d="M24 4l16 6v12c0 10-7 18-16 22C15 40 8 32 8 22V10z"/><path d="M17 24l5 5 9-10"/>',
    sparkle: '<path d="M20 5l3.6 10.4L34 19l-10.4 3.6L20 33l-3.6-10.4L6 19l10.4-3.6z"/><path d="M36 29l1.9 5.1L43 36l-5.1 1.9L36 43l-1.9-5.1L29 36l5.1-1.9z"/>',
    doc: '<path d="M12 4h17l9 9v31H12z"/><path d="M29 4v9h9"/><path d="M18.5 28.5l4.5 4.5 8.5-9.5"/>',
    wrench: '<path d="M30 6a10 10 0 0 0-9.5 13.2L6 33.7a3.8 3.8 0 0 0 5.3 5.3l14.5-14.5A10 10 0 0 0 39 15l-6 2-2-2 2-6c-1-.6-2-1-3-1z"/>',
    chart: '<path d="M6 42h36M13 35V23M24 35V12M35 35V27"/>',
    people: '<circle cx="17" cy="16" r="6"/><circle cx="33" cy="18" r="5"/><path d="M5 40c1-8 6-12 12-12s11 4 12 12M28 30c6 0 11 3 12 10"/>',
    pencil: '<path d="M8 40l3.5-11L31 9.5a4 4 0 0 1 5.7 0l1.8 1.8a4 4 0 0 1 0 5.7L19 36.5z"/><path d="M27.5 13 35 20.5"/>',
    key: '<circle cx="15" cy="31" r="8"/><path d="M20.7 25.3 38 8M31 15l5 5M26.5 19.5l4 4"/>',
    check: '<circle cx="24" cy="24" r="18"/><path d="M16 24.5l5.5 5.5L32 19"/>',
    clock: '<circle cx="24" cy="24" r="18"/><path d="M24 13v11l7.5 5"/>',
    alert: '<path d="M24 5 44 41H4z"/><path d="M24 19v10M24 34.5v.5"/>',
    mic: '<rect x="17" y="4" width="14" height="24" rx="7"/><path d="M10 22a14 14 0 0 0 28 0M24 36v8M16 44h16"/>',
  }
  const METHOD_ICON = { gemba: 'eye', vsm: 'flow', bowler: 'target', kaizen: 'cycle', 'problem-solving': 'search', 'impact-effort': 'matrix', experiment: 'flask', sustainment: 'shield', 'ai-prototyping': 'sparkle' }
  const UNLOCK_ICON = { ai: 'sparkle', agent: 'sparkle', process: 'flow', policy: 'doc', tool: 'wrench', data: 'chart', people: 'people' }
  // Repeated kinds take the next unused alternate so every unlock has its own icon.
  const UNLOCK_ALT = { doc: ['key', 'shield', 'people'], sparkle: ['wrench', 'chart'], flow: ['matrix', 'cycle'], wrench: ['sparkle', 'flow'], chart: ['target', 'search'], people: ['check', 'key'], key: ['shield', 'check'] }
  const PILLAR_ICON = { ambition: 'target', visible: 'eye', design: 'pencil', learn: 'cycle' }
  const icon = (name, grad = false) => `<svg class="ico${grad ? ' grad' : ''}" viewBox="0 0 48 48">${ICON[name] ?? ICON.check}</svg>`
  const QUOTE_MARK = '<svg class="q-mark" viewBox="0 0 120 92"><path fill="url(#gTitle)" d="M0 92V58C0 26 15 7 45 0l7 13C35 19 27 31 26 46h21v46zm68 0V58c0-32 15-51 45-58l7 13c-17 6-25 18-26 33h21v46z"/></svg>'

  // ---------- motion ----------
  function fadeUp(e, t, t0, { d = 0.7, y = 26, x = 0, s0 = null } = {}) {
    if (!e) return
    const p = easeOut(prog(t, t0, d))
    e.style.opacity = p.toFixed(4)
    let tr = `translate(${((1 - p) * x).toFixed(2)}px, ${((1 - p) * y).toFixed(2)}px)`
    if (s0 != null) tr += ` scale(${lerp(s0, 1, p).toFixed(4)})`
    e.style.transform = tr
  }
  function pop(e, t, t0, { d = 0.65, s0 = 0.6 } = {}) {
    if (!e) return
    const p = prog(t, t0, CALM ? d * 1.25 : d)
    e.style.opacity = easeOut(clamp(p * 1.8)).toFixed(4)
    e.style.transform = `scale(${(CALM ? lerp(Math.max(s0, 0.9), 1, easeOut(p)) : lerp(s0, 1, easeBack(p))).toFixed(4)})`
  }
  function sweep(e, t, t0, d = 0.6) {
    if (!e) return
    const p = ease(prog(t, t0, d))
    e.style.opacity = p > 0 ? '1' : '0'
    e.style.transform = `scaleX(${p.toFixed(4)})`
  }

  // ---------- layout fitting (runs once) ----------
  function fitSize(apply, lo, hi, ok) {
    apply(hi)
    if (ok()) return hi
    let best = lo
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2
      apply(mid)
      if (ok()) { best = mid; lo = mid } else hi = mid
    }
    best = Math.floor(best * 2) / 2
    apply(best)
    return best
  }
  const fontOf = (e) => (v) => { e.style.fontSize = `${v}px` }
  const noOverflow = (e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1
  const rectOf = (e) => e.getBoundingClientRect()
  function shrinkWrap(e) {
    const r = document.createRange()
    r.selectNodeContents(e)
    const rects = [...r.getClientRects()]
    if (!rects.length) return
    const left = rectOf(e).left
    e.style.width = `${Math.ceil(Math.max(...rects.map((x) => x.right)) - left + 2)}px`
  }
  function warnIf(cond, msg) { if (cond) warnings.push(msg) }
  // The half of the frame a split layout leaves for the graphic (the presenter takes the other half).
  const half = (layout) => (layout === 'split-L' ? { x: 960 } : layout === 'split-R' ? { x: 120 } : null)
  // Width of the text itself (not its box).
  function rangeWidth(e) {
    const r = document.createRange()
    r.selectNodeContents(e)
    const rects = [...r.getClientRects()]
    return rects.length ? Math.max(...rects.map((x) => x.right)) - Math.min(...rects.map((x) => x.left)) : 0
  }
  // Fit one text box between font sizes and warn when even the smallest overflows.
  function fitText(e, lo, hi, what, ok = () => noOverflow(e)) {
    if (!e) return
    fitSize(fontOf(e), lo, hi, ok)
    warnIf(!ok(), `${what} overflows`)
  }

  // ---------- timeline ----------
  let TL = null
  let CHAPTERS = []
  const SC = []
  const cue = (S, name, fallback) => (S.cues && S.cues[name] != null ? S.cues[name] : fallback)
  const narrEnd = (S) => (S.lines.length ? S.lines.at(-1).end : S.end - 0.8)

  // Counting figures: "68%" counts up from 0; small or non-numeric displays just appear.
  function counterOf(display) {
    const m = String(display).match(/^([^\d]*?)(\d[\d,]*)(\.\d+)?(.*)$/)
    if (!m) return null
    const value = Number(`${m[2].replace(/,/g, '')}${m[3] ?? ''}`)
    if (!(value >= 10)) return null
    const dec = m[3] ? m[3].length - 1 : 0
    const comma = m[2].includes(',')
    return (p) => {
      const v = value * p
      let s = dec ? v.toFixed(dec) : String(Math.round(v))
      if (comma) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      return `${m[1]}${s}${m[4]}`
    }
  }

  // ---------- chapter label and progress ----------
  function chapterBar(root, S) {
    if (!S.data?.chapter) return null
    const box = el('div', 'chap', root)
    tx('div', 'chap-label', box, S.data.chapter, `screen.${S.id}.chapter`)
    const bar = el('div', 'chap-bar', box)
    const segs = CHAPTERS.map((c) => {
      const s = el('i', c.id === S.id ? 'on' : '', bar)
      return { c, fill: el('b', '', s) }
    })
    return {
      fit() { fitText(box.firstChild, 16, 24, `${S.id}: chapter label`, () => box.firstChild.scrollWidth <= 900) },
      anim(t) {
        fadeUp(box, t, S.w0 + 0.15, { y: -10, d: 0.45 })
        for (const { c, fill } of segs) fill.style.transform = `scaleX(${clamp((t - c.start) / Math.max(0.1, c.end - c.start)).toFixed(4)})`
      },
    }
  }

  // ---------- beats: each returns { el, fit(), anim(t, t0, t1) } ----------
  const BEAT = {}
  const W = (S, i, k) => `screen.${S.id}.beats[${i}].${k}`

  BEAT.statement = (b, S, c) => {
    const e = el('div', `beat st ${c.side}${b.variant === 'question' ? ' q' : ''}`)
    const disc = el('div', 'st-disc', e)
    disc.innerHTML = icon(b.icon ?? 'check')
    const text = tx('div', 'st-text display', e, b.text, W(S, c.i, 'text'), true)
    return {
      el: e,
      fit() { fitText(text, 44, 84, `${S.id}: statement`) },
      anim(t, t0) {
        pop(disc, t, t0 + 0.02, { d: 0.55, s0: 0.72 })
        fadeUp(text, t, t0 + 0.08, { y: 0, x: c.side === 'L' ? -40 : 40, d: 0.5 })
      },
    }
  }

  // A figure on a large panel: it opens full width with the number big, then settles to one side as the label and
  // source appear (a long hold), and consecutive figures alternate sides. Challenge stats are slate, results gradient.
  function figureBeat(b, S, c, { counter = false, cls = 'stat' } = {}) {
    const e = el('div', `beat fig ${cls} ${c.side}`)
    const panel = el('div', 'fig-panel', e)
    const num = tx('div', 'fv display', e, b.display, W(S, c.i, 'display'))
    const col = el('div', 'fig-col', e)
    const label = b.label ? tx('div', 'fl display', col, b.label, W(S, c.i, 'label'), true) : null
    const src = b.source ? tx('div', 'fs', e, b.source, W(S, c.i, 'source')) : null
    const count = counter ? counterOf(b.display) : null
    const hf = half(c.layout)
    const P = hf ? { top: 150, h: 440, w: 840, full: 840, x: hf.x } : { top: 150, h: 740, w: 820, full: 1680, x: c.side === 'L' ? 120 : 980 }
    if (hf) { Object.assign(col.style, { left: `${hf.x}px`, top: '610px', height: '190px', width: '840px' }); if (src) Object.assign(src.style, { left: `${hf.x}px`, top: '812px', width: '840px' }) }
    let nw = 1
    let nh = 1
    return {
      el: e,
      fit() {
        fitSize(fontOf(num), 110, 280, () => num.scrollWidth <= num.clientWidth + 1 && rangeWidth(num) <= P.w - 120)
        nw = rangeWidth(num)
        nh = num.offsetHeight
        if (label) fitText(label, 34, 60, `${S.id}: figure label`, () => col.scrollHeight <= col.clientHeight + 1 && label.scrollWidth <= label.clientWidth + 1)
        if (src) fitText(src, 16, 22, `${S.id}: source line`, () => src.scrollHeight <= src.clientHeight + 1 && src.scrollWidth <= src.clientWidth + 1)
      },
      anim(t, t0, t1) {
        const long = !hf && t1 - t0 >= 3.4
        const tp = long ? t0 + 1.15 : t0 - 1
        const p = long ? ease(prog(t, tp, 0.55)) : 1
        const left = lerp(hf ? P.x : 120, P.x, p)
        const width = lerp(P.full, P.w, p)
        panel.style.left = `${left.toFixed(2)}px`
        panel.style.width = `${width.toFixed(2)}px`
        panel.style.opacity = easeOut(prog(t, t0, 0.22)).toFixed(4)
        const s = lerp(Math.min(1.35, (P.full - 260) / nw), 1, p)
        num.style.left = `${(left + width / 2 - 840).toFixed(2)}px`
        num.style.top = `${(P.top + P.h / 2 - nh / 2).toFixed(2)}px`
        num.style.transform = `scale(${(s * lerp(0.86, 1, easeOut(prog(t, t0, 0.4)))).toFixed(4)})`
        num.style.opacity = easeOut(prog(t, t0 + 0.04, 0.3)).toFixed(4)
        if (count) num.textContent = count(easeOut(prog(t, t0 + 0.05, long ? 1.05 : 0.8)))
        fadeUp(label, t, tp + 0.25, { y: 22, d: 0.5 })
        fadeUp(src, t, tp + 0.45, { y: 0, d: 0.5 })
      },
    }
  }
  BEAT.stat = (b, S, c) => figureBeat(b, S, c, { cls: 'stat' })
  BEAT.metric = (b, S, c) => figureBeat(b, S, c, { counter: true, cls: 'metric' })

  BEAT.method = (b, S, c) => {
    const ms = S.data.methods ?? []
    const n = ms.length
    const e = el('div', 'beat mt')
    const hf = half(c.layout)
    const xs = ms.map((_, j) => (hf ? hf.x + 420 : n === 1 ? 960 : 300 + (j * 1320) / (n - 1)))
    if (hf) e.classList.add('solo')
    const path = el('div', 'mt-path', e)
    Object.assign(path.style, { left: `${xs[0]}px`, width: `${Math.max(0, xs[n - 1] - xs[0])}px` })
    const done = el('div', 'mt-done', e)
    Object.assign(done.style, { left: `${xs[0]}px`, width: `${Math.max(0, xs[b.index] - xs[0])}px` })
    const badges = ms.map((m, j) => {
      const d = el('div', `mt-badge ${j < b.index ? 'done' : j === b.index ? 'on' : 'next'}`, e)
      d.style.left = `${xs[j]}px`
      d.innerHTML = icon(METHOD_ICON[m.key] ?? 'check')
      return d
    })
    const m = ms[b.index] ?? {}
    const card = el('div', 'mt-card', e)
    const name = tx('div', 'mt-name display', card, m.name, `screen.${S.id}.methods[${b.index}].name`)
    const text = m.text ? tx('div', 'mt-text', card, m.text, `screen.${S.id}.methods[${b.index}].text`, true) : null
    return {
      el: e,
      fit() {
        // The callout sits under the active step and points at it.
        const left = hf ? hf.x + 40 : clamp(xs[b.index] - 380, 120, 1800 - 760)
        card.style.left = `${left}px`
        card.style.setProperty('--nx', `${xs[b.index] - left}px`)
        fitText(name, 40, 60, `${S.id}: method name`, () => card.scrollHeight <= card.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1)
        if (text) fitText(text, 26, 38, `${S.id}: method text`, () => card.scrollHeight <= card.clientHeight + 1)
      },
      anim(t, t0) {
        sweep(done, t, t0 - 0.2, 0.01)
        pop(badges[b.index], t, t0 + 0.02, { d: 0.6, s0: 0.62 })
        fadeUp(card, t, t0 + 0.06, { y: 26, d: 0.45 })
        fadeUp(text, t, t0 + 0.3, { y: 14, d: 0.45 })
      },
    }
  }

  // Icon-led beats with a long hold open centered (the icon and the title), then settle: the icon to its side and the
  // details beside it, so the picture changes while the line plays.
  function settle(t, t0, t1) {
    const long = t1 - t0 >= 3.8
    const tp = long ? t0 + 1.3 : t0 - 1
    return { tp, p: long ? ease(prog(t, tp, 0.6)) : 1 }
  }
  function iconMotion(node, t, t0, p, from, to) {
    const k = CALM ? easeOut(prog(t, t0 + 0.02, 0.75)) : easeBack(prog(t, t0 + 0.02, 0.6))
    node.style.left = `${lerp(from.x, to.x, p).toFixed(2)}px`
    node.style.top = `${lerp(from.y, to.y, p).toFixed(2)}px`
    node.style.transform = `scale(${(lerp(from.s, 1, p) * lerp(CALM ? 0.9 : 0.65, 1, k)).toFixed(4)})`
    node.style.opacity = easeOut(clamp(prog(t, t0, 0.6) * 1.8)).toFixed(4)
  }

  const usedUnlockIcons = new Map()
  BEAT.unlock = (b, S, c) => {
    const e = el('div', `beat ul ${c.side}`)
    const used = usedUnlockIcons.get(S.id) ?? new Set()
    usedUnlockIcons.set(S.id, used)
    const base = UNLOCK_ICON[b.kind] ?? 'key'
    const name = [base, ...(UNLOCK_ALT[base] ?? [])].find((k) => !used.has(k)) ?? base
    used.add(name)
    const tile = el('div', 'ul-tile', e)
    tile.innerHTML = icon(name)
    const ctitle = tx('div', 'ul-ctitle display', e, b.title, W(S, c.i, 'title'))
    const body = el('div', 'ul-body', e)
    const title = tx('div', 'ul-title display', body, b.title, W(S, c.i, 'title'))
    const text = b.text ? tx('div', 'ul-text', body, b.text, W(S, c.i, 'text'), true) : null
    const hf = half(c.layout)
    const mid = hf ? { x: hf.x, y: 170, s: 1 } : { x: 800, y: 170, s: 1.1 }
    const side = hf ? { x: hf.x, y: 170 } : { x: c.side === 'L' ? 120 : 1480, y: 340 }
    return {
      el: e,
      fit() {
        fitText(title, 44, 76, `${S.id}: unlock title`, () => title.scrollWidth <= title.clientWidth + 1 && title.scrollHeight <= 260)
        fitText(ctitle, 44, 84, `${S.id}: unlock title`, () => ctitle.scrollWidth <= ctitle.clientWidth + 1 && ctitle.scrollHeight <= ctitle.clientHeight + 1)
        if (text) fitText(text, 30, 48, `${S.id}: unlock text`, () => body.scrollHeight <= body.clientHeight + 1)
      },
      anim(t, t0, t1) {
        const { tp, p } = hf ? { tp: t0 - 1, p: 1 } : settle(t, t0, t1)
        iconMotion(tile, t, t0, p, mid, side)
        ctitle.style.opacity = Math.min(easeOut(prog(t, t0 + 0.12, 0.4)), 1 - p).toFixed(4)
        fadeUp(title, t, tp + 0.15, { y: 0, x: c.side === 'L' ? -36 : 36, d: 0.5 })
        fadeUp(text, t, tp + 0.4, { y: 18, d: 0.5 })
      },
    }
  }

  BEAT.power = (b, S, c) => {
    const e = el('div', `beat pw ${c.side}`)
    const disc = el('div', 'pw-disc', e)
    disc.innerHTML = icon(PILLAR_ICON[b.pillar] ?? 'check')
    const clead = tx('div', 'pw-clead display', e, b.lead, W(S, c.i, 'lead'))
    const body = el('div', 'pw-body', e)
    const lead = tx('div', 'pw-lead display', body, b.lead, W(S, c.i, 'lead'), true)
    const text = b.text ? tx('div', 'pw-text', body, b.text, W(S, c.i, 'text'), true) : null
    const hf = half(c.layout)
    const mid = hf ? { x: hf.x, y: 170, s: 1 } : { x: 790, y: 150, s: 1.05 }
    const side = hf ? { x: hf.x, y: 170 } : { x: c.side === 'L' ? 120 : 1460, y: 370 }
    return {
      el: e,
      fit() {
        fitText(lead, 44, 76, `${S.id}: pillar lead`, () => lead.scrollWidth <= lead.clientWidth + 1 && lead.scrollHeight <= 280)
        fitText(clead, 44, 84, `${S.id}: pillar lead`, () => clead.scrollWidth <= clead.clientWidth + 1 && clead.scrollHeight <= clead.clientHeight + 1)
        if (text) fitText(text, 30, 48, `${S.id}: pillar text`, () => body.scrollHeight <= body.clientHeight + 1)
      },
      anim(t, t0, t1) {
        const { tp, p } = hf ? { tp: t0 - 1, p: 1 } : settle(t, t0, t1)
        iconMotion(disc, t, t0, p, mid, side)
        clead.style.opacity = Math.min(easeOut(prog(t, t0 + 0.12, 0.4)), 1 - p).toFixed(4)
        fadeUp(lead, t, tp + 0.15, { y: 0, x: c.side === 'L' ? -36 : 36, d: 0.5 })
        fadeUp(text, t, tp + 0.4, { y: 18, d: 0.5 })
      },
    }
  }

  BEAT.speaker = (b, S, c) => {
    const e = el('div', 'beat sp')
    let photo = null
    if (b.photo?.url) {
      photo = el('div', 'sp-photo', e)
      el('img', '', photo).src = b.photo.url
    } else {
      e.insertAdjacentHTML('beforeend', QUOTE_MARK)
      photo = e.lastElementChild
      photo.classList.add('sp-mark')
    }
    const body = el('div', 'sp-body', e)
    const name = b.name || b.attribution ? tx('div', 'sp-name display', body, b.name ?? b.attribution, W(S, c.i, b.name ? 'name' : 'attribution')) : null
    const role = b.name && b.role ? tx('div', 'sp-role', body, b.role, W(S, c.i, 'role')) : null
    return {
      el: e,
      fit() { if (name) fitText(name, 40, 80, `${S.id}: speaker`, () => body.scrollHeight <= body.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1) },
      anim(t, t0) {
        pop(photo, t, t0 + 0.02, { d: 0.7, s0: 0.8 })
        fadeUp(name, t, t0 + 0.15, { y: 0, x: 36, d: 0.5 })
        fadeUp(role, t, t0 + 0.3, { y: 0, x: 36, d: 0.5 })
      },
    }
  }

  BEAT.quote = (b, S, c) => {
    const e = el('div', `beat qt ${c.side}`)
    e.insertAdjacentHTML('beforeend', QUOTE_MARK)
    const mark = e.lastElementChild
    const box = el('div', 'qt-box', e)
    // A calm pace shows a quote a sentence at a time, so a quote card may hold the pace's longer quote limit.
    const text = tx('blockquote', 'qt-text display', box, b.text, W(S, c.i, 'text'), Math.max(SCREEN_WORDS, TL.pace?.quoteWords ?? 0))
    const d = S.data
    const who = d.name ? [d.name, d.role].filter(Boolean).join(', ') : d.attribution
    const attr = who ? tx('div', 'qt-attr', e, who, W(S, c.i, 'attribution')) : null
    return {
      el: e,
      fit() { fitText(text, 40, 72, `${S.id}: quote`, () => box.scrollHeight <= box.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1) },
      anim(t, t0) {
        fadeUp(mark, t, t0 + 0.02, { y: 16, d: 0.45 })
        fadeUp(text, t, t0 + 0.08, { y: 20, d: 0.55 })
        fadeUp(attr, t, t0 + 0.35, { y: 0, d: 0.5 })
      },
    }
  }

  BEAT.artifact = (b, S, c) => {
    const e = el('div', 'beat af')
    const frame = el('div', 'af-frame', e)
    const img = el('img', '', frame)
    img.src = b.media?.url ?? ''
    const foot = el('div', 'af-foot', e)
    const tag = tx('span', 'af-tag', foot, b.label, W(S, c.i, 'label'))
    const cap = b.media?.caption ? tx('span', 'af-cap', foot, b.media.caption, W(S, c.i, 'media.caption')) : null
    return {
      el: e,
      fit() { if (cap) fitText(cap, 18, 26, `${S.id}: artifact caption`, () => foot.scrollWidth <= foot.clientWidth + 1) },
      anim(t, t0, t1) {
        fadeUp(frame, t, t0, { y: 0, s0: 0.97, d: 0.45 })
        // A slow push in toward the upper left, where slides carry their titles.
        const p = ease(prog(t, t0, Math.max(2, t1 - t0 + 0.5)))
        img.style.transform = `translate(${(18 * p).toFixed(2)}px, ${(10 * p).toFixed(2)}px) scale(${lerp(1, 1.07, p).toFixed(4)})`
        fadeUp(tag, t, t0 + 0.25, { y: 10, d: 0.4 })
        fadeUp(cap, t, t0 + 0.35, { y: 10, d: 0.4 })
      },
    }
  }

  // A presenter on screen: the brand and title beside the take on the hook, the speaker alone for the ask.
  BEAT.presenter = (b, S, c) => {
    const e = el('div', 'beat pr')
    let brand = null
    let title = null
    if (b.brand && S.data) {
      brand = el('div', 'pr-brand', e)
      el('img', 'hk-logo', brand).src = '/assets/logo.png'
      tx('div', 'hk-label', brand, S.data.label, `screen.${S.id}.label`)
      title = tx('div', 'pr-title display gtext', brand, S.data.title, `screen.${S.id}.title`)
    }
    return {
      el: e,
      fit() { if (title) fitText(title, 34, 52, `${S.id}: title`, () => title.scrollWidth <= title.clientWidth + 1 && brand.scrollHeight <= 560) },
      anim(t, t0) { fadeUp(brand, t, t0 + 0.15, { y: 0, x: -30, d: 0.5 }) },
    }
  }

  // The CI lesson beside the presenter (or alone), revealed part by part with the speech.
  BEAT.lesson = (b, S, c) => {
    const e = el('div', 'beat ls')
    const box = el('div', 'ls-box', e)
    const hf = half(c.layout)
    if (hf) Object.assign(box.style, { left: `${hf.x}px`, width: '840px' })
    const eb = tx('div', 'ls-eyebrow', box, b.label, W(S, c.i, 'label'))
    const parts = b.parts.map((p, j) => tx('div', 'ls-part display', box, p, `${W(S, c.i, 'parts')}[${j}]`, true))
    return {
      el: e,
      fit() { warnIf(!fitSize((v) => parts.forEach((x) => (x.style.fontSize = `${v}px`)), 34, 64, () => box.scrollHeight <= box.clientHeight + 1), `${S.id}: lesson overflows`) },
      anim(t, t0) {
        fadeUp(eb, t, t0 + 0.05, { y: 12, d: 0.4 })
        parts.forEach((p, j) => fadeUp(p, t, j === 0 ? t0 + 0.15 : (b.partTimes?.[j - 1] ?? t0 + 1 + j) - 0.1, { y: 18, d: 0.45 }))
      },
    }
  }

  // ---------- composite screens: one screen that builds part by part as the narration reaches each part ----------
  // b.partTimes[j] is when part j appears (resolved from the script's cues); without one, parts share the beat's time.
  const partTime = (b, j, n, t0, t1) => b.partTimes?.[j] ?? t0 + j * Math.max(0.6, (t1 - t0 - 1) / Math.max(1, n))
  // One font size for a set of boxes (rows or tiles read as one table); true when they all fit.
  const fitAll = (els, lo, hi, ok) => {
    fitSize((v) => els.forEach((x) => (x.style.fontSize = `${v}px`)), lo, hi, ok)
    return ok()
  }

  // The CI method path: every step on one line, each lit in turn, with the lit step's detail in a card below it.
  BEAT.path = (b, S, c) => {
    const e = el('div', 'beat pa')
    const n = b.steps.length
    const xs = b.steps.map((_, j) => (n === 1 ? 960 : 300 + (j * 1320) / (n - 1)))
    const track = el('div', 'pa-track', e)
    Object.assign(track.style, { left: `${xs[0]}px`, width: `${Math.max(0, xs[n - 1] - xs[0])}px` })
    const done = el('div', 'pa-done', e)
    Object.assign(done.style, { left: `${xs[0]}px`, width: `${Math.max(0, xs[n - 1] - xs[0])}px` })
    const colW = n === 1 ? 600 : Math.min(420, 1320 / (n - 1) - 24)
    const steps = b.steps.map((s, j) => {
      const badge = el('div', 'pa-badge', e)
      badge.style.left = `${xs[j]}px`
      badge.innerHTML = icon(METHOD_ICON[s.key] ?? 'check')
      const lit = el('div', 'pa-lit', badge)
      lit.innerHTML = icon(METHOD_ICON[s.key] ?? 'check')
      const name = tx('div', 'pa-name display', e, s.name, `${W(S, c.i, 'steps')}[${j}].name`)
      Object.assign(name.style, { left: `${xs[j] - colW / 2}px`, width: `${colW}px` })
      const card = s.text ? el('div', 'pa-card', e) : null
      const text = card ? tx('div', 'pa-text', card, s.text, `${W(S, c.i, 'steps')}[${j}].text`, 20) : null
      return { badge, lit, name, card, text }
    })
    return {
      el: e,
      fit() {
        const names = steps.map((s) => s.name)
        warnIf(!fitAll(names, 28, 44, () => names.every((x) => x.scrollWidth <= x.clientWidth + 1 && x.scrollHeight <= x.clientHeight + 1)), `${S.id}: method names overflow`)
        steps.forEach((s, j) => {
          if (!s.card) return
          const left = clamp(xs[j] - 400, 120, 1800 - 800)
          s.card.style.left = `${left}px`
          s.card.style.setProperty('--nx', `${xs[j] - left}px`)
        })
        const cards = steps.filter((s) => s.card)
        if (cards.length) warnIf(!fitAll(cards.map((s) => s.text), 28, 40, () => cards.every((s) => s.card.scrollHeight <= s.card.clientHeight + 1)), `${S.id}: method detail overflows`)
      },
      anim(t, t0, t1) {
        fadeUp(track, t, t0, { y: 0, d: 0.4 })
        const times = steps.map((_, j) => partTime(b, j, n, t0, t1))
        let reached = -1
        steps.forEach((s, j) => {
          const tp = times[j]
          fadeUp(s.badge, t, t0 + 0.05 + j * 0.06, { y: 14, d: 0.4 })
          fadeUp(s.name, t, t0 + 0.12 + j * 0.06, { y: 10, d: 0.4 })
          pop(s.lit, t, tp, { d: 0.6, s0: 0.7 })
          s.name.classList.toggle('on', t >= tp)
          if (t >= tp) reached = j
          if (s.card) {
            // In when its step lights, out when the next one does.
            const next = j + 1 < n ? times[j + 1] : Infinity
            const a = clamp(Math.min(easeOut(prog(t, tp + 0.15, 0.4)), 1 - easeOut(prog(t, next - 0.1, 0.25))))
            s.card.style.opacity = a.toFixed(4)
            s.card.style.transform = `translateY(${((1 - a) * 16).toFixed(2)}px)`
          }
        })
        const k = Math.max(0, reached)
        const span = xs[n - 1] - xs[0]
        const p = reached < 0 ? 0 : span ? (lerp(k ? xs[k - 1] : xs[0], xs[k], ease(prog(t, times[k], 0.5))) - xs[0]) / span : 1
        done.style.transform = `scaleX(${p.toFixed(4)})`
      },
    }
  }

  // What changed: Before | Now rows, each added as the narration reaches it.
  BEAT.changes = (b, S, c) => {
    const e = el('div', 'beat cg')
    const n = b.rows.length
    const gapY = 18
    const h = Math.min(170, (612 - gapY * (n - 1)) / n)
    // Rows sit centered between the chapter label and the captions; the column heads sit just above them.
    const top = 268 + (612 - (n * h + gapY * (n - 1))) / 2
    const heads = el('div', 'cg-heads', e)
    heads.style.top = `${top - 90}px`
    const hb = tx('div', 'cg-head before', heads, b.heads[0], `${W(S, c.i, 'heads')}[0]`)
    const hn = tx('div', 'cg-head now', heads, b.heads[1], `${W(S, c.i, 'heads')}[1]`)
    const rows = b.rows.map((r, j) => {
      const row = el('div', 'cg-row', e)
      Object.assign(row.style, { top: `${top + j * (h + gapY)}px`, height: `${h}px` })
      const bc = el('div', 'cg-cell before', row)
      const bt = tx('div', 'cg-text', bc, r.before, `${W(S, c.i, 'rows')}[${j}].before`, true)
      el('i', '', el('div', 'cg-chev', row))
      const nc = el('div', 'cg-cell now', row)
      const nt = tx('div', 'cg-text display', nc, r.now, `${W(S, c.i, 'rows')}[${j}].now`, true)
      return { row, bc, nc, bt, nt }
    })
    return {
      el: e,
      fit() {
        const texts = rows.flatMap((r) => [r.bt, r.nt])
        warnIf(!fitAll(texts, 24, 44, () => rows.every((r) => [r.bc, r.nc].every((x) => x.scrollHeight <= x.clientHeight + 1 && x.scrollWidth <= x.clientWidth + 1))), `${S.id}: a Before | Now row overflows`)
      },
      anim(t, t0, t1) {
        fadeUp(hb, t, t0 + 0.05, { y: -10, d: 0.4 })
        fadeUp(hn, t, t0 + 0.12, { y: -10, d: 0.4 })
        rows.forEach((r, j) => {
          const tp = partTime(b, j, n, t0, t1)
          fadeUp(r.bc, t, tp, { x: -30, y: 0, d: 0.45 })
          fadeUp(r.row.querySelector('.cg-chev'), t, tp + 0.2, { x: -12, y: 0, d: 0.35 })
          fadeUp(r.nc, t, tp + 0.35, { x: 30, y: 0, d: 0.5 })
        })
      },
    }
  }

  // The results board: every hero result on one screen, each lit as the narration says it.
  BEAT.board = (b, S, c) => {
    const e = el('div', 'beat bd')
    const n = b.tiles.length
    const gapX = 40
    const w = (1680 - gapX * (n - 1)) / n
    const tiles = b.tiles.map((x, j) => {
      const slot = el('div', 'bd-slot', e)
      Object.assign(slot.style, { left: `${120 + j * (w + gapX)}px`, width: `${w}px` })
      const tile = el('div', 'bd-tile', slot)
      const num = tx('div', 'bd-num display', tile, x.display, `${W(S, c.i, 'tiles')}[${j}].display`)
      const label = tx('div', 'bd-label', tile, x.label, `${W(S, c.i, 'tiles')}[${j}].label`, true)
      return { slot, tile, num, label, count: counterOf(x.display) }
    })
    const src = b.source ? tx('div', 'bd-src', e, b.source, W(S, c.i, 'source')) : null
    return {
      el: e,
      fit() {
        warnIf(!fitAll(tiles.map((x) => x.num), 80, 190, () => tiles.every((x) => rangeWidth(x.num) <= w - 70)), `${S.id}: a result figure is too wide`)
        const labels = tiles.map((x) => x.label)
        warnIf(!fitAll(labels, 26, 42, () => labels.every((x) => x.scrollHeight <= x.clientHeight + 1 && x.scrollWidth <= x.clientWidth + 1)), `${S.id}: a result label overflows`)
        if (src) fitText(src, 16, 22, `${S.id}: source line`, () => src.scrollWidth <= src.clientWidth + 1)
      },
      anim(t, t0, t1) {
        tiles.forEach((x, j) => {
          const tp = partTime(b, j, n, t0, t1)
          fadeUp(x.slot, t, t0 + j * 0.06, { y: 16, d: 0.4 })
          pop(x.tile, t, tp, { d: 0.6, s0: 0.82 })
          if (x.count) x.num.textContent = t >= tp ? x.count(easeOut(prog(t, tp + 0.05, 0.9))) : x.count(0)
          fadeUp(x.label, t, tp + 0.25, { y: 14, d: 0.45 })
        })
        fadeUp(src, t, partTime(b, 0, n, t0, t1) + 0.6, { y: 0, d: 0.5 })
      },
    }
  }

  // Before and after as two bars, with the change as a badge: the answer to a hook that opened on the before figure.
  BEAT.compare = (b, S, c) => {
    const e = el('div', 'beat cp')
    const maxV = Math.max(b.before.value, b.after.value)
    const barW = (v) => Math.max(70, (760 * v) / maxV)
    const bars = [b.before, b.after].map((x, j) => {
      const row = el('div', `cp-row ${j ? 'now' : 'before'}`, e)
      row.style.top = `${j ? 540 : 290}px`
      const label = tx('div', 'cp-label', row, x.label, W(S, c.i, `${j ? 'after' : 'before'}.label`))
      const bar = el('div', 'cp-bar', row)
      bar.style.width = `${barW(x.value)}px`
      const value = tx('div', 'cp-value display', row, x.display, W(S, c.i, `${j ? 'after' : 'before'}.display`))
      value.style.left = `${250 + barW(x.value) + 28}px`
      return { row, label, bar, value }
    })
    const badge = el('div', 'cp-badge', e)
    const bnum = tx('div', 'cp-bnum display', badge, b.badge.display, W(S, c.i, 'badge.display'))
    const blabel = b.badge.label ? tx('div', 'cp-blabel', e, b.badge.label, W(S, c.i, 'badge.label'), true) : null
    return {
      el: e,
      fit() {
        bars.forEach((x) => fitText(x.value, 48, 84, `${S.id}: comparison figure`, () => x.value.scrollWidth <= x.value.clientWidth + 1))
        fitText(bnum, 56, 112, `${S.id}: change badge`, () => rangeWidth(bnum) <= 236)
        if (blabel) fitText(blabel, 26, 38, `${S.id}: change label`, () => blabel.scrollHeight <= blabel.clientHeight + 1)
      },
      anim(t, t0, t1) {
        bars.forEach((x, j) => {
          const tp = partTime(b, j, 2, t0, t1)
          fadeUp(x.label, t, tp, { y: 0, x: -20, d: 0.4 })
          sweep(x.bar, t, tp + 0.1, 0.8)
          fadeUp(x.value, t, tp + 0.7, { y: 0, x: -16, d: 0.4 })
        })
        const tb = partTime(b, 1, 2, t0, t1) + 0.3
        pop(badge, t, tb, { d: 0.6, s0: 0.7 })
        fadeUp(blabel, t, tb + 0.2, { y: 14, d: 0.45 })
      },
    }
  }

  // Where the take goes for a beat's layout: a frame the encoder composites the take into (or, for a voice-only take,
  // a waveform card), with the name and role under the speaker.
  const PRESENTER_LAYOUTS = ['hook', 'speaker', 'split-L', 'split-R', 'inset']
  function presenterFrame(host, b, S, i) {
    const P = TL.presenter
    const r = P?.rects?.[b.layout]
    if (!r) return null
    const f = el('div', `pf ${P.kind} ${b.layout}`, host)
    Object.assign(f.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })
    let bars = []
    let eb = null
    if (P.kind === 'audio') {
      if (b.layout !== 'inset' && P.ownWords) eb = tx('div', 'pf-eyebrow', f, P.ownWords, W(S, i, 'ownWords'))
      el('div', 'pf-mic', f).innerHTML = icon('mic')
      const wave = el('div', 'pf-wave', f)
      bars = Array.from({ length: b.layout === 'inset' ? 14 : 32 }, () => el('i', '', wave))
    }
    const label = ['hook', 'speaker'].includes(b.layout) && P.label ? tx('div', 'pf-label', host, P.label, W(S, i, 'presenter')) : null
    if (label) Object.assign(label.style, { left: `${r.x}px`, top: `${r.y + r.h + 20}px`, width: `${r.w}px` })
    return {
      anim(t, t0) {
        fadeUp(f, t, t0, { y: 0, s0: 0.985, d: 0.3 })
        fadeUp(eb, t, t0 + 0.15, { y: 10, d: 0.4 })
        fadeUp(label, t, t0 + 0.2, { y: 10, d: 0.4 })
        if (bars.length) {
          const k = Math.floor(t * (TL.fps ?? 30))
          bars.forEach((bar, j) => {
            const v = P.env?.[Math.max(0, k - (j % 5))] ?? 0
            const shape = 0.35 + 0.65 * Math.abs(Math.sin(j * 1.7 + 0.5))
            bar.style.transform = `scaleY(${(0.08 + 0.92 * v * shape).toFixed(3)})`
          })
        }
      },
    }
  }

  // ---------- scenes: each returns { root, fit(), anim(t), cover? } ----------
  const B = {}

  // Sides alternate across the whole video, so consecutive beats never share a layout, even across a scene change.
  let flip = 0
  // A scene that plays its beats one at a time: each covers the last (beats are opaque), then the last is hidden.
  function beatScene(S, { cls = '' } = {}) {
    const root = el('div', `scene beats ${cls}`)
    const host = el('div', 'beat-host', root)
    // At a calm pace the parts of one quote stay on one side instead of flipping between light and dark cards.
    let quoteSide = null
    const views = (S.beats ?? []).map((b, i) => {
      const build = BEAT[b.type]
      const alternating = ['statement', 'metric', 'unlock', 'power', 'quote'].includes(b.type)
      const keep = CALM && b.type === 'quote' && quoteSide
      const side = keep ? quoteSide : alternating ? (flip++ % 2 ? 'R' : 'L') : 'L'
      if (b.type === 'quote') quoteSide = side
      if (!build) { warnings.push(`${S.id}: no layout for beat type '${b.type}'`); return null }
      const v = build(b, S, { i, side, layout: b.layout ?? 'full' })
      host.appendChild(v.el)
      v.el.dataset.beat = String(i)
      if (b.layout && b.layout !== 'full') v.el.classList.add(`lay-${b.layout}`)
      const pf = PRESENTER_LAYOUTS.includes(b.layout) ? presenterFrame(v.el, b, S, i) : null
      return { b, v, pf }
    }).filter(Boolean)
    const chap = chapterBar(root, S)
    return {
      root,
      views,
      fit() {
        for (const { v } of views) {
          v.el.style.visibility = 'visible'
          try { v.fit() } catch (e) { errors.push(`${S.id} beat fit: ${e.message}`) }
          v.el.style.visibility = ''
        }
        chap?.fit()
      },
      anim(t) {
        chap?.anim(t)
        views.forEach(({ b, v, pf }, i) => {
          const t0 = i === 0 ? S.w0 + 0.05 : b.t - 0.12
          const next = views[i + 1]
          const t1 = next ? next.b.t - 0.12 : S.end
          const vin = i === 0 ? 1 : easeOut(prog(t, t0, FADE))
          const gone = next && t >= t1 + FADE + 0.02
          const a = gone ? 0 : vin
          show(v.el, a)
          if (a <= 0) return
          // A continuation keeps its graphic settled while the layout changes around it.
          const ta = b.cont ? t0 - 10 : t0
          v.anim(t, ta, b.cont ? t1 : t1)
          pf?.anim(t, t0)
        })
      },
    }
  }

  B.challenge = (S) => beatScene(S)
  B.before = (S) => beatScene(S, { cls: 'before' })
  B.approach = (S) => beatScene(S)
  B.unlocks = (S) => beatScene(S)
  B.results = (S) => beatScene(S)
  B.quote = (S) => beatScene(S, { cls: 'quote' })
  B.power = (S) => beatScene(S, { cls: 'dark' })
  B.outro = (S) => beatScene(S, { cls: 'outro' })

  B.hook = (S) => {
    // A presenter cut opens on the presenter (a beat scene); a narrated cut opens on the hook frame.
    if (S.beats?.[0]?.type === 'presenter') return beatScene(S, { cls: 'hook' })
    const d = S.data
    const b = S.beats?.[0] ?? {}
    const root = el('div', 'scene hook')
    const art = el('div', 'hk-art', root)
    el('img', '', art).src = '/assets/hero.jpg'
    const brand = el('div', 'hk-brand', root)
    const logo = el('img', 'hk-logo', brand)
    logo.src = '/assets/logo.png'
    const label = tx('div', 'hk-label', brand, d.label, `screen.${S.id}.label`)
    const title = tx('div', 'hk-title display', brand, d.title, `screen.${S.id}.title`)
    const main = el('div', `hk-main ${b.kind === 'stat' ? 'stat' : 'text'}`, root)
    let num = null
    let flabel = null
    let src = null
    let text = null
    if (b.kind === 'stat' && b.stat) {
      num = tx('div', 'hk-num display gtext', main, b.stat.display, `screen.${S.id}.beats[0].stat.display`)
      flabel = b.stat.label ? tx('div', 'hk-flabel', main, b.stat.label, `screen.${S.id}.beats[0].stat.label`, true) : null
      src = b.stat.source ? tx('div', 'hk-src', root, b.stat.source, `screen.${S.id}.beats[0].stat.source`) : null
    } else if (b.text) {
      text = tx('div', 'hk-text display', main, b.text, `screen.${S.id}.beats[0].text`, true)
    }
    const q = b.question ? tx('div', 'hk-q display gtext', main, b.question, `screen.${S.id}.beats[0].question`, true) : null
    return {
      root,
      fit() {
        fitText(title, 24, 36, `${S.id}: title`, () => title.scrollHeight <= 100 && title.scrollWidth <= title.clientWidth + 1)
        if (num) { fitSize(fontOf(num), 120, 300, () => rangeWidth(num) <= main.clientWidth - 6); shrinkWrap(num) }
        const roomy = () => main.scrollHeight <= main.clientHeight + 1 && main.scrollWidth <= main.clientWidth + 1
        if (q) { fitText(q, 60, b.kind === 'stat' ? 110 : 150, `${S.id}: hook question`, () => q.scrollWidth <= q.clientWidth + 1 && q.scrollHeight <= (b.kind === 'stat' ? 140 : 340)); shrinkWrap(q) }
        if (flabel) fitText(flabel, 30, 54, `${S.id}: hook label`, () => flabel.scrollWidth <= flabel.clientWidth + 1 && flabel.scrollHeight <= 140)
        if (text) fitText(text, 44, 82, `${S.id}: hook`, roomy)
        // The figure gives way when the label and the question need the room.
        if (num && !roomy()) { fitSize(fontOf(num), 120, parseFloat(num.style.fontSize), roomy); num.style.width = ''; shrinkWrap(num) }
        warnIf(!roomy(), `${S.id}: hook overflows`)
        if (src) fitText(src, 16, 22, `${S.id}: source line`, () => src.scrollWidth <= src.clientWidth + 1)
      },
      anim(t) {
        const qt = cue(S, 'question', null)
        art.style.opacity = easeOut(prog(t, 0, 0.6)).toFixed(4)
        art.firstChild.style.transform = `scale(${lerp(1.08, 1, ease(prog(t, 0, S.end + 1))).toFixed(5)})`
        pop(num, t, 0.02, { d: 0.55, s0: 0.8 })
        fadeUp(text, t, 0.02, { y: 18, d: 0.45 })
        fadeUp(flabel, t, 0.45, { y: 18, d: 0.5 })
        fadeUp(src, t, 0.75, { y: 0, d: 0.5 })
        fadeUp(brand, t, 0.2, { y: -10, d: 0.5 })
        if (q) fadeUp(q, t, qt != null ? qt - 0.1 : S.end, { y: 24, d: 0.45 })
      },
    }
  }

  B.close = (S) => {
    const d = S.data
    const b = (S.beats ?? []).find((x) => x.type === 'lesson')
    const root = el('div', 'scene close')
    const hero = el('div', 'cl-hero', root)
    el('img', '', hero).src = '/assets/hero.jpg'
    const logo = el('img', 'cl-logo', root)
    logo.src = '/assets/logo.png'
    const block = el('div', 'cl-block', root)
    const label = tx('div', 'cl-brand', block, d.label, `screen.${S.id}.label`)
    const title = tx('div', 'cl-title display gtext', block, d.title, `screen.${S.id}.title`)
    const body = el('div', 'cl-body', root)
    const eyebrow = b ? tx('div', 'cl-eyebrow', body, b.label, `screen.${S.id}.beats[0].label`) : null
    const parts = b ? b.parts.map((p, j) => tx('div', 'cl-part display', body, p, `screen.${S.id}.beats[0].parts[${j}]`, true)) : []
    const headline = !b && d.headline ? tx('div', 'cl-part display', body, d.headline, `screen.${S.id}.headline`, true) : null
    const copy = d.copyright ? tx('div', 'c-copy', root, d.copyright, `screen.${S.id}.copyright`) : null
    return {
      root,
      fit() {
        fitText(title, 32, 56, `${S.id}: title`, () => title.scrollHeight <= 150 && title.scrollWidth <= 1500)
        shrinkWrap(title)
        const all = [...parts, headline].filter(Boolean)
        if (all.length) warnIf(!fitSize((v) => all.forEach((x) => (x.style.fontSize = `${v}px`)), 36, 62, () => body.scrollHeight <= body.clientHeight + 1), `${S.id}: lesson overflows`)
      },
      anim(t) {
        const a0 = S.w0
        // A long close changes picture halfway: the hero band yields and the lesson takes the frame.
        const shiftAt = b?.partTimes?.length ? b.partTimes.at(-1) - 0.2 : S.start + 3.5
        const p = S.end - S.start > 6 && parts.length ? ease(prog(t, shiftAt, 0.8)) : 0
        hero.style.height = `${lerp(450, 170, p).toFixed(2)}px`
        block.style.visibility = p > 0.98 ? 'hidden' : ''
        body.style.transform = `translateY(${(-220 * p).toFixed(2)}px)`
        hero.firstChild.style.transform = `scale(${lerp(1, 1.05, ease(prog(t, a0, S.end - a0 + 1))).toFixed(5)})`
        fadeUp(logo, t, a0 + 0.25, { y: 12 })
        fadeUp(label, t, a0 + 0.35, { y: 12 })
        fadeUp(title, t, a0 + 0.45, { y: 18, d: 0.7 })
        block.style.opacity = (1 - p).toFixed(4)
        fadeUp(eyebrow, t, a0 + 0.55, { y: 12 })
        fadeUp(headline, t, a0 + 0.7, { y: 18 })
        parts.forEach((p, j) => fadeUp(p, t, j === 0 ? a0 + 0.7 : (b.partTimes?.[j - 1] ?? a0 + 0.7 + j) - 0.1, { y: 20, d: 0.5 }))
        fadeUp(copy, t, Math.max(a0 + 1.2, narrEnd(S) + 0.2), { y: 0 })
      },
    }
  }

  B.clip = (S) => {
    const d = S.data
    const root = el('div', 'scene')
    el('div', 'fill grad-card', root)
    const r = S.clip.rect
    const frame = el('div', 'clip-frame', root)
    Object.assign(frame.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })
    const side = el('div', 'clip-side', root)
    const eb = d.eyebrow ? tx('div', 'eyebrow', side, d.eyebrow, `screen.${S.id}.eyebrow`) : null
    side.insertAdjacentHTML('beforeend', QUOTE_MARK)
    const mark = side.lastElementChild
    const name = d.name || d.attribution ? tx('div', 'cs-name display', side, d.name ?? d.attribution, `screen.${S.id}.${d.name ? 'name' : 'attribution'}`) : null
    const role = d.name && d.role ? tx('div', 'cs-role', side, d.role, `screen.${S.id}.role`) : null
    return {
      root,
      fit() {
        if (name) fitSize(fontOf(name), 26, 40, () => side.scrollHeight <= side.clientHeight + 1 && name.scrollWidth <= name.clientWidth + 1)
        warnIf(side.scrollHeight > side.clientHeight + 1, `${S.id}: attribution overflows`)
      },
      anim(t) {
        const a0 = S.w0
        fadeUp(frame, t, a0 + 0.05, { y: 24, s0: 0.97, d: 0.8 })
        fadeUp(eb, t, a0 + 0.4, { y: 14 })
        fadeUp(mark, t, a0 + 0.55, { y: 14 })
        fadeUp(name, t, a0 + 0.7, { y: 14 })
        fadeUp(role, t, a0 + 0.85, { y: 14 })
      },
    }
  }

  // ---------- frame ----------
  function show(e, a) {
    e.style.opacity = a.toFixed(4)
    e.style.visibility = a > 0.0005 ? 'visible' : 'hidden'
  }
  let capText = null
  function updCaptions(t) {
    const cap = $('#cap')
    if (!captionsOn) { cap.style.visibility = 'hidden'; return }
    cap.style.visibility = 'visible'
    const cs = TL.captions
    let c = null
    let end = 0
    for (let i = 0; i < cs.length; i++) {
      const n = cs[i + 1]
      const e = n && n.start - cs[i].end < 0.75 ? n.start : cs[i].end + 0.35
      if (t >= cs[i].start - 0.05 && t < e) { c = cs[i]; end = e; break }
    }
    if (!c) { cap.style.opacity = '0'; return }
    if (capText !== c.text) { cap.textContent = c.text; capText = c.text }
    cap.style.opacity = Math.min(prog(t, c.start - 0.05, 0.12), 1 - prog(t, end - 0.12, 0.12)).toFixed(3)
  }

  function frame(t) {
    for (let i = 0; i < SC.length; i++) {
      const S = SC[i]
      const next = SC[i + 1]
      const visible = t >= S.w0 && (!next || t < next.w0 + next.coverDur)
      if (!visible) { show(S.view.root, 0); continue }
      const a = i === 0 ? 1 : easeOut(prog(t, S.w0, S.coverDur))
      show(S.view.root, a)
      try { S.view.anim(t) } catch (e) { if (errors.length < 50) errors.push(`${S.id} @${t.toFixed(2)}: ${e.message}`) }
    }
    const mk = $('#marker')
    if (TL.marker) show(mk, easeOut(prog(t, 0.3, 0.5)))
    updCaptions(t)
    $('#black').style.opacity = ease(prog(t, TL.duration - 0.8, 0.75)).toFixed(4)
  }

  const blockWords = (s) => (String(s).match(/[\p{L}\p{N}][\p{L}\p{N}'.,%$+~-]*/gu) ?? []).length
  function checkBounds() {
    for (const S of SC) {
      for (const e of $$('[data-w]', S.view.root)) {
        const beat = e.closest('.beat')
        if (beat) beat.style.visibility = 'visible'
        const r = rectOf(e)
        if (beat) beat.style.visibility = ''
        if (!r.width || !r.height) continue
        if (r.left < -1 || r.right > 1921 || r.top < -1 || r.bottom > 1081) warnings.push(`${e.dataset.w}: outside the frame`)
        else if (!['close'].includes(S.type) && r.bottom > SAFE_BOTTOM + 2) warnings.push(`${e.dataset.w}: reaches into the caption area (bottom ${Math.round(r.bottom)}px)`)
        if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline') warnings.push(`${e.dataset.w}: text wider than its box`)
      }
      // One idea per screen: a block of text the viewer reads at once stays within the word limit.
      for (const e of $$('[data-block]', S.view.root)) {
        const n = blockWords(e.textContent)
        const limit = Number(e.dataset.block) > 1 ? Number(e.dataset.block) : SCREEN_WORDS
        if (n > limit) warnings.push(`${e.dataset.w}: ${n} words on screen at once (limit ${limit}); add a shorter screen form`)
      }
    }
  }

  async function setup() {
    TL = await (await fetch('/timeline.json', { cache: 'no-store' })).json()
    SCREEN_WORDS = TL.screenWords ?? SCREEN_WORDS
    FADE = TL.pace?.fade ?? FADE
    CALM = !!TL.pace?.calm
    CHAPTERS = TL.scenes.filter((S) => !['hook', 'close', 'clip'].includes(S.type) && S.data?.chapter).map((S) => ({ id: S.id, start: S.start, end: S.end }))
    const host = $('#scenes')
    TL.scenes.forEach((S, i) => {
      S.w0 = i === 0 ? 0 : S.start - LEAD
      const build = B[S.type]
      if (!build) { warnings.push(`no layout for scene type '${S.type}'`); S.view = { root: el('div', 'scene', host), anim() {}, fit() {} }; S.coverDur = 0.5; SC.push(S); return }
      S.view = build(S)
      S.coverDur = S.view.cover ?? 0.5
      S.view.root.dataset.scene = S.id
      host.appendChild(S.view.root)
      SC.push(S)
    })
    if (TL.marker) $('#marker span').textContent = TL.marker
    else $('#marker').remove()
    await document.fonts.ready
    const want = ['300 40px', '600 40px', '400 40px'].flatMap((w) => [`${w} "Segoe Sans Display"`, `${w} "Segoe Sans Text"`])
    await Promise.all(want.map((f) => document.fonts.load(f).catch(() => null)))
    await Promise.all($$('img').map((im) => (im.complete ? null : new Promise((r) => { im.onload = r; im.onerror = () => { warnings.push(`image failed: ${im.src}`); r() } }))))
    for (const S of SC) {
      S.view.root.style.visibility = 'visible'
      try { S.view.fit() } catch (e) { errors.push(`${S.id} fit: ${e.message}`) }
      S.view.root.style.visibility = ''
    }
    checkBounds()
    frame(0)
    return true
  }

  // QA stills: one per beat, while it holds, plus the close.
  function shots() {
    const out = []
    for (const S of SC) {
      if (S.type === 'close') { out.push({ t: Math.min(TL.duration - 1.0, S.start + 2.4), label: S.id }); continue }
      const views = S.view.views
      if (!views?.length) { out.push({ t: (Math.max(S.w0, S.start) + S.end) / 2, label: S.id }); continue }
      views.forEach(({ b }, i) => {
        const t0 = i === 0 ? S.start : b.t
        const t1 = views[i + 1]?.b.t ?? S.end
        out.push({ t: t0 + Math.min(2.2, (t1 - t0) * 0.7), label: `${S.id} ${i + 1} ${b.type}` })
        // A composite screen builds: show it complete too.
        const built = b.partTimes?.length > 1 ? Math.max(...b.partTimes.filter((x) => x != null)) + 1.2 : null
        if (built != null && built < t1 - 0.2 && built > t0 + 2.6) out.push({ t: built, label: `${S.id} ${i + 1} ${b.type} (built)` })
      })
    }
    return out.map((s) => ({ ...s, t: Math.round(s.t * 30) / 30 }))
  }

  window.director = {
    errors,
    warnings,
    frame,
    captions(on) { captionsOn = !!on; updCaptions(lastT) },
    texts: () => [...$$('[data-w]').map((e) => ({ where: e.dataset.w, text: e.textContent })), ...(TL.marker ? [{ where: 'screen.marker', text: TL.marker }] : [])],
    fonts: () => [...new Set($$('[data-w]').map((e) => getComputedStyle(e).fontFamily.split(',')[0].trim()))],
    shots,
  }
  let lastT = 0
  const rawFrame = frame
  window.director.frame = (t) => { lastT = t; rawFrame(t) }
  window.director.ready = setup().then(() => {
    window.director.duration = TL.duration
    window.director.fps = TL.fps
    return true
  })
})()
