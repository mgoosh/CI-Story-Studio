// Email format: Outlook-safe HTML (600px tables, inline styles) plus a draft .eml (X-Unsent) with inline images.
// Variants follow the tier: a CVP FYI for internal use, a post-EBC follow-up for external use.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { asset, brandArt, C, copyright, F, LABELS } from '../lib/brand.mjs'
import { sentences } from '../lib/fit.mjs'
import { withBrowser } from '../lib/browser.mjs'
import { pathToFileURL } from 'node:url'

export const VARIANTS = {
  'cvp-fyi': { tier: 'internal', label: 'CVP FYI', audience: 'cvp' },
  'ebc-followup': { tier: 'external', label: 'EBC follow-up', audience: 'ebc' },
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const FONT = F.emailStack.replace(/"/g, "'")

/** The words of one email variant, as plain strings (shared by the HTML, the plain-text part and vetting). */
export function emailContent(view, variant, links = {}) {
  const v = VARIANTS[variant]
  const a = view.audiences[v.audience] ?? null
  const subject = variant === 'cvp-fyi' ? `FYI, a Customer Zero story: ${view.headline}` : `Following up: ${view.title}`
  const intro = variant === 'cvp-fyi'
    ? `Sharing a Customer Zero story from the Continuous Improvement team. ${view.summary}`
    : `Thank you for the conversation. As promised, here is the Customer Zero story we discussed: how Microsoft applied Continuous Improvement to its own work. ${view.summary}`
  const story = [
    { lead: 'The challenge.', text: sentences(view.challenge.summary[0], 2) },
    { lead: 'How CI helped.', text: sentences(view.approach.summary[0], 2) },
    { lead: 'The result.', text: view.results.summary[0] ? sentences(view.results.summary[0], 1) : view.results.hero.map((m) => `${m.display} ${m.label}`).join('; ') + '.' },
  ]
  const quote = view.quotes.opening ?? view.quotes.closing ?? null
  const ctas = []
  if (links.video) ctas.push({ label: 'Watch the video', href: links.video })
  if (links.onePager) ctas.push({ label: 'Read the one-pager', href: links.onePager })
  if (links.deck) ctas.push({ label: 'See the story deck', href: links.deck })
  const attachmentsNote = links.attachments?.length ? `Attached: ${links.attachments.join(', ')}.` : null
  return {
    variant, subject, intro, story, quote,
    hero: view.results.hero.slice(0, 3),
    angle: a ? { heading: variant === 'cvp-fyi' ? 'Why it matters for your org' : 'What it could mean for you', text: a.angle, ask: a.ask } : null,
    lesson: view.lesson ? { heading: 'The CI lesson', text: view.lesson } : null,
    next: view.next, ctas, attachmentsNote,
    signoff: variant === 'cvp-fyi' ? ['Best,', view.formats.email.from_name ?? ''].filter(Boolean) : ['Best regards,'],
    marker: view.marker, label: view.label, title: view.title, footer: copyright(view.year),
  }
}

/** Every visible string in an email, for vetting. */
export function emailTexts(c) {
  const t = [['subject', c.subject], ['label', c.label], ['title', c.title], ['intro', c.intro], ['next', c.next], ['attachments', c.attachmentsNote], ['footer', c.footer], ['marker', c.marker]]
  c.story.forEach((s, i) => t.push([`story[${i}]`, `${s.lead} ${s.text}`]))
  c.hero.forEach((m, i) => t.push([`hero[${i}]`, `${m.display} ${m.label}`]))
  if (c.quote) t.push(['quote', `${c.quote.text} ${c.quote.attribution}`])
  if (c.angle) t.push(['angle', `${c.angle.heading} ${c.angle.text} ${c.angle.ask ?? ''}`])
  if (c.lesson) t.push(['lesson', `${c.lesson.heading} ${c.lesson.text}`])
  c.ctas.forEach((x, i) => t.push([`cta[${i}]`, x.label]))
  c.signoff.forEach((s, i) => t.push([`signoff[${i}]`, s]))
  return t.filter(([, text]) => text).map(([where, text]) => ({ where: `${c.variant}:${where}`, text }))
}

/** Outlook-safe HTML. `img` maps image keys (hero, logo) to src values (cid: for .eml, data: for previews). */
export function emailHtml(c, img) {
  const p = (html, extra = '') => `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:15px;line-height:22px;color:${C.text};${extra}">${html}</p>`
  const heroCells = c.hero.map((m) => `<td valign="top" width="${Math.floor(540 / c.hero.length)}" style="padding:0 10px 0 0;">
      <div style="font-family:${FONT};font-size:30px;line-height:36px;font-weight:700;color:${C.burgundy};">${esc(m.display)}</div>
      <div style="font-family:${FONT};font-size:13px;line-height:18px;font-weight:600;color:${C.text};">${esc(m.label.charAt(0).toUpperCase() + m.label.slice(1))}</div></td>`).join('')
  const quote = c.quote ? `<tr><td style="padding:6px 30px 18px 30px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
      <td width="4" style="background:${C.quoteBar};font-size:0;line-height:0;">&nbsp;</td>
      <td style="padding:4px 0 4px 16px;">${p(`&ldquo;${esc(c.quote.text)}&rdquo;`, `font-weight:600;color:${C.quote};margin-bottom:6px;`)}${p(esc(c.quote.attribution), `font-size:13px;color:${C.quote};margin:0;`)}</td></tr></table></td></tr>` : ''
  const angle = c.angle ? `<tr><td style="padding:0 30px 10px 30px;">${p(`<strong style="color:${C.plum};">${esc(c.angle.heading)}.</strong> ${esc(c.angle.text)}${c.angle.ask ? ` <em>${esc(c.angle.ask)}</em>` : ''}`)}</td></tr>` : ''
  const ctas = c.ctas.length ? `<tr><td style="padding:4px 30px 18px 30px;">${c.ctas.map((x) => `<a href="${esc(x.href)}" style="display:inline-block;margin:0 10px 10px 0;padding:10px 18px;background:${C.burgundy};color:#FFFFFF;font-family:${FONT};font-size:14px;font-weight:600;text-decoration:none;border-radius:4px;">${esc(x.label)}</a>`).join('')}</td></tr>` : ''
  const marker = c.marker ? `<tr><td style="padding:10px 30px;background:#FFF4F1;border-bottom:1px solid ${C.coral};font-family:${FONT};font-size:13px;font-weight:700;color:${C.coral};">${esc(c.marker)}</td></tr>` : ''
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(c.subject)}</title></head>
<body style="margin:0;padding:0;background:${'#F4F3F1'};">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#F4F3F1;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;max-width:600px;background:#FFFFFF;">
${marker}
<tr><td style="padding:0;"><img src="${img.hero}" width="600" alt="${esc(c.label)}" style="display:block;width:600px;max-width:600px;height:auto;border:0;"></td></tr>
<tr><td style="padding:22px 30px 0 30px;"><img src="${img.logo}" width="110" alt="Microsoft" style="display:block;width:110px;height:auto;border:0;margin:0 0 14px 0;">
  ${p(esc(c.label), `font-size:13px;font-weight:600;color:${C.ink};margin-bottom:6px;`)}
  <h1 style="margin:0 0 14px 0;font-family:${FONT};font-size:24px;line-height:30px;font-weight:600;color:${C.plum};">${esc(c.title)}</h1>
  ${p(esc(c.intro))}</td></tr>
<tr><td style="padding:6px 30px 18px 30px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>${heroCells}</tr></table></td></tr>
<tr><td style="padding:0 30px 4px 30px;">${c.story.map((s) => p(`<strong style="color:${C.burgundy};">${esc(s.lead)}</strong> ${esc(s.text)}`)).join('')}</td></tr>
${quote}
${angle}
${c.lesson ? `<tr><td style="padding:0 30px 4px 30px;">${p(`<strong style="color:${C.plum};">${esc(c.lesson.heading)}.</strong> ${esc(c.lesson.text)}`)}</td></tr>` : ''}
${c.next ? `<tr><td style="padding:0 30px 4px 30px;">${p(`<strong style="color:${C.burgundy};">What&rsquo;s next.</strong> ${esc(c.next)}`)}</td></tr>` : ''}
${ctas}
${c.attachmentsNote ? `<tr><td style="padding:0 30px 4px 30px;">${p(esc(c.attachmentsNote), 'font-size:13px;color:#555555;')}</td></tr>` : ''}
<tr><td style="padding:4px 30px 24px 30px;">${c.signoff.map((s) => p(esc(s), 'margin:0;')).join('')}</td></tr>
<tr><td style="padding:14px 30px;background:${C.navy};font-family:${FONT};font-size:11px;line-height:16px;color:#FFFFFF;">${esc(c.label)}<br>${esc(c.footer)}</td></tr>
</table></td></tr></table></body></html>`
}

export function emailText(c) {
  const lines = []
  if (c.marker) lines.push(c.marker, '')
  lines.push(c.label, c.title, '', c.intro, '')
  for (const m of c.hero) lines.push(`${m.display}  ${m.label}`)
  lines.push('')
  for (const s of c.story) lines.push(`${s.lead} ${s.text}`, '')
  if (c.quote) lines.push(`"${c.quote.text}"`, c.quote.attribution, '')
  if (c.angle) lines.push(`${c.angle.heading}. ${c.angle.text}${c.angle.ask ? ` ${c.angle.ask}` : ''}`, '')
  if (c.lesson) lines.push(`${c.lesson.heading}. ${c.lesson.text}`, '')
  if (c.next) lines.push(`What's next. ${c.next}`, '')
  for (const x of c.ctas) lines.push(`${x.label}: ${x.href}`)
  if (c.attachmentsNote) lines.push(c.attachmentsNote)
  lines.push('', ...c.signoff, '', c.footer)
  return lines.join('\r\n')
}

const b64 = (buf) => Buffer.from(buf).toString('base64').replace(/.{76}/g, '$&\r\n')
const encodeHeader = (s) => (/^[\x20-\x7E]*$/.test(s) ? s : `=?utf-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`)

/** A draft .eml: Outlook opens X-Unsent messages as an editable, ready-to-send draft. */
export function buildEml({ subject, to = [], html, text, images, attachments = [] }) {
  const mixed = `mixed-${Date.now().toString(36)}`
  const rel = `related-${Date.now().toString(36)}`
  const alt = `alt-${Date.now().toString(36)}`
  const parts = []
  parts.push(`X-Unsent: 1`, `To: ${to.join(', ')}`, `Subject: ${encodeHeader(subject)}`, `MIME-Version: 1.0`, `Content-Type: multipart/mixed; boundary="${mixed}"`, '')
  parts.push(`--${mixed}`, `Content-Type: multipart/related; boundary="${rel}"`, '')
  parts.push(`--${rel}`, `Content-Type: multipart/alternative; boundary="${alt}"`, '')
  parts.push(`--${alt}`, 'Content-Type: text/plain; charset="utf-8"', 'Content-Transfer-Encoding: base64', '', b64(Buffer.from(text, 'utf8')), '')
  parts.push(`--${alt}`, 'Content-Type: text/html; charset="utf-8"', 'Content-Transfer-Encoding: base64', '', b64(Buffer.from(html, 'utf8')), '', `--${alt}--`, '')
  for (const im of images) {
    parts.push(`--${rel}`, `Content-Type: ${im.type}; name="${im.filename}"`, 'Content-Transfer-Encoding: base64', `Content-ID: <${im.cid}>`, `Content-Disposition: inline; filename="${im.filename}"`, '', b64(im.data), '')
  }
  parts.push(`--${rel}--`, '')
  for (const at of attachments) {
    parts.push(`--${mixed}`, `Content-Type: ${at.type}; name="${encodeHeader(at.filename)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${encodeHeader(at.filename)}"`, '', b64(at.data), '')
  }
  parts.push(`--${mixed}--`, '')
  return parts.join('\r\n')
}

/** Renderer contract: see src/lib/spec.mjs viewFor. */
export async function build({ view, outDir, workDir, name, log = console.log, options = {} }) {
  const wanted = (view.formats.email.variants ?? Object.keys(VARIANTS)).filter((v) => VARIANTS[v]?.tier === view.tier)
  const variants = wanted.length ? wanted : Object.keys(VARIANTS).filter((v) => VARIANTS[v].tier === view.tier)
  const heroBytes = readFileSync(asset(brandArt('heroEmail')))
  const logoBytes = readFileSync(asset(brandArt('logo')))
  // Attach the one-pager PDF from this build when it exists and no link was given.
  const pdf = readdirSync(outDir).find((f) => / - One-pager \(/.test(f) && f.endsWith('.pdf'))
  const fmt = view.formats.email
  const files = []
  const texts = []
  for (const variant of variants) {
    const attachments = !fmt.one_pager_url && pdf ? [{ filename: pdf, type: 'application/pdf', data: readFileSync(join(outDir, pdf)) }] : []
    const c = emailContent(view, variant, { video: fmt.video_url, onePager: fmt.one_pager_url, deck: fmt.deck_url, attachments: attachments.map((x) => x.filename) })
    const html = emailHtml(c, { hero: 'cid:hero@cistory', logo: 'cid:logo@cistory' })
    const preview = emailHtml(c, { hero: `data:image/jpeg;base64,${heroBytes.toString('base64')}`, logo: `data:image/png;base64,${logoBytes.toString('base64')}` })
    const stem = `${name} - ${VARIANTS[variant].label}`
    writeFileSync(join(outDir, `${stem}.html`), preview)
    writeFileSync(join(outDir, `${stem}.eml`), buildEml({
      subject: c.subject, to: fmt.to ?? [], html, text: emailText(c), attachments,
      images: [{ cid: 'hero@cistory', filename: 'hero.jpg', type: 'image/jpeg', data: heroBytes }, { cid: 'logo@cistory', filename: 'microsoft.png', type: 'image/png', data: logoBytes }],
    }))
    files.push({ path: join(outDir, `${stem}.eml`), kind: 'eml', label: `Email draft, ${VARIANTS[variant].label} (opens in Outlook)` }, { path: join(outDir, `${stem}.html`), kind: 'html', label: `Email preview, ${VARIANTS[variant].label}` })
    texts.push(...emailTexts(c))
    if (options.preview !== false) {
      const png = join(workDir, `${variant}.png`)
      const htmlFile = join(workDir, `${variant}.html`)
      writeFileSync(htmlFile, preview)
      await withBrowser(async (browser) => {
        const page = await browser.newPage()
        await page.setViewport({ width: 680, height: 900 })
        await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load' })
        await page.screenshot({ path: png, fullPage: true })
      })
      log(`email: preview ${png}`)
    }
  }
  return { files, texts, notes: [`variants: ${variants.join(', ')}`, ...(fmt.video_url ? [] : ['no video link yet: add formats.email.video_url once the video is uploaded'])] }
}

export { LABELS, existsSync }
