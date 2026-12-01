// Stage director. Every visual is a pure function of time t (seconds): frame(t) sets every style from t alone, so
// frames render deterministically, stills can jump straight to any time, and a crashed render resumes at any frame.
// Scenes, text and timing come from /timeline.json (the script plus narration timing). Layout is measured and
// auto-fitted once after the fonts load; nothing visible is hard-coded here (all strings come from the timeline).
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
  const SAFE_BOTTOM = 905

  // ---------- DOM helpers ----------
  function el(tag, cls, parent, text) {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text != null) e.textContent = text
    if (parent) parent.appendChild(e)
    return e
  }
  // A text element whose string is reported to the vetting step (data-w names where it appears).
  const tx = (tag, cls, parent, text, where) => {
    const e = el(tag, cls, parent, text)
    e.dataset.w = where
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
  }
  const METHOD_ICON = { gemba: 'eye', vsm: 'flow', bowler: 'target', kaizen: 'cycle', 'problem-solving': 'search', 'impact-effort': 'matrix', experiment: 'flask', sustainment: 'shield', 'ai-prototyping': 'sparkle' }
  const UNLOCK_ICON = { ai: 'sparkle', agent: 'sparkle', process: 'flow', policy: 'doc', tool: 'wrench', data: 'chart', people: 'people' }
  // Repeated kinds take the next unused alternate so every card has its own icon.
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
    const p = prog(t, t0, d)
    e.style.opacity = easeOut(clamp(p * 1.8)).toFixed(4)
    e.style.transform = `scale(${lerp(s0, 1, easeBack(p)).toFixed(4)})`
  }
  function sweep(e, t, t0, d = 0.6) {
    if (!e) return
    const p = ease(prog(t, t0, d))
    e.style.opacity = p > 0 ? '1' : '0'
    e.style.transform = `scaleX(${p.toFixed(4)})`
  }
  // Reveal times for n items: start at a, `gap` apart, compressed so the last one lands by `by`.
  function spread(n, a, gap, by) {
    if (n <= 1) return [a]
    const g = Math.max(0.35, Math.min(gap, (by - a) / (n - 1)))
    return Array.from({ length: n }, (_, i) => a + i * g)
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
  const varOf = (e, name = '--fs') => (v) => e.style.setProperty(name, String(v))
  const noOverflow = (e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1
  const rectOf = (e) => e.getBoundingClientRect()
  // Shrink a wrapped text block to its longest line so a gradient fill spans the words, not empty space.
  function shrinkWrap(e) {
    const r = document.createRange()
    r.selectNodeContents(e)
    const rects = [...r.getClientRects()]
    if (!rects.length) return
    const left = rectOf(e).left
    e.style.width = `${Math.ceil(Math.max(...rects.map((x) => x.right)) - left + 2)}px`
  }
  function warnIf(cond, msg) { if (cond) warnings.push(msg) }

  // ---------- timeline ----------
  let TL = null
  const SC = []
  const cue = (S, name, fallback) => (S.cues && S.cues[name] != null ? S.cues[name] : fallback)
  const narrEnd = (S) => (S.lines.length ? S.lines.at(-1).end : S.end - 0.8)

  // ---------- scene builders: each returns { root, anim(t), fit() } ----------
  const B = {}

  function heroTitle(root, d, where, { close = false } = {}) {
    const hero = el('div', 'hero', root)
    const img = el('img', '', hero)
    img.src = '/assets/hero.jpg'
    const logo = el('img', 'logo', root)
    logo.src = '/assets/logo.png'
    const block = el('div', 't-block', root)
    const label = tx('div', 't-label', block, d.label, `${where}.label`)
    const title = tx('h1', 't-title display gtext', block, d.title, `${where}.title`)
    return { hero, img, logo, block, label, title, close }
  }
  function fitHeroTitle(o) {
    fitSize(fontOf(o.title), 60, 96, () => o.title.scrollHeight <= 340 && o.block.offsetHeight <= 490 && o.title.scrollWidth <= 1500)
    shrinkWrap(o.title)
  }

  B.title = (S) => {
    const root = el('div', 'scene')
    const o = heroTitle(root, S.data, `screen.${S.id}`)
    const summary = S.data.summary ? tx('p', 't-summary display', root, S.data.summary, `screen.${S.id}.summary`) : null
    return {
      root,
      fit() {
        fitHeroTitle(o)
        if (summary) warnIf(!fitSize(fontOf(summary), 30, 44, () => noOverflow(summary)) && !noOverflow(summary), `${S.id}: summary overflows`)
      },
      anim(t) {
        o.img.style.opacity = easeOut(prog(t, 0, 0.9)).toFixed(4)
        o.img.style.transform = `scale(${lerp(1.07, 1, ease(prog(t, 0, S.end + 1))).toFixed(5)})`
        fadeUp(o.logo, t, 0.3, { y: 14 })
        fadeUp(o.label, t, 0.5)
        fadeUp(o.title, t, 0.75, { d: 0.9, y: 34 })
        fadeUp(summary, t, Math.max(1.6, (S.lines[0]?.start ?? 1.4) + 0.25))
      },
    }
  }

  B.close = (S) => {
    const root = el('div', 'scene')
    const o = heroTitle(root, S.data, `screen.${S.id}`, { close: true })
    const headline = S.data.headline ? tx('p', 't-summary display', root, S.data.headline, `screen.${S.id}.headline`) : null
    let marker = null
    if (S.data.marker) {
      marker = el('div', 'c-marker', root)
      el('i', '', marker)
      tx('span', '', marker, S.data.marker, `screen.${S.id}.marker`)
    }
    const copy = S.data.copyright ? tx('div', 'c-copy', root, S.data.copyright, `screen.${S.id}.copyright`) : null
    return {
      root,
      fit() {
        fitHeroTitle(o)
        if (headline) {
          headline.style.height = 'auto'
          fitSize(fontOf(headline), 30, 48, () => headline.offsetHeight <= 124 && headline.scrollWidth <= headline.clientWidth + 1)
        }
        if (marker) marker.style.top = `${headline ? Math.max(850, rectOf(headline).bottom + 30) : 760}px`
      },
      anim(t) {
        const a0 = S.w0
        o.img.style.opacity = '1'
        o.img.style.transform = `scale(${lerp(1, 1.05, ease(prog(t, a0, S.end - a0 + 1))).toFixed(5)})`
        fadeUp(o.logo, t, a0 + 0.35, { y: 14 })
        fadeUp(o.label, t, a0 + 0.55)
        fadeUp(o.title, t, a0 + 0.75, { d: 0.9, y: 30 })
        fadeUp(headline, t, a0 + 1.1, { y: 20 })
        fadeUp(marker, t, a0 + 1.4, { y: 16 })
        fadeUp(copy, t, a0 + 1.6, { y: 0 })
      },
    }
  }

  function sceneHead(root, S, { eyebrow = null, title, plum = false } = {}) {
    const head = el('div', 'head', root)
    const eb = eyebrow ? tx('div', 'eyebrow', head, eyebrow, `screen.${S.id}.heading`) : null
    const h = title ? tx('h2', `sc-title display${plum ? ' plum' : ''}`, head, title, `screen.${S.id}.${eyebrow ? 'headline' : 'heading'}`) : null
    const rule = el('div', 'rule-sm', head)
    return {
      head, eb, h, rule,
      fit() { if (h) fitSize(fontOf(h), 44, 64, () => h.scrollHeight <= 150 && h.scrollWidth <= 1560) },
      bottom: () => rectOf(head).bottom,
      anim(t, a0) {
        fadeUp(eb, t, a0 + 0.1, { y: 16 })
        fadeUp(h, t, a0 + 0.2)
        sweep(rule, t, a0 + 0.45, 0.6)
      },
    }
  }

  B.challenge = (S) => {
    const d = S.data
    const root = el('div', 'scene')
    const hd = sceneHead(root, S, { title: d.heading })
    const list = el('div', 'list', root)
    const pts = (d.points ?? []).map((p, i) => {
      const row = el('div', 'pt', list)
      el('span', 'dot', row)
      tx('span', 'ptx', row, p, `screen.${S.id}.points[${i}]`)
      return row
    })
    let aside = null
    let stats = []
    if (d.stats?.length) {
      aside = el('div', 'aside stats', root)
      stats = d.stats.map((s, i) => {
        const b = el('div', 'stat', aside)
        tx('div', 'sv display', b, s.display, `screen.${S.id}.stats[${i}].display`)
        tx('div', 'sl', b, s.label, `screen.${S.id}.stats[${i}].label`)
        return b
      })
    } else if (d.visual?.url) {
      aside = el('div', 'aside visual', root)
      const img = el('img', '', aside)
      img.src = d.visual.url
      if (d.visual.caption) tx('div', 'vc', aside, d.visual.caption, `screen.${S.id}.visual.caption`)
    }
    return {
      root,
      fit() {
        hd.fit()
        const top = Math.max(270, hd.bottom() + 46)
        list.style.top = `${top}px`
        list.style.height = `${SAFE_BOTTOM - 20 - top}px`
        if (aside) {
          list.style.width = '1000px'
          aside.style.top = `${top}px`
          aside.style.height = `${SAFE_BOTTOM - 20 - top}px`
        }
        warnIf(!fitSize(varOf(list), 26, aside ? 44 : 52, () => list.scrollHeight <= list.clientHeight + 1 && pts.every((r) => r.scrollWidth <= r.clientWidth + 1)), `${S.id}: points overflow`)
        for (const s of $$('.sv', aside ?? document.createElement('div'))) fitSize(fontOf(s), 56, 104, () => s.scrollWidth <= s.clientWidth + 1)
        const svs = $$('.sv', aside ?? document.createElement('div'))
        if (svs.length) { const f = Math.min(...svs.map((s) => parseFloat(s.style.fontSize))); svs.forEach((s) => (s.style.fontSize = `${f}px`)) }
        if (aside?.classList.contains('stats')) warnIf(!fitSize((v) => $$('.sl', aside).forEach((x) => (x.style.fontSize = `${v}px`)), 20, 28, () => aside.scrollHeight <= aside.clientHeight + 1), `${S.id}: stats overflow`)
      },
      anim(t) {
        const a0 = S.w0
        hd.anim(t, a0)
        const by = narrEnd(S) - 1.5
        const times = spread(pts.length, S.start + 0.35, 1.15, Math.max(S.start + 1, by - (stats.length ? 1.8 : 0)))
        pts.forEach((r, i) => fadeUp(r, t, times[i], { x: -26, y: 0, d: 0.65 }))
        if (aside) {
          const s0 = (times.at(-1) ?? S.start) + 0.9
          fadeUp(aside, t, stats.length ? s0 - 0.25 : S.start + 0.7, { x: 40, y: 0, d: 0.8 })
          spread(stats.length, s0, 0.9, by + 0.6).forEach((ti, i) => fadeUp(stats[i], t, ti, { y: 22, d: 0.65 }))
        }
      },
    }
  }

  B.before = (S) => {
    const d = S.data
    const root = el('div', 'scene')
    const card = el('div', 'bf-card', root)
    const h = d.heading ? tx('h2', 'bf-title display', card, d.heading, `screen.${S.id}.heading`) : null
    const list = el('div', 'bf-list', card)
    const items = (d.points ?? []).map((p, i) => {
      const li = el('div', 'li', list)
      el('span', 'bd', li)
      tx('span', 'lt', li, p, `screen.${S.id}.points[${i}]`)
      return li
    })
    return {
      root,
      fit() {
        if (h) fitSize(fontOf(h), 44, 64, () => h.scrollHeight <= 150 && h.scrollWidth <= h.clientWidth + 1)
        warnIf(!fitSize(varOf(card), 26, 46, () => card.scrollHeight <= card.clientHeight + 1 && list.scrollHeight <= list.clientHeight + 1), `${S.id}: points overflow`)
      },
      anim(t) {
        const a0 = S.w0
        fadeUp(card, t, a0 + 0.05, { y: 30, s0: 0.975, d: 0.8 })
        fadeUp(h, t, a0 + 0.35)
        spread(items.length, S.start + 0.3, 1.0, narrEnd(S) - 1.2).forEach((ti, i) => fadeUp(items[i], t, ti, { x: -22, y: 0, d: 0.6 }))
      },
    }
  }

  B.approach = (S) => {
    const d = S.data
    const root = el('div', 'scene')
    const hd = sceneHead(root, S, { title: d.heading })
    const grid = el('div', 'methods', root)
    const conn = el('div', 'connector', grid)
    const ms = (d.methods ?? []).map((m, i) => {
      const c = el('div', 'm', grid)
      const badge = el('div', 'badge', c)
      badge.innerHTML = icon(METHOD_ICON[m.key] ?? 'check')
      const name = tx('div', 'mname display', c, m.name, `screen.${S.id}.methods[${i}].name`)
      const text = m.text ? tx('div', 'mtext', c, m.text, `screen.${S.id}.methods[${i}].text`) : null
      return { c, badge, name, text }
    })
    const n = ms.length
    const cols = n <= 4 ? Math.max(1, n) : 3
    return {
      root,
      fit() {
        hd.fit()
        const top = Math.max(290, hd.bottom() + 40)
        grid.style.top = `${top}px`
        grid.style.height = `${SAFE_BOTTOM - 20 - top}px`
        const colW = n <= 2 ? 520 : (1680 - 48 * (cols - 1)) / cols
        grid.style.gridTemplateColumns = `repeat(${cols}, ${colW}px)`
        grid.style.justifyContent = 'center'
        grid.style.setProperty('--bd', n > 4 ? '112px' : '150px')
        warnIf(!fitSize(varOf(grid), 20, 34, () => grid.scrollHeight <= grid.clientHeight + 1 && ms.every((m) => m.c.scrollWidth <= m.c.clientWidth + 1)), `${S.id}: methods overflow`)
        if (n > 1 && n <= 4) {
          const g = rectOf(grid)
          const b0 = rectOf(ms[0].badge)
          const b1 = rectOf(ms[n - 1].badge)
          Object.assign(conn.style, { left: `${b0.left + b0.width / 2 - g.left}px`, top: `${b0.top + b0.height / 2 - g.top - 1.5}px`, width: `${b1.left - b0.left}px` })
        } else conn.style.display = 'none'
      },
      anim(t) {
        const a0 = S.w0
        hd.anim(t, a0)
        const span = Math.max(1.2, (narrEnd(S) - S.start) * 0.6)
        const times = spread(n, S.start + 0.3, 1.6, S.start + span)
        ms.forEach((m, i) => {
          pop(m.badge, t, times[i])
          fadeUp(m.name, t, times[i] + 0.18, { y: 18, d: 0.55 })
          fadeUp(m.text, t, times[i] + 0.32, { y: 18, d: 0.6 })
        })
        if (n > 1) sweep(conn, t, times[0] + 0.2, Math.max(0.4, times.at(-1) - times[0]))
      },
    }
  }

  B.unlocks = (S) => {
    const d = S.data
    const root = el('div', 'scene')
    const hd = sceneHead(root, S, { title: d.heading, plum: true })
    const grid = el('div', 'unlocks', root)
    const usedIcons = new Set()
    const us = (d.items ?? []).map((u, i) => {
      const c = el('div', 'u', grid)
      const bar = el('div', 'ubar', c)
      const tile = el('div', 'utile', c)
      const base = UNLOCK_ICON[u.kind] ?? 'key'
      const name = [base, ...(UNLOCK_ALT[base] ?? [])].find((k) => !usedIcons.has(k)) ?? base
      usedIcons.add(name)
      tile.innerHTML = icon(name, true)
      tx('div', 'utitle display', c, u.title, `screen.${S.id}.items[${i}].title`)
      if (u.text) tx('div', 'utext', c, u.text, `screen.${S.id}.items[${i}].text`)
      return { c, tile, bar }
    })
    const n = us.length
    const cols = n === 4 ? 2 : Math.max(1, n)
    return {
      root,
      fit() {
        hd.fit()
        const top = Math.max(270, hd.bottom() + 50)
        grid.style.top = `${top}px`
        grid.style.height = `${SAFE_BOTTOM - 20 - top}px`
        grid.style.gridTemplateColumns = n === 1 ? '1100px' : `repeat(${cols}, 1fr)`
        if (n === 1) grid.style.justifyContent = 'start'
        warnIf(!fitSize(varOf(grid), 20, 36, () => grid.scrollHeight <= grid.clientHeight + 1 && us.every((u) => u.c.scrollHeight <= u.c.clientHeight + 1 && u.c.scrollWidth <= u.c.clientWidth + 1)), `${S.id}: unlocks overflow`)
      },
      anim(t) {
        const a0 = S.w0
        hd.anim(t, a0)
        // The set arrives together (staggered) so it reads as one idea; the card being narrated lifts and gets a bar.
        const cues = us.map((_, i) => cue(S, `item-${i}`, null))
        us.forEach((u, i) => {
          fadeUp(u.c, t, S.start + 0.3 + i * 0.5, { y: 40, d: 0.8 })
          pop(u.tile, t, S.start + 0.5 + i * 0.5, { d: 0.6, s0: 0.7 })
          const c0 = cues[i]
          const c1 = cues.slice(i + 1).find((x) => x != null) ?? S.end + 1
          const on = c0 == null ? 0 : Math.min(easeOut(prog(t, c0 - 0.25, 0.45)), 1 - easeOut(prog(t, c1 - 0.25, 0.45)))
          u.c.style.transform += ` translateY(${(-10 * on).toFixed(2)}px)`
          u.c.style.boxShadow = `0 ${(20 + 12 * on).toFixed(1)}px ${(56 + 24 * on).toFixed(1)}px rgba(115,38,47,${(0.1 + 0.08 * on).toFixed(3)})`
          u.bar.style.transform = `scaleX(${on.toFixed(4)})`
        })
      },
    }
  }

  B.results = (S) => {
    const d = S.data
    const root = el('div', 'scene')
    const hd = sceneHead(root, S, { eyebrow: d.heading, title: d.headline })
    const band = el('div', 'band', root)
    const seps = []
    const ms = (d.metrics ?? []).map((m, i) => {
      if (i) seps.push(el('div', 'sep', band))
      const c = el('div', 'metric', band)
      const v = tx('div', 'mv display', c, m.display, `screen.${S.id}.metrics[${i}].display`)
      const l = tx('div', 'ml', c, m.label, `screen.${S.id}.metrics[${i}].label`)
      return { c, v, l }
    })
    const changes = (d.changePoints ?? []).length ? el('div', 'changes', root) : null
    const cps = (d.changePoints ?? []).map((c, i) => {
      const row = el('div', 'chg', changes)
      row.innerHTML = icon('check', true)
      tx('span', '', row, c, `screen.${S.id}.changePoints[${i}]`)
      return row
    })
    return {
      root,
      fit() {
        hd.fit()
        const top = Math.max(300, hd.bottom() + 44)
        if (!ms.length) {
          band.style.display = 'none'
          if (changes) Object.assign(changes.style, { top: `${top}px`, height: `${SAFE_BOTTOM - 20 - top}px`, flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: '36px' })
          cps.forEach((c) => (c.style.flex = '0 0 auto'))
          if (changes) warnIf(!fitSize(varOf(changes), 24, 44, () => changes.scrollHeight <= changes.clientHeight + 1), `${S.id}: change points overflow`)
          return
        }
        const h = Math.min(430, (changes ? 790 : SAFE_BOTTOM - 20) - top)
        band.style.top = `${top}px`
        band.style.height = `${h}px`
        const vf = Math.min(...ms.map((m) => fitSize(fontOf(m.v), 72, 168, () => m.v.scrollWidth <= m.c.clientWidth - 68 + 1)))
        ms.forEach((m) => (m.v.style.fontSize = `${vf}px`))
        warnIf(!fitSize((v) => ms.forEach((m) => (m.l.style.fontSize = `${v}px`)), 20, 32, () => ms.every((m) => m.c.scrollHeight <= m.c.clientHeight + 1 && m.l.scrollWidth <= m.l.clientWidth + 1)), `${S.id}: metric labels overflow`)
        if (changes) {
          changes.style.top = `${top + h + 30}px`
          changes.style.height = `${SAFE_BOTTOM - 10 - (top + h + 30)}px`
          warnIf(!fitSize(varOf(changes), 20, 30, () => cps.every((c) => c.scrollHeight <= changes.clientHeight + 1 && c.scrollWidth <= c.clientWidth + 1)), `${S.id}: change points overflow`)
        }
      },
      anim(t) {
        const a0 = S.w0
        hd.anim(t, a0)
        fadeUp(band, t, a0 + 0.35, { y: 30, s0: 0.985, d: 0.8 })
        const fallback = spread(ms.length, S.start + 0.5, 1.4, narrEnd(S) - 1)
        let prev = -Infinity
        ms.forEach((m, i) => {
          const ti = Math.max(prev + 0.45, cue(S, `metric-${i}`, fallback[i]) - 0.12)
          prev = ti
          pop(m.v, t, ti, { d: 0.7, s0: 0.82 })
          fadeUp(m.l, t, ti + 0.25, { y: 16, d: 0.6 })
          if (seps[i - 1]) seps[i - 1].style.opacity = easeOut(prog(t, a0 + 0.6, 0.6)).toFixed(3)
        })
        const c0 = ms.length ? Math.max(prev + 1.2, S.lines[1] ? S.lines[1].start - 0.2 : prev + 1.6) : S.start + 0.4
        cps.forEach((c, i) => fadeUp(c, t, c0 + i * 0.35, { y: 18, d: 0.6 }))
      },
    }
  }

  B.quote = (S) => {
    const d = S.data
    const root = el('div', 'scene')
    el('div', 'fill grad-card', root)
    const wrap = el('div', 'q-wrap', root)
    let photo = null
    if (d.photo?.url) {
      photo = el('div', 'q-photo', wrap)
      el('img', '', photo).src = d.photo.url
    }
    const body = el('div', 'q-body', wrap)
    body.insertAdjacentHTML('beforeend', QUOTE_MARK)
    const mark = body.lastElementChild
    const text = tx('blockquote', 'q-text display', body, d.text, `screen.${S.id}.text`)
    const attr = el('div', 'q-attr', body)
    if (d.name) {
      tx('div', 'q-name', attr, d.name, `screen.${S.id}.name`)
      if (d.role) tx('div', 'q-role', attr, d.role, `screen.${S.id}.role`)
    } else if (d.attribution) tx('div', 'q-name', attr, d.attribution, `screen.${S.id}.attribution`)
    return {
      root,
      fit() { warnIf(!fitSize(fontOf(text), 30, 64, () => body.scrollHeight <= wrap.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1), `${S.id}: quote overflows`) },
      anim(t) {
        const a0 = S.w0
        pop(photo, t, a0 + 0.3, { d: 0.8, s0: 0.85 })
        fadeUp(mark, t, a0 + 0.45, { y: 20 })
        const qt = cue(S, 'quote', null)
        const textAt = qt != null ? qt - 0.3 : a0 + 0.8
        fadeUp(text, t, textAt, { y: 24, d: 0.9 })
        fadeUp(attr, t, S.lines.length > 1 ? S.lines[0].start + 0.35 : textAt + 0.7, { y: 14, d: 0.6 })
      },
    }
  }

  B.power = (S) => {
    const d = S.data
    const root = el('div', 'scene clear')
    const band = el('div', 'pw-band', root)
    el('div', 'rule', band)
    const title = d.heading ? tx('h2', 'pw-title display', root, d.heading, `screen.${S.id}.heading`) : null
    const list = el('div', 'pw-list', root)
    const items = (d.items ?? []).map((p, i) => {
      const row = el('div', 'pw-item', list)
      const ic = el('div', 'pw-icon', row)
      ic.innerHTML = icon(PILLAR_ICON[p.pillar] ?? 'check')
      const para = el('p', '', row)
      tx('b', '', para, p.lead, `screen.${S.id}.items[${i}].lead`)
      para.appendChild(document.createTextNode(' '))
      tx('span', '', para, p.text, `screen.${S.id}.items[${i}].text`)
      return { row, ic }
    })
    return {
      root,
      cover: 0.95,
      fit() {
        if (title) fitSize(fontOf(title), 48, 80, () => noOverflow(title))
        warnIf(!fitSize(varOf(list), 22, 38, () => list.scrollHeight <= list.clientHeight + 1), `${S.id}: items overflow`)
      },
      anim(t) {
        const a0 = S.w0
        band.style.transform = `translateY(${((1 - ease(prog(t, a0, 0.95))) * 1090).toFixed(2)}px)`
        fadeUp(title, t, a0 + 0.75, { x: -30, y: 0, d: 0.9 })
        const fallback = spread(items.length, S.start + 0.5, 1.2, narrEnd(S) - 1)
        let prev = -Infinity
        items.forEach((it, i) => {
          const ti = Math.max(prev + 0.6, a0 + 1.0, cue(S, `item-${i}`, fallback[i]) - 0.3)
          prev = ti
          fadeUp(it.row, t, ti, { x: 30, y: 0, d: 0.7 })
          pop(it.ic, t, ti + 0.1, { d: 0.6, s0: 0.5 })
        })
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
      const a = i === 0 ? 1 : S.view.cover ? easeOut(prog(t, S.w0, 0.25)) : easeOut(prog(t, S.w0, S.coverDur))
      show(S.view.root, a)
      try { S.view.anim(t) } catch (e) { if (errors.length < 50) errors.push(`${S.id} @${t.toFixed(2)}: ${e.message}`) }
    }
    const mk = $('#marker')
    if (TL.marker) {
      const close = SC.find((s) => s.type === 'close')
      const a = Math.min(easeOut(prog(t, 0.4, 0.6)), close ? 1 - ease(prog(t, close.w0 + 0.2, 0.5)) : 1)
      show(mk, a)
    }
    updCaptions(t)
    $('#black').style.opacity = ease(prog(t, TL.duration - 0.8, 0.75)).toFixed(4)
  }

  function checkBounds() {
    for (const S of SC) {
      for (const e of $$('[data-w]', S.view.root)) {
        const r = rectOf(e)
        if (!r.width || !r.height) continue
        if (r.left < -1 || r.right > 1921 || r.top < -1 || r.bottom > 1081) warnings.push(`${e.dataset.w}: outside the frame`)
        else if (S.type !== 'close' && r.bottom > SAFE_BOTTOM + 2) warnings.push(`${e.dataset.w}: reaches into the caption area (bottom ${Math.round(r.bottom)}px)`)
        if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline') warnings.push(`${e.dataset.w}: text wider than its box`)
      }
    }
  }

  async function setup() {
    TL = await (await fetch('/timeline.json', { cache: 'no-store' })).json()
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
      try { S.view.fit() } catch (e) { errors.push(`${S.id} fit: ${e.message}`) }
    }
    checkBounds()
    frame(0)
    return true
  }

  window.director = {
    errors,
    warnings,
    frame,
    captions(on) { captionsOn = !!on; updCaptions(lastT) },
    texts: () => [...$$('[data-w]').map((e) => ({ where: e.dataset.w, text: e.textContent })), ...(TL.marker ? [{ where: 'screen.marker', text: TL.marker }] : [])],
    fonts: () => [...new Set($$('[data-w]').map((e) => getComputedStyle(e).fontFamily.split(',')[0].trim()))],
    shots() {
      const out = []
      for (const S of SC) {
        const end = S.end
        if (S.type === 'close') { out.push({ t: Math.min(TL.duration - 1.0, S.start + 2.6), label: S.id }); continue }
        out.push({ t: (Math.max(S.w0, S.start) + end) / 2, label: `${S.id} mid` })
        out.push({ t: end - 0.6, label: `${S.id} end` })
      }
      return out.map((s) => ({ ...s, t: Math.round(s.t * 30) / 30 }))
    },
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
