// Story catalog: the system of record for Customer Zero stories, plus candidate stories from the CI Event Repository.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { C, F, copyright } from './lib/brand.mjs'
import { SUSTAIN_DAYS, lintStory, readiness } from './lib/lint.mjs'
import { LIBRARY, STORIES } from './lib/paths.mjs'
import { baselineState, loadStory, quoteShown } from './lib/spec.mjs'
import { strayFiles, unmanagedFiles } from './vetting/vet.mjs'

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const REPORT = /report|readout|read-out|summary|outbrief|out-brief/i
const STOP = new Set('the and for with from into how use using every employee employees story customer zero microsoft'.split(' '))
const words = (s) => new Set(String(s ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)))
function jaccard(a, b) {
  const A = words(a)
  const B = words(b)
  if (!A.size || !B.size) return 0
  let n = 0
  for (const w of A) if (B.has(w)) n++
  return n / (A.size + B.size - n)
}

/**
 * Stories in `dir` that may tell the same engagement as a new story: the same `meta.engagement`, or a slug, title or
 * engagement name that shares most of its words. One story per engagement (sprint review, December 2026).
 */
export function similarStories(dir = STORIES, { slug, engagement = null }) {
  if (!existsSync(dir)) return []
  const out = []
  for (const s of readdirSync(dir)) {
    const file = join(dir, s, 'story.yaml')
    if (!existsSync(file)) continue
    let meta
    try { meta = loadStory(file).spec.meta ?? {} } catch { continue }
    const same = engagement && meta.engagement && engagement.trim().toLowerCase() === String(meta.engagement).trim().toLowerCase()
    const score = Math.max(jaccard(slug, s), jaccard(slug, meta.title), engagement ? Math.max(jaccard(engagement, meta.engagement), jaccard(engagement, meta.title)) : 0)
    if (same || score >= 0.5) out.push({ slug: s, title: meta.title ?? s, engagementOwner: meta.engagement_owner?.name ?? null, status: meta.status ?? 'unknown', score })
  }
  return out.sort((a, b) => b.score - a.score)
}

export function eventRepository() {
  if (process.env.CI_EVENT_REPOSITORY) return process.env.CI_EVENT_REPOSITORY
  const root = resolve(LIBRARY, '..', '..')
  const hit = existsSync(root) ? readdirSync(root).find((d) => d.startsWith('CI Central - Event Repository')) : null
  return hit ? join(root, hit) : null
}

/** Every story in the library with its status, hero metrics, builds per tier and approval state. */
export function scanStories(dir = STORIES) {
  if (!existsSync(dir)) return []
  const out = []
  for (const slug of readdirSync(dir)) {
    const file = join(dir, slug, 'story.yaml')
    if (!existsSync(file)) continue
    try {
      const loaded = loadStory(file)
      const r = lintStory(loaded)
      const builds = {}
      for (const tier of ['internal', 'external']) {
        const tdir = join(dir, slug, 'outputs', tier)
        if (!existsSync(tdir)) continue
        const versions = readdirSync(tdir).filter((v) => /^v\d+$/.test(v) && existsSync(join(tdir, v, 'manifest.json'))).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
        if (versions.length) {
          const latest = versions.at(-1)
          const m = JSON.parse(readFileSync(join(tdir, latest, 'manifest.json'), 'utf8'))
          const extra = unmanagedFiles(join(tdir, latest), m).length + strayFiles(tdir).length
          builds[tier] = { version: latest, formats: Object.keys(m.formats).filter((f) => !m.formats[f].error && !m.formats[f].skipped), builtAt: m.builtAt, extra }
        }
      }
      const s = loaded.spec
      const B = s.approvals?.baseline
      const ready = readiness(s)
      out.push({
        slug, file, title: s.meta.title, status: s.meta.status, owner: s.meta.owner, updated: s.meta.updated, period: s.meta.period,
        engagement: s.meta.engagement ?? null, engagementOwner: s.meta.engagement_owner?.name ?? null,
        facts: { state: baselineState(s), by: B?.approved_by ?? null, on: B?.approved_on ?? null },
        readiness: ready.status, readinessNotes: ready.checks.filter((c) => !c.ok).map((c) => `${c.id} ${c.why}`),
        variants: Object.keys(s.variants ?? {}),
        hero: r.views?.internal?.results.hero.map((m) => `${m.display} ${m.label}`) ?? [],
        gateA: r.errors.length ? `${r.errors.length} error(s)` : 'clean',
        builds, approval: s.approvals?.status ?? 'not-requested',
        consent: (s.quotes ?? []).filter(quoteShown).map((q) => `${q.speaker.name}: ${q.consent.external}`),
        sources: (s.sources ?? []).map((x) => x.path).filter(Boolean),
      })
    } catch (e) {
      out.push({ slug, file, title: slug, status: 'unreadable', error: e.message, hero: [], builds: {}, sources: [] })
    }
  }
  return out
}

