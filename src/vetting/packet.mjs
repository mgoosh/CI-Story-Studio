// External sign-off packet: every claim, quote, name change and asset an approver needs to see, with its source.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { C, copyright, F } from '../lib/brand.mjs'
import { withBrowser } from '../lib/browser.mjs'
import { storyDirOf } from '../lib/paths.mjs'
import { metricDisplay, quoteShown, viewFor } from '../lib/spec.mjs'
import { strayFiles, unmanagedFiles } from './vet.mjs'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const row = (cells, tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`

export async function writePacket(loaded, { version, pdf = true } = {}) {
  const { spec } = loaded
  const ext = viewFor(loaded, 'external')
  const S = Object.fromEntries(spec.sources.map((s) => [s.id, s]))
  const src = (ref) => { const s = S[ref.ref]; return s ? `${esc(s.title)}${ref.locator ? `, ${esc(ref.locator)}` : ''}${s.date ? ` (${esc(s.date)})` : ''}` : esc(ref.ref) }
  const allowed = spec.metrics.filter((m) => metricDisplay(m, 'external') != null)
  const withheld = spec.metrics.filter((m) => metricDisplay(m, 'external') == null)
  const dir = join(storyDirOf(loaded.file), 'approvals')
  mkdirSync(dir, { recursive: true })
  const manifestFile = version ? join(storyDirOf(loaded.file), 'outputs', 'external', version, 'manifest.json') : null
  const manifest = manifestFile && existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : null
  const vetFile = manifestFile ? join(storyDirOf(loaded.file), 'outputs', 'external', version, 'vetting-report.txt') : null
  const vet = vetFile && existsSync(vetFile) ? readFileSync(vetFile, 'utf8') : null
  const outDir = manifestFile ? dirname(manifestFile) : null
  const extra = manifest ? [...unmanagedFiles(outDir, manifest), ...strayFiles(dirname(outDir)).map((f) => `..\\${f}`)] : []

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Sign-off packet: ${esc(spec.meta.title)}</title>
<style>
@page { size: 8.5in 11in; margin: 0.6in; }
body { font-family: ${F.webStack}; color: ${C.text}; font-size: 10.5pt; line-height: 1.4; }
h1 { color: ${C.burgundy}; font-size: 20pt; margin: 0 0 4px; } h2 { color: ${C.plum}; font-size: 13pt; margin: 22px 0 8px; border-bottom: 2px solid ${C.surface}; padding-bottom: 4px; }
.label { font-weight: 600; font-size: 9.5pt; } .draft { color: ${C.coral}; font-weight: 700; }
table { border-collapse: collapse; width: 100%; font-size: 9.5pt; } th, td { border: 1px solid ${C.grey30}; padding: 5px 7px; vertical-align: top; text-align: left; }
th { background: ${C.grey10}; } .num { font-weight: 700; color: ${C.burgundy}; white-space: nowrap; } .box { width: 18px; height: 18px; border: 1.5px solid ${C.text}; display: inline-block; }
.sign td { height: 34px; } pre { white-space: pre-wrap; font-size: 8.5pt; background: ${C.grey10}; padding: 8px; }
</style></head><body>
<div class="label">Continuous Improvement Success Story: external sign-off packet</div>
<h1>${esc(spec.meta.title)}</h1>
<p><span class="draft">${esc(ext.marker ?? 'Approved for external use')}</span><br>
Story: <code>${esc(spec.meta.slug)}</code>${version ? `, build ${esc(version)}` : ''}. Prepared ${new Date().toISOString().slice(0, 10)} by ${esc(spec.meta.owner ?? 'the CI team')}.
Approver: ${esc(spec.approvals?.external_approver?.name ?? 'TBD')}${spec.approvals?.external_approver?.role ? `, ${esc(spec.approvals.external_approver.role)}` : ''}.</p>
<p>External outputs use only the claims below, in the external form shown. People, teams and codenames are replaced as listed in section 4. Mark each claim, then return this packet or update the story spec (set <code>external.approved_by</code> and <code>approved_on</code> per metric, and <code>approvals.status: approved</code>).</p>

<h2>1. Claims to approve (${allowed.length})</h2>
<table>${row(['Claim (external form)', 'Internal figure', 'Source', 'Confidence', 'Approved', 'Change or remove'], 'th')}
${allowed.map((m) => row([`<span class="num">${esc(metricDisplay(m, 'external'))}</span> ${esc(m.external.label ?? m.label)}${m.external.note ? `<br><em>${esc(m.external.note)}</em>` : ''}`, `${esc(m.display)}${m.scope ? `<br><small>${esc(m.scope)}</small>` : ''}`, src(m.source), esc(m.confidence), m.external.approved_by ? `${esc(m.external.approved_by)} ${esc(m.external.approved_on ?? '')}` : '<span class="box"></span>', ''])).join('')}
</table>

<h2>2. Withheld from external outputs (${withheld.length})</h2>
<table>${row(['Internal figure', 'Why withheld', 'External wording instead'], 'th')}
${withheld.map((m) => row([`<span class="num">${esc(m.display)}</span> ${esc(m.label)}`, m.is_cost ? 'Cost figure (never external)' : 'Not cleared for external use', esc(m.external.fallback ?? '(line omitted)')])).join('')}
</table>

<h2>3. Quotes</h2>
<p>Only quotes that say what changed or what was learned can appear; quotes about the problem and praise are never used.</p>
<table>${row(['Quote', 'Speaker (internal)', 'External attribution', 'Consent', 'Edited from source'], 'th')}
${(spec.quotes ?? []).filter(quoteShown).map((q) => row([`&ldquo;${esc(q.text)}&rdquo;<br><small>${src(q.source)}</small>`, `${esc(q.speaker.name)}${q.speaker.role ? `, ${esc(q.speaker.role)}` : ''}`, esc(q.external_attribution ?? q.speaker.role ?? ''), `internal: ${esc(q.consent.internal)}<br>external: ${esc(q.consent.external)}`, q.edited ? 'Yes, confirm with the speaker' : 'No'])).join('')}
</table>

<h2>4. Names replaced in external outputs</h2>
<table>${row(['Internal name', 'Kind', 'External wording'], 'th')}
${(spec.entities ?? []).filter((e) => e.external !== e.match).map((e) => row([`${esc(e.match)}${e.aliases?.length ? ` <small>(also ${esc(e.aliases.join(', '))})</small>` : ''}`, esc(e.kind), esc(e.external)])).join('')}
</table>

<h2>5. Images and clips</h2>
${(spec.media ?? []).length ? `<table>${row(['Asset', 'Kind', 'Tiers', 'Consent'], 'th')}${spec.media.map((m) => row([esc(m.caption ?? m.path), esc(m.kind), esc(m.tiers.join(', ')), esc(m.consent ?? 'n/a')])).join('')}</table>` : '<p>None.</p>'}

<h2>6. Outputs in this build</h2>
${manifest ? `<table>${row(['Format', 'Files'], 'th')}${Object.entries(manifest.formats).map(([f, r]) => row([esc(f), r.error ? `<span class="draft">failed: ${esc(r.error)}</span>` : (r.files ?? []).map((x) => esc(x.path)).join('<br>')])).join('')}${extra.length ? row(['<span class="draft">not built</span>', `${extra.map(esc).join('<br>')}<br><small>Hand-made or copied in: vetted with the same checks (see the report below), but not produced from the approved story.</small>`]) : ''}</table>` : '<p>No external build recorded for this version yet.</p>'}
${vet ? `<pre>${esc(vet)}</pre>` : ''}

<h2>7. Sources</h2>
<table>${row(['Id', 'Source', 'Date', 'Sensitivity'], 'th')}
${spec.sources.map((s) => row([esc(s.id), `${esc(s.title)}${s.notes ? `<br><small>${esc(s.notes)}</small>` : ''}`, esc(s.date ?? ''), esc(s.sensitivity ?? 'unknown') + (s.encrypted ? ' (encrypted)' : '')])).join('')}
</table>

<h2>8. Sign-off</h2>
<table class="sign">${row(['Approver', 'Role', 'Decision', 'Date'], 'th')}${row(['', '', '', ''])}</table>
<p><small>${esc(copyright())}</small></p>
</body></html>`
  const stem = `signoff-packet${version ? `-${version}` : ''}`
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
