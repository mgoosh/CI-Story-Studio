// Measure-and-shrink for the one-pager. Each region steps its type down through the format's levels until it fits;
// a region that still overflows at its smallest level is trimmed from the end (marked with an ellipsis) so it never
// runs into a neighbour, and reported. Publishes window.__fit = { done, levels: { region: { index, label } },
// overflows: [{ region, field, msg }], sparse: [{ region, msg }] } for the renderer's notes.
(function () {
  const IN = 96
  const q = (s, r = document) => r.querySelector(s)
  const qa = (s, r = document) => Array.from(r.querySelectorAll(s))
  const rect = (el) => {
    const r = el.getBoundingClientRect()
    const p = el.closest('.page').getBoundingClientRect()
    return { top: (r.top - p.top) / IN, bottom: (r.bottom - p.top) / IN, h: r.height / IN }
  }
  const set = (el, vars) => Object.entries(vars).forEach(([k, v]) => el.style.setProperty(k, v))
  const lineHeight = (el) => parseFloat(getComputedStyle(el).lineHeight) / IN
  const lines = (el) => Math.round(rect(el).h / lineHeight(el))
  const words = (el) => (el.innerText.match(/\S+/g) || []).length
  const r2 = (v) => Math.round(v * 100) / 100
  const result = { done: false, levels: {}, overflows: [], sparse: [] }

  function step(region, levels, apply, check) {
    let last = { ok: true, over: [] }
    for (let i = 0; i < levels.length; i++) {
      apply(levels[i])
      last = check()
      if (last.ok) { result.levels[region] = { index: i, label: levels[i].label }; return }
    }
    result.levels[region] = { index: levels.length - 1, label: levels[levels.length - 1].label }
    for (const { el, limit, hint = '', ...o } of last.over) {
      const n = el ? cut(el, limit) : 0
      o.msg += n ? `, so the page drops its last ${n} word${n === 1 ? '' : 's'} (marked \u2026)` : hint
      result.overflows.push({ region, ...o })
    }
  }

  // Text never runs into its neighbours: trim a region that cannot fit at its smallest size from the end, whole
  // paragraphs first, then words, and mark the cut with an ellipsis. Returns the number of words removed.
  function cut(el, limit) {
    const SKIP = '.bul, [data-x-skip]'
    const blockOf = (n) => n.parentElement.closest('p, li, .ud, .ml') || el
    const textOf = (b) => Array.from(b.childNodes).map((c) => (c.nodeType === 3 ? c.nodeValue : c.matches && c.matches(SKIP) ? '' : c.textContent)).join('').trim()
    let removed = 0
    for (let guard = 0; rect(el).bottom > limit + 0.005 && guard < 5000; guard++) {
      const nodes = []
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = tw.nextNode(); n; n = tw.nextNode()) if (!n.parentElement.closest(SKIP) && n.nodeValue.trim()) nodes.push(n)
      const n = nodes[nodes.length - 1]
      if (!n) break
      const block = blockOf(n)
      if (block !== el && rect(block).top >= limit - 0.01) { removed += words(block); drop(block); continue }
      const kept = n.nodeValue.replace(/\s*\u2026$/, '').replace(/\s*\S+\s*$/, '')
      removed++
      if (kept.trim()) n.nodeValue = `${kept.replace(/[\s,;:.]+$/, '')}\u2026`
      else {
        n.remove()
        if (block !== el && !textOf(block)) drop(block)
      }
    }
    return removed
  }

  // Remove a trimmed block, and its unlock item (tile and icon) once the item has no text left.
  function drop(block) {
    const item = block.closest('.unlock')
    block.remove()
    if (item && !item.querySelector('.utext').textContent.trim()) item.remove()
  }

  // Overflow of a text block past `limit` (inches from the page top), with a rough word count to cut.
  function over(el, limit) {
    const r = rect(el)
    if (r.bottom <= limit + 0.005) return null
    const lh = lineHeight(q('p, li, .ml', el) || el)
    const n = Math.max(1, Math.round(r.h / lh))
    const toCut = Math.ceil((words(el) / n) * Math.ceil((r.bottom - limit) / lh))
    return { el, limit, field: el.dataset.field || el.closest('[data-field]')?.dataset.field || '', msg: `overflows by ${r2(r.bottom - limit)}in at the smallest size`, hint: `: cut about ${toCut} words` }
  }

  // Gradient text the way PowerPoint draws a run gradient: across each line, left to right. Each glyph gets the
  // solid color at its center, which keeps a single, selectable copy of the text in the PDF (background-clip:text
  // prints the text twice).
  function paintGradient(el) {
    const stops = JSON.parse(el.dataset.stops || '[]').map(([c, p]) => [parseInt(c.slice(1), 16), p])
    if (!stops.length) return
    const at = (t) => {
      let i = 0
      while (i < stops.length - 1 && t > stops[i + 1][1]) i++
      const [c0, p0] = stops[i], [c1, p1] = stops[Math.min(i + 1, stops.length - 1)]
      const f = p1 > p0 ? Math.min(1, Math.max(0, (t - p0) / (p1 - p0))) : 0
      const ch = (c, s) => (c >> s) & 255
      return `rgb(${[16, 8, 0].map((s) => Math.round(ch(c0, s) + (ch(c1, s) - ch(c0, s)) * f)).join(',')})`
    }
    const text = el.textContent
    el.textContent = ''
    const glyphs = Array.from(text).map((c) => { const s = document.createElement('span'); s.textContent = c; el.appendChild(s); return s })
    const lines = []
    for (const s of glyphs) {
      if (!s.textContent.trim()) continue
      const r = s.getBoundingClientRect()
      let line = lines.find((l) => Math.abs(l.top - r.top) < r.height / 2)
      if (!line) lines.push((line = { top: r.top, left: r.left, right: r.right, items: [] }))
      line.left = Math.min(line.left, r.left)
      line.right = Math.max(line.right, r.right)
      line.items.push([s, r])
    }
    for (const l of lines) for (const [s, r] of l.items) s.style.color = at(((r.left + r.right) / 2 - l.left) / Math.max(1, l.right - l.left))
  }

  function front(page) {
    const BOTTOM = 10.55
    const title = q('.title', page)
    step('front title', [28, 27, 26, 25, 24].map((s) => ({ s, label: `${s}pt` })), (l) => set(page, { '--title': `${l.s}pt` }),
      () => ({ ok: lines(title) <= 2, over: [{ el: title, limit: rect(title).top + 2 * lineHeight(title), field: title.dataset.field, msg: `runs to ${lines(title)} lines at 24pt (the format allows 2)` }] }))
    paintGradient(title)

    const summary = q('.summary', page), box = q('.metrics', page), metrics = qa('.metric', page)
    const place = () => {
      const top = Math.max(5.806, rect(summary).bottom + 0.42)
      box.style.top = `${r2(top)}in`
      const total = metrics.reduce((a, m) => a + rect(m).h, 0)
      const gap = metrics.length > 1 ? Math.min(0.67, Math.max(0.28, (BOTTOM - top - total) / (metrics.length - 1))) : 0
      set(page, { '--metric-gap': `${r2(gap)}in` })
    }
    const L = [[18, 28, 14], [17, 27, 13.5], [16, 26, 13], [15, 24, 12.5], [14, 22, 12]]
    step('front summary and metrics', L.map(([s, v, l]) => ({ s, v, l, label: `summary ${s}pt, metrics ${v}/${l}pt` })),
      (l) => { set(page, { '--summary': `${l.s}pt`, '--mv': `${l.v}pt`, '--ml': `${l.l}pt` }); place() },
      () => {
        const o = over(metrics.length ? box : summary, BOTTOM)
        if (o) delete o.el
        if (o && metrics.length) o.field = `${summary.dataset.field} / ${box.dataset.field}`
        return { ok: !o, over: o ? [o] : [] }
      })
    // Hero values read as one figure: shrink only the values until each fits on one line.
    const values = qa('.mv', box)
    const mv = parseFloat(getComputedStyle(page).getPropertyValue('--mv')) || 28
    step('front metric values', [0, 2, 4, 6, 8].map((d) => mv - d).filter((v) => v >= 18).map((v) => ({ v, label: `values ${v}pt` })),
      (l) => { set(page, { '--mv': `${l.v}pt` }); place() },
      () => {
        const wrapped = values.filter((v) => lines(v) > 1)
        return { ok: !wrapped.length, over: wrapped.map((v) => ({ field: box.dataset.field, msg: `metric value '${v.textContent}' wraps even at 18pt (use a shorter display form)` })) }
      })

    const mid = q('.col.challenge', page), right = q('.col.approach', page), quote = q('.quote', page)
    const photo = quote && q('.photo', quote)
    const C = [[12, 12], [11.5, 12], [11, 12], [11, 11.5], [10.5, 11.5], [10.5, 11], [10, 11], [10, 10.5], [10, 10]]
    step('front columns and quote', C.map(([b, s]) => ({ b, s, label: `body ${b}pt, quote ${s}pt` })),
      (l) => set(page, { '--body': `${l.b}pt`, '--quote-size': `${l.s}pt`, '--quote-attr': `${Math.max(9, l.s - 1)}pt` }),
      () => {
        const qt = quote ? rect(quote).top : BOTTOM + 0.3
        const o = [over(mid, photo ? rect(photo).top - 0.25 : qt - 0.3), over(right, qt - 0.3)].filter(Boolean)
        if (quote && qt < 3.6) o.push({ field: quote.dataset.field, msg: 'the quote is taller than the page allows' })
        return { ok: !o.length, over: o }
      })
    const qt = quote ? rect(quote).top : BOTTOM + 0.3
    const free = Math.min((photo ? rect(photo).top - 0.25 : qt - 0.3) - rect(mid).bottom, qt - 0.3 - rect(right).bottom)
    const slot = !quote ? 'the bottom margin' : quote.classList.contains('callout') ? 'the audience callout' : 'the quote'
    if (free > 1.5) result.sparse.push({ region: 'front columns', msg: `the columns end about ${r2(free)}in above ${slot}; the format reads best when ${mid.dataset.field} and ${right.dataset.field} fill them` })
  }

  function back(page) {
    const card = q('.card', page), body = q('.card-body', page)
    if (card && body) {
      const K = [[20, 16, 12, 1.56, 6, 0.2, 0.21], [20, 15, 11.5, 1.5, 5, 0.18, 0.2], [19, 15, 11, 1.45, 5, 0.16, 0.18], [18, 14, 10.5, 1.4, 4, 0.14, 0.16], [18, 14, 10, 1.35, 4, 0.12, 0.14]]
      step('back card', K.map(([t, h, b, lh, g, hg, top]) => ({ t, h, b, lh, g, hg, top, label: `title ${t}pt, headings ${h}pt, bullets ${b}pt` })),
        (l) => set(page, { '--card-title': `${l.t}pt`, '--card-h': `${l.h}pt`, '--card-b': `${l.b}pt`, '--card-lh': String(l.lh), '--card-gap': `${l.g}pt`, '--card-hgap': `${l.hg}in`, '--card-top': `${l.top}in` }),
        () => { const o = over(body, rect(card).bottom - 0.22); return { ok: !o, over: o ? [o] : [] } })
    }
    const unlocks = q('.unlocks', page)
    if (unlocks && qa('.unlock', unlocks).length) {
      const U = [[20, 12, 11, 1.56, 0.3], [20, 12, 10.5, 1.5, 0.25], [18, 11.5, 10, 1.45, 0.22], [18, 11, 9.5, 1.4, 0.18]]
      step('back unlocks', U.map(([h, t, d, lh, g]) => ({ h, t, d, lh, g, label: `heading ${h}pt, items ${t}/${d}pt` })),
        (l) => set(page, { '--ul-h': `${l.h}pt`, '--ul-t': `${l.t}pt`, '--ul-d': `${l.d}pt`, '--ul-lh': String(l.lh), '--ul-gap': `${l.g}in` }),
        () => { const o = over(unlocks, 5.95); return { ok: !o, over: o ? [o] : [] } })
    }
    const head = q('.power-h', page), list = q('.power', page), bq = q('.bquote', page), lesson = q('.blesson', page)
    // The list ends above whichever bottom block (closing quote, CI lesson) starts higher.
    const limit = () => Math.min(bq ? rect(bq).top - 0.28 : 10.35, lesson ? rect(lesson).top - 0.28 : 10.35)
    if (list) {
      const P = [[12, 1.44, 6.5, 12], [11.5, 1.42, 6, 12], [11, 1.4, 5, 11.5], [10.5, 1.38, 4, 11], [10, 1.35, 4, 10.5]]
      step('back band', P.map(([p, lh, g, s]) => ({ p, lh, g, s, label: `lessons ${p}pt, quote ${s}pt` })),
        (l) => set(page, { '--pw': `${l.p}pt`, '--pw-lh': String(l.lh), '--pw-gap': `${l.g}pt`, '--bq': `${l.s}pt`, '--bq-a': `${Math.max(9, l.s - 1)}pt`, '--bl-h': `${Math.max(8.5, l.s - 2)}pt` }),
        () => { const o = over(list, limit()); return { ok: !o, over: o ? [o] : [] } })
    }
    if (head) {
      step('back band heading', [24, 22, 20, 18].map((h) => ({ h, label: `${h}pt` })), (l) => set(page, { '--pw-h': `${l.h}pt` }),
        () => {
          const d = rect(head).bottom - limit()
          return { ok: d <= 0.06, over: [{ field: head.dataset.field, msg: `the band heading runs ${r2(d)}in too low at 18pt: shorten it` }] }
        })
    }
  }

  function run() {
    const f = q('.page.front'), b = q('.page.back')
    if (f) front(f)
    if (b) back(b)
    result.done = true
    window.__fit = result
  }
  const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()
  ready.then(() => setTimeout(run, 0))
})()