function walk(dir, depth, files = []) {
  if (depth < 0) return files
  let entries = []
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return files }
  for (const e of entries) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, depth - 1, files)
    else if (/\.(pptx|docx|pdf|xlsx)$/i.test(e.name)) files.push(p)
  }
  return files
}

/** Initiative folders (area / initiative) in the Event Repository, with how much report-out material each holds. */
export function scanCandidates(repo = eventRepository(), stories = []) {
  if (!repo || !existsSync(repo)) return []
  const covered = stories.flatMap((s) => s.sources).map((p) => resolve(p).toLowerCase())
  const out = []
  for (const area of readdirSync(repo, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    for (const init of readdirSync(join(repo, area.name), { withFileTypes: true }).filter((e) => e.isDirectory() && !/template/i.test(e.name))) {
      const dir = join(repo, area.name, init.name)
      const files = walk(dir, 3)
      if (!files.length) continue
      const reports = files.filter((f) => REPORT.test(f.split(/[\\/]/).pop()))
      const latest = Math.max(...files.map((f) => { try { return statSync(f).mtimeMs } catch { return 0 } }))
      const has = covered.some((p) => p.startsWith(dir.toLowerCase()))
      // Recent work may not have shown that its results hold yet (stories wait until they have).
      const recent = Date.now() - latest < SUSTAIN_DAYS * 86400000
      out.push({ area: area.name, initiative: init.name, dir, files: files.length, reports: reports.length, latest: new Date(latest).toISOString().slice(0, 10), story: has, recent })
    }
  }
  // Most report-out material and most recent first: the likeliest stories with evidence behind them.
  return out.sort((a, b) => (b.reports - a.reports) || b.latest.localeCompare(a.latest))
}

export function writeCatalog({ withCandidates = true } = {}) {
  const stories = scanStories()
  const candidates = withCandidates ? scanCandidates(eventRepository(), stories) : []
  const builds = (s) => ['internal', 'external'].map((t) => (s.builds[t] ? `${t} ${s.builds[t].version}: ${s.builds[t].formats.join(', ')}${s.builds[t].extra ? ` <span class="warn">(+${s.builds[t].extra} file(s) not built here)</span>` : ''}` : `${t}: none`)).join('<br>')
  const facts = (s) => (s.facts?.state === 'approved' ? `<span class="ok">Approved</span> by ${esc(s.facts.by)}, ${esc(s.facts.on)}` : s.facts?.state === 'changed' ? `<span class="warn">Changed since</span> ${esc(s.facts.by)} approved them (${esc(s.facts.on)})` : `<span class="warn">Pending</span> ${esc(s.engagementOwner ?? 'engagement owner not named')}`)
  const READY = { ready: '<span class="ok">Results held</span>', 'too-early': '<span class="warn">Too early</span>', plan: '<span class="warn">Leads with a plan</span>' }
  // One story per engagement: two stories naming the same engagement are flagged for merging into one with variants.
  const twice = new Set(stories.filter((s) => s.engagement && stories.some((o) => o !== s && o.engagement && o.engagement.toLowerCase() === s.engagement.toLowerCase())).map((s) => s.slug))
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Customer Zero story catalog</title><style>
body { font-family: ${F.webStack}; color: ${C.text}; margin: 32px; font-size: 13px; }
h1 { color: ${C.burgundy}; margin: 0 0 4px; } h2 { color: ${C.plum}; margin-top: 28px; }
table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid ${C.grey30}; padding: 6px 8px; vertical-align: top; text-align: left; }
th { background: ${C.grey10}; } .ok { color: #2E7D46; font-weight: 600; } .warn { color: ${C.coral}; font-weight: 600; } small { color: ${C.grey60 ?? '#666'}; }
</style></head><body>
<div><strong>Continuous Improvement</strong></div><h1>Customer Zero story catalog</h1>
<p>Generated ${new Date().toISOString().slice(0, 10)} by CI Story Studio. ${stories.length} stor${stories.length === 1 ? 'y' : 'ies'} in the library. One story per engagement: its facts are approved once by the engagement owner, and other audiences get variants of it.</p>
<h2>Stories</h2>
<table><tr><th>Story</th><th>Status</th><th>Facts (Gate A)</th><th>Results</th><th>Hero metrics (internal)</th><th>Builds</th><th>External approval</th><th>Quote consent (external)</th></tr>
${stories.map((s) => `<tr><td><strong>${esc(s.title)}</strong><br><code>${esc(s.slug)}</code>${s.engagementOwner ? `<br>Engagement owner: ${esc(s.engagementOwner)}` : ''}${s.owner ? `<br>Maintained by: ${esc(s.owner)}` : ''}${s.variants?.length ? `<br>Variants: ${s.variants.map(esc).join(', ')}` : ''}${twice.has(s.slug) ? '<br><span class="warn">Another story tells this engagement</span>' : ''}</td>
<td>${esc(s.status)}<br>Gate A: <span class="${s.gateA === 'clean' ? 'ok' : 'warn'}">${esc(s.gateA ?? s.error)}</span></td>
<td>${s.facts ? facts(s) : ''}</td>
<td>${READY[s.readiness] ?? ''}${s.readinessNotes?.length ? `<br><small>${s.readinessNotes.map(esc).join('<br>')}</small>` : ''}</td>
<td>${s.hero.map(esc).join('<br>')}</td><td>${builds(s)}</td>
<td class="${s.approval === 'approved' ? 'ok' : 'warn'}">${esc(s.approval)}</td><td>${(s.consent ?? []).map(esc).join('<br>')}</td></tr>`).join('')}
</table>
${withCandidates ? `<h2>Candidate stories from the CI Event Repository</h2>
<p>Initiative folders ranked by report-out material and recency. A story waits until its results have held ${SUSTAIN_DAYS} days, so recent work is marked. A story with evidence behind it starts with <code>node src/cli.mjs new &lt;slug&gt; --engagement "&lt;initiative&gt;"</code>.</p>
<table><tr><th>Area</th><th>Initiative</th><th>Report-outs</th><th>Files</th><th>Latest file</th><th>Story</th></tr>
${candidates.map((c) => `<tr><td>${esc(c.area)}</td><td>${esc(c.initiative)}</td><td>${c.reports}</td><td>${c.files}</td><td>${c.latest}${c.recent ? '<br><small>Recent: results may not have held yet</small>' : ''}</td><td>${c.story ? '<span class="ok">yes</span>' : ''}</td></tr>`).join('')}
</table>` : ''}
<p><small>${esc(copyright())}</small></p></body></html>`
  const file = join(dirname(STORIES), 'catalog.html')
  writeFileSync(file, html)
  return { file, stories, candidates }
}
