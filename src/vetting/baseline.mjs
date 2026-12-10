// Gate A, the story's baseline: a review packet for the engagement owner (every figure, quote, number, artifact and
// source the formats are built from), and recording their approval, which locks those facts by fingerprint.
// Sprint review, December 2026: the person who led the engagement validates its story; nobody approves on their behalf.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import YAML from 'yaml'
import { C, copyright, F } from '../lib/brand.mjs'
import { withBrowser } from '../lib/browser.mjs'
import { SUSTAIN_DAYS, baselineSnapshot, heldFor } from '../lib/lint.mjs'
import { mediaImage } from '../lib/media.mjs'
import { ARTIFACT_KINDS, baselineFacts, baselineState, factChanges, factsFingerprint, metricDisplay, quoteShown, viewFor } from '../lib/spec.mjs'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const row = (cells, tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** A small inline picture of an artifact for the packet, or null when it cannot be made (no PowerPoint, missing file). */
function thumbnail(m) {
  try {
    const file = mediaImage(m)
    if (!file || !existsSync(file)) return null
    const type = /\.jpe?g$/i.test(file) ? 'jpeg' : 'png'
    return `data:image/${type};base64,${readFileSync(file).toString('base64')}`
  } catch {
    return null
  }
}

/** Writes approvals/gate-a-packet-<date>.html (and .pdf): what the engagement owner approves. Returns the files. */
export async function writeBaselinePacket(loaded, { pdf = true, date = today(), thumbnails = true } = {}) {
  const { spec } = loaded
  const v = viewFor(loaded, 'internal')
  const owner = spec.meta.engagement_owner
  const S = Object.fromEntries(spec.sources.map((s) => [s.id, s]))
  const src = (ref) => { const s = S[ref?.ref]; return s ? `${esc(s.title)}${ref.locator ? `, ${esc(ref.locator)}` : ''}${s.date ? ` (${esc(s.date)})` : ''}` : esc(ref?.ref ?? '') }
  const fp = factsFingerprint(spec)
  const state = baselineState(spec)
  const snap = baselineSnapshot(loaded)
  const changes = state === 'changed' && snap ? factChanges(snap.facts, baselineFacts(spec)) : []
  const hero = new Set([...spec.story.results.hero_metrics, ...Object.values(spec.variants ?? {}).flatMap((x) => x.lead_metrics ?? [])])
  const held = (m) => {
    if (m.direction === 'baseline') return 'Starting point (not a result)'
    const h = heldFor(m)
    if (h.ok) return `Held ${h.days} days (since ${esc(m.sustained.since)})${m.sustained.source ? `<br><small>${src(m.sustained.source)}</small>` : ''}`
    // Only the results a story leads with need to show they lasted.
    return hero.has(m.id) ? `<span class="flag">${esc(h.why)}</span>` : ''
  }
  const external = (m) => (m.is_cost ? 'Never (cost figure)' : m.external.allowed ? `Yes, as <span class="num">${esc(metricDisplay(m, 'external'))}</span>` : `No${m.external.fallback ? ` (says "${esc(m.external.fallback)}")` : ''}`)
  const detail = (m) => [m.value != null ? `Value ${esc(m.value)}` : '', m.baseline?.display && m.after?.display ? `${esc(m.baseline.display)}${m.baseline.as_of ? ` (${esc(m.baseline.as_of)})` : ''} to ${esc(m.after.display)}${m.after.as_of ? ` (${esc(m.after.as_of)})` : ''}` : '', m.scope ? esc(m.scope) : '', m.as_of ? `As of ${esc(m.as_of)}` : ''].filter(Boolean).join('<br>')
  const artifacts = v.media.list.filter((m) => ARTIFACT_KINDS.includes(m.kind))
  const artSrc = (id) => { const m = (spec.media ?? []).find((x) => x.id === id); return m?.source ? src(m.source) : m?.kind === 'slide' ? `Slide ${esc(m.slide)} of the source deck` : '' }

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Gate A: ${esc(spec.meta.title)}</title>
<style>
@page { size: 8.5in 11in; margin: 0.6in; }
body { font-family: ${F.webStack}; color: ${C.text}; font-size: 10.5pt; line-height: 1.4; }
h1 { color: ${C.burgundy}; font-size: 20pt; margin: 0 0 4px; } h2 { color: ${C.plum}; font-size: 13pt; margin: 22px 0 8px; border-bottom: 2px solid ${C.surface}; padding-bottom: 4px; }
.label { font-weight: 600; font-size: 9.5pt; } .flag { color: ${C.coral}; font-weight: 600; } .num { font-weight: 700; color: ${C.burgundy}; white-space: nowrap; }
table { border-collapse: collapse; width: 100%; font-size: 9.5pt; } th, td { border: 1px solid ${C.grey30}; padding: 5px 7px; vertical-align: top; text-align: left; }
th { background: ${C.grey10}; } .box { width: 18px; height: 18px; border: 1.5px solid ${C.text}; display: inline-block; }
.brief td:first-child { width: 22%; font-weight: 600; } .sign td { height: 34px; } img.art { width: 100%; max-width: 3.2in; border: 1px solid ${C.grey30}; }
.note { background: ${C.grey10}; padding: 8px 10px; }
</style></head><body>
<div class="label">Continuous Improvement Customer Zero story: Gate A, the facts</div>
<h1>${esc(spec.meta.title)}</h1>
<p>For <strong>${esc(owner?.name ?? 'the engagement owner')}</strong>${owner?.role ? `, ${esc(owner.role)}` : ''}, who led this engagement. Prepared ${esc(date)} by ${esc(spec.meta.owner ?? 'the CI team')}.
Story <code>${esc(spec.meta.slug)}</code>, facts fingerprint <code>${fp}</code>.</p>
<p class="note">You led this work, so you approve its facts before anything is shared. Every format (video, one-pager, case slide, email, deck) is built from these facts only, and they stay locked once you approve: a changed figure, quote or artifact comes back to you. Headlines, audience angles and variants can be reworded later without a new approval, but they can only use the facts below.
${state === 'approved' ? `<br><strong>Already approved</strong> by ${esc(spec.approvals.baseline.approved_by)} on ${esc(spec.approvals.baseline.approved_on)}.` : ''}${state === 'changed' ? `<br><span class="flag">Changed since ${esc(spec.approvals.baseline.approved_by)} approved them on ${esc(spec.approvals.baseline.approved_on)}${changes.length ? `: ${esc(changes.join('; '))}` : ''}.</span>` : ''}</p>

<h2>1. The story in brief</h2>
<table class="brief">
${row(['Headline', esc(v.headline)])}
${row(['Summary', esc(v.summary)])}
${row(['The challenge', esc(v.challenge.summary[0] ?? '')])}
${row(['What the team did', esc(v.approach.summary[0] ?? '')])}
${row(['Results', esc(v.results.summary[0] ?? '')])}
${v.lesson ? row(['The CI lesson', esc(v.lesson)]) : ''}
</table>

<h2>2. Figures (${spec.metrics.length})</h2>
<p>Hero results must have held at least ${SUSTAIN_DAYS} days before a story leads with them externally.</p>
<table>${row(['Figure', 'Detail', 'Source and confidence', 'Held', 'External use', 'Correct?'], 'th')}
${spec.metrics.map((m) => row([`<span class="num">${esc(m.display)}</span> ${esc(m.label)}${hero.has(m.id) ? '<br><small>Hero result</small>' : ''}`, detail(m), `${src(m.source)}<br><small>${esc(m.confidence)}</small>`, held(m), external(m), '<span class="box"></span>'])).join('')}
</table>

${(spec.allowed_numbers ?? []).length ? `<h2>3. Other numbers in the text</h2>
<table>${row(['Number', 'What it is', 'Source', 'External', 'Correct?'], 'th')}
${spec.allowed_numbers.map((n) => row([`<span class="num">${esc(n.value)}</span>`, esc(n.reason ?? ''), src(n.source), n.external === false ? 'No' : 'Yes', '<span class="box"></span>'])).join('')}
</table>` : '<h2>3. Other numbers in the text</h2><p>None.</p>'}

<h2>4. Quotes</h2>
${(spec.quotes ?? []).length ? `<p>Only quotes that say what changed or what was learned appear in the formats; quotes about the problem, and thanks or praise, are kept as context.</p>
<table>${row(['Quote', 'Speaker', 'Source', 'Use', 'Consent', 'Correct?'], 'th')}
${spec.quotes.map((q) => row([`&ldquo;${esc(q.text)}&rdquo;${q.edited ? '<br><small class="flag">Tightened from the source: confirm the wording</small>' : ''}`, `${esc(q.speaker.name)}${q.speaker.role ? `, ${esc(q.speaker.role)}` : ''}`, src(q.source), `${esc(q.purpose ?? 'no purpose set')}<br><small>${quoteShown(q) ? 'Shown' : 'Not shown'}</small>`, `internal: ${esc(q.consent.internal)}<br>external: ${esc(q.consent.external)}`, '<span class="box"></span>'])).join('')}
</table>` : '<p>None.</p>'}

<h2>5. Artifacts shown as the work (${artifacts.length})</h2>
${artifacts.length ? `<table>${row(['Artifact', 'Caption', 'From', 'Shown in', 'Correct?'], 'th')}
${artifacts.map((m) => { const pic = thumbnails ? thumbnail(m) : null; return row([pic ? `<img class="art" src="${pic}" alt="${esc(m.alt ?? m.caption ?? m.id)}">` : `<code>${esc(m.id)}</code>`, esc(m.caption ?? ''), artSrc(m.id), esc((spec.media.find((x) => x.id === m.id)?.tiers ?? []).join(', ')), '<span class="box"></span>']) }).join('')}
</table>` : '<p>None.</p>'}

<h2>6. Sources</h2>
<table>${row(['Id', 'Source', 'Date', 'Owner'], 'th')}
${spec.sources.map((s) => row([esc(s.id), `${esc(s.title)}${s.notes ? `<br><small>${esc(s.notes)}</small>` : ''}`, esc(s.date ?? ''), esc(s.owner ?? '')])).join('')}
</table>

<h2>7. Decision</h2>
<p><span class="box"></span> Approve the facts as listed &nbsp; <span class="box"></span> Approve with the changes marked &nbsp; <span class="box"></span> Do not approve</p>
<table class="sign">${row(['Engagement owner', 'Decision', 'Date'], 'th')}${row([esc(owner?.name ?? ''), '', ''])}</table>
<p><small>Recorded in the story with: node src/cli.mjs approve-baseline "&lt;story.yaml&gt;" --by "${esc(owner?.name ?? '<engagement owner>')}". ${esc(copyright())}</small></p>
</body></html>`

  const dir = join(loaded.dir, 'approvals')
  mkdirSync(dir, { recursive: true })
  const stem = `gate-a-packet-${date}`
  const htmlFile = join(dir, `${stem}.html`)
  writeFileSync(htmlFile, html)
  const out = [htmlFile]
  if (pdf) {
    const pdfFile = join(dir, `${stem}.pdf`)
    await withBrowser(async (browser) => {
      const page = await browser.newPage()
      await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load' })
      await page.pdf({ path: pdfFile, preferCSSPageSize: true, printBackground: true })
    })
    out.push(pdfFile)
  }
  return out
}

/** Top-level block of a YAML file as [start, end) line indexes, or null. */
function topBlock(lines, key) {
  const start = lines.findIndex((l) => new RegExp(`^${key}:\\s*(#.*)?$`).test(l))
  if (start < 0) return null
  let end = start + 1
  while (end < lines.length && (/^\s/.test(lines[end]) || lines[end].trim() === '')) end++
  return [start, end]
}

const q = (s) => JSON.stringify(String(s))

/**
 * Story text with `approvals.baseline` set (replacing an earlier one) and a draft status moved to gate-a-approved.
 * A targeted edit, so the rest of the file keeps its own formatting and comments.
 */
export function withBaseline(text, { by, on, fingerprint, note = null }) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const meta = topBlock(lines, 'meta')
  if (meta) for (let i = meta[0] + 1; i < meta[1]; i++) if (/^ {2}status:\s*draft\s*(#.*)?$/.test(lines[i])) lines[i] = '  status: gate-a-approved'
  let block = topBlock(lines, 'approvals')
  if (!block) {
    while (lines.length && lines.at(-1).trim() === '') lines.pop()
    lines.push('', 'approvals:')
    block = [lines.length - 1, lines.length]
  }
  const [start, end] = block
  // Drop an earlier baseline block (its key line and the lines indented under it).
  for (let i = start + 1; i < end; i++) {
    if (!/^ {2}baseline:/.test(lines[i])) continue
    let j = i + 1
    while (j < end && (/^ {4}/.test(lines[j]) || lines[j].trim() === '')) j++
    lines.splice(i, j - i)
    break
  }
  const entry = ['  baseline:', `    approved_by: ${q(by)}`, `    approved_on: ${on}`, `    fingerprint: ${fingerprint}`, ...(note ? [`    notes: ${q(note)}`] : [])]
  lines.splice(start + 1, 0, ...entry)
  return lines.join(eol)
}

/**
 * Record the engagement owner's approval: approvals.baseline in story.yaml and approvals/baseline.json (the approved
 * facts, so a later change can be listed). `by` must be the engagement owner.
 */
export function recordBaseline(loaded, { by, on = today(), note = null }) {
  const owner = loaded.spec.meta.engagement_owner?.name
  if (!owner) throw new Error('set meta.engagement_owner (the person who led the engagement) first: Gate A is their approval')
  if (!by || by.trim().toLowerCase() !== owner.trim().toLowerCase()) throw new Error(`Gate A is the engagement owner's approval: --by must be ${owner}${by ? `, not ${by}` : ''}`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) throw new Error(`--on must be a date like ${today()}`)
  const fingerprint = factsFingerprint(loaded.spec)
  const text = withBaseline(readFileSync(loaded.file, 'utf8'), { by: owner, on, fingerprint, note })
  const check = YAML.parse(text)
  if (check?.approvals?.baseline?.fingerprint !== fingerprint || factsFingerprint(check) !== fingerprint) throw new Error('could not record the approval cleanly in story.yaml (nothing was written)')
  writeFileSync(loaded.file, text)
  const dir = join(loaded.dir, 'approvals')
  mkdirSync(dir, { recursive: true })
  const snapFile = join(dir, 'baseline.json')
  writeFileSync(snapFile, JSON.stringify({ approved_by: owner, approved_on: on, fingerprint, facts: baselineFacts(loaded.spec) }, null, 2))
  return { fingerprint, snapFile }
}
