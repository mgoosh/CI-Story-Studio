// Gate B (every build) and Gate C (external) checks on what the renderers actually produced.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { PROCESS_MAP_AGENT, PROCESS_MAP_PYTHON, ROOT } from '../lib/paths.mjs'
import { entityHits, entityRules, forbiddenChars, numberTokens } from '../lib/text.mjs'

// Bare list ordinals ("1.") are layout, not claims.
const ORDINAL = /^\s*\d{1,2}[.)]\s*$/

/** Numbers in a text that do not trace to the tier's allowed set. */
export function untracedNumbers(text, allowed) {
  if (ORDINAL.test(text)) return []
  return numberTokens(text).filter((t) => !allowed.has(t.norm)).map((t) => t.raw)
}

/** Names that must not appear in this tier's outputs (external only; contacts cleared for external are allowed). */
function leakRules(spec, tier) {
  if (tier !== 'external') return []
  const cleared = new Set((spec.contacts ?? []).filter((c) => (c.tiers ?? []).includes('external')).map((c) => c.name.toLowerCase()))
  return entityRules(spec.entities).filter((r) => !cleared.has(r.match.toLowerCase()))
}

/** Run the process-map privacy-lint on a deck with a names file of the spec's people (codenames are checked exactly
 * by the entity check; splitting them into "name parts" would flag every ordinary word they contain). */
export function privacyLintDeck(pptx, spec) {
  if (!existsSync(PROCESS_MAP_PYTHON) || !existsSync(join(PROCESS_MAP_AGENT, 'cli.py'))) return { skipped: 'process-map privacy-lint not installed' }
  const names = [...new Set((spec.entities ?? []).filter((e) => ['person', 'customer'].includes(e.kind) && e.external !== e.match)
    .flatMap((e) => [e.match, ...(e.aliases ?? [])]))]
  const cleared = new Set((spec.contacts ?? []).filter((c) => (c.tiers ?? []).includes('external')).map((c) => c.name.toLowerCase()))
  const namesFile = join(mkdtempSync(join(tmpdir(), 'cz-names-')), 'names.txt')
  writeFileSync(namesFile, names.filter((n) => !cleared.has(n.toLowerCase())).join('\n') + '\n', 'utf8')
  const r = spawnSync(PROCESS_MAP_PYTHON, ['cli.py', 'privacy-lint', pptx, '--audience', 'senior', '--names-file', namesFile, '--json'], { cwd: PROCESS_MAP_AGENT, encoding: 'utf8', timeout: 180000 })
  try {
    return JSON.parse(r.stdout)
  } catch {
    return { error: (r.stderr || r.stdout || '').slice(-400) }
  }
}

function summarizePrivacy(report) {
  if (report.skipped || report.error) return { findings: [], note: report.skipped ?? `privacy-lint failed: ${report.error}` }
  const list = report.findings ?? report.issues ?? report.results ?? []
  return { findings: list.map((f) => ({ text: `${f.code ?? f.reason ?? 'FINDING'} at ${f.location ?? f.place ?? f.where ?? '?'}${f.count ? ` (x${f.count})` : ''}`, location: String(f.location ?? '') })), note: report.verdict ?? report.status ?? null }
}

/** Library metadata check for a delivered Office file (see library_meta.py): { benign, reasons } or null if unavailable. */
function libraryMeta(file) {
  const r = spawnSync('python', [join(ROOT, 'src', 'vetting', 'library_meta.py'), file], { encoding: 'utf8', timeout: 60000 })
  try {
    return JSON.parse(r.stdout)
  } catch {
    return null
  }
}
const METADATA_LOCATION = /^custom (property|XML part)\b/

// Bookkeeping files in an output folder, and editor or sync leftovers, are not deliverables.
const NOT_DELIVERABLE = /^(manifest\.json|vetting-report\.txt|desktop\.ini|thumbs\.db)$|^(~\$|\.~lock|\.)/i
const PICTURE = /\.(png|jpe?g|gif|bmp|svg|webp|mp4|mov|m4v|avi|wav|m4a|mp3)$/i
// A bare page or slide number field ("3") is layout, not a claim.
const PAGE_NUMBER = /^\s*\d{1,3}\s*$/

function filesIn(dir, base = dir) {
  const out = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (NOT_DELIVERABLE.test(e.name)) continue
    const full = join(dir, e.name)
    if (e.isDirectory()) out.push(...filesIn(full, base))
    else out.push(relative(base, full))
  }
  return out
}

/** Files in an output folder that no format in the manifest produced (hand-made or copied in), as relative paths. */
export function unmanagedFiles(outDir, manifest) {
  if (!outDir || !existsSync(outDir)) return []
  const built = new Set(Object.values(manifest?.formats ?? {}).flatMap((r) => (r.files ?? []).map((f) => f.path.toLowerCase())))
  return filesIn(outDir).filter((f) => !built.has(f.toLowerCase()))
}

/** Files sitting directly in a tier folder (outputs\<tier>), outside every version folder. */
export function strayFiles(tierDir) {
  if (!tierDir || !existsSync(tierDir)) return []
  return readdirSync(tierDir, { withFileTypes: true }).filter((e) => e.isFile() && !NOT_DELIVERABLE.test(e.name)).map((e) => e.name)
}

/** Text of files through extract_text.py: { [path]: { texts, error } }. */
function extractTexts(files) {
  if (!files.length) return {}
  const r = spawnSync('python', [join(ROOT, 'src', 'vetting', 'extract_text.py'), ...files], { encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  try {
    return JSON.parse(r.stdout)
  } catch {
    return Object.fromEntries(files.map((f) => [f, { texts: [], error: `text extraction failed: ${(r.stderr || '').trim().slice(-200)}` }]))
  }
}

/**
 * Vet the files in a tier folder the build did not make: hand-made files in the version folder, and stray files
 * directly in the tier folder. They get the same checks as rendered text; in the external tier a problem, or a file
 * that cannot be read, blocks delivery, while internally it is a warning.
 */
function vetUnmanaged(loaded, view, manifest, rules, { errors, warnings, info }, { privacy }) {
  if (!manifest.outDir) return []
  const tierDir = dirname(manifest.outDir)
  const files = [
    ...unmanagedFiles(manifest.outDir, manifest).map((f) => ({ label: f, full: join(manifest.outDir, f), stray: false })),
    ...strayFiles(tierDir).map((f) => ({ label: `..\\${f}`, full: join(tierDir, f), stray: true })),
  ]
  const ext = view.tier === 'external'
  const flag = (x) => (ext ? errors : warnings).push(x)
  const report = []
  const texts = extractTexts(files.filter((f) => !PICTURE.test(f.full)).map((f) => f.full))
  for (const { label: f, full, stray } of files) {
    const where = `unmanaged:${f}`
    const origin = stray ? `outside every version folder (in outputs\\${view.tier}), not built by CI Story Studio` : 'not built by CI Story Studio'
    if (PICTURE.test(f)) {
      ;(ext ? warnings : info).push({ where, message: `${origin} and not text-checked (images and video): a person must review it` })
      report.push({ file: f, checked: 0, problems: 0, note: 'not text-checked' })
      continue
    }
    const t = texts[full] ?? { texts: [], error: 'no text extracted' }
    if (t.error) {
      flag({ where, message: `${origin}, and ${t.error}: move it out of this folder, or check it by hand` })
      report.push({ file: f, checked: 0, problems: 1, note: t.error })
      continue
    }
    let problems = 0
    for (const { where: w, text } of t.texts) {
      if (PAGE_NUMBER.test(text)) continue
      for (const c of forbiddenChars(text)) { flag({ where: `${where}:${w}`, message: `${c.name} in "...${c.context}..."` }); problems++ }
      const bad = untracedNumbers(text, view.allowedNumbers)
      if (bad.length) { flag({ where: `${where}:${w}`, message: `untraced number(s) ${bad.join(', ')}${ext ? ' (not approved for external use)' : ''}` }); problems++ }
      const hits = entityHits(text, rules)
      if (hits.length) { flag({ where: `${where}:${w}`, message: `names ${hits.join(', ')} (external outputs must be genericized)` }); problems++ }
    }
    if (view.marker && !t.texts.some((x) => x.text.includes(view.marker))) { flag({ where, message: `draft marker "${view.marker}" is missing` }); problems++ }
    if (privacy && ext && /\.pptx$/i.test(f)) {
      const p = summarizePrivacy(privacyLintDeck(full, loaded.spec))
      const meta = p.findings.some((x) => METADATA_LOCATION.test(x.location)) ? libraryMeta(full) : null
      for (const x of p.findings) if (!(meta?.benign && METADATA_LOCATION.test(x.location))) warnings.push({ where, message: `privacy-lint ${x.text}` })
    }
    if (stray) warnings.push({ where, message: `${origin}: move it into the reference library or a version folder` })
    info.push({ where, message: `${origin}: ${t.texts.length} string(s) checked, ${problems} problem(s)` })
    report.push({ file: f, checked: t.texts.length, problems, stray })
  }
  return report
}

/**
 * Check one tier's build. `manifest.formats[f].texts` are the strings each renderer reported it rendered. Files in
 * `manifest.outDir` that no format produced are checked too (`unmanaged: false` skips them).
 * Errors block delivery; warnings need a human look. Returns { errors, warnings, info, tier, unmanaged }.
 */
export function vetBuild(loaded, view, manifest, { privacy = true, unmanaged = true } = {}) {
  const errors = []
  const warnings = []
  const info = []
  const rules = leakRules(loaded.spec, view.tier)
  for (const [format, r] of Object.entries(manifest.formats)) {
    if (r.skipped) { info.push({ where: format, message: `not built: ${r.skipped}` }); continue }
    if (r.error) { errors.push({ where: format, message: `render failed: ${r.error}` }); continue }
    const texts = r.texts ?? []
    if (!texts.length) warnings.push({ where: format, message: 'renderer reported no texts, so nothing could be vetted' })
    for (const { where, text } of texts) {
      for (const f of forbiddenChars(text)) errors.push({ where: `${format}:${where}`, message: `${f.name} in "...${f.context}..."` })
      const bad = untracedNumbers(text, view.allowedNumbers)
      if (bad.length) errors.push({ where: `${format}:${where}`, message: `untraced number(s) ${bad.join(', ')}` })
      const hits = entityHits(text, rules)
      if (hits.length) errors.push({ where: `${format}:${where}`, message: `names ${hits.join(', ')} (external outputs must be genericized)` })
    }
    if (view.marker && !texts.some((t) => t.text.includes(view.marker))) errors.push({ where: format, message: `draft marker "${view.marker}" is missing` })
    if (privacy && view.tier === 'external') {
      for (const file of r.files ?? []) {
        if (!/\.pptx$/i.test(file.path)) continue
        const full = join(manifest.outDir ?? '', file.path)
        if (!existsSync(full)) continue
        const p = summarizePrivacy(privacyLintDeck(full, loaded.spec))
        // Findings only in custom properties or customXml are usually the library's own metadata, added after the
        // scrub when the file synced; they are noted, not warned, when that metadata holds no names or links.
        const meta = p.findings.some((f) => METADATA_LOCATION.test(f.location)) ? libraryMeta(full) : null
        for (const f of p.findings) {
          if (meta?.benign && METADATA_LOCATION.test(f.location)) continue
          warnings.push({ where: `${format}:${file.path}`, message: `privacy-lint ${f.text}${meta && !meta.benign && METADATA_LOCATION.test(f.location) ? ` (${meta.reasons.join('; ')})` : ''}` })
        }
        if (meta?.benign) info.push({ where: `${format}:${file.path}`, message: 'document-library metadata only (SharePoint content type and empty columns, added after the scrub): no names or links' })
        info.push({ where: `${format}:${file.path}`, message: `privacy-lint: ${p.note ?? `${p.findings.length} finding(s)`}` })
      }
    }
    info.push({ where: format, message: `${texts.length} rendered string(s) checked` })
  }
  const extra = unmanaged ? vetUnmanaged(loaded, view, manifest, rules, { errors, warnings, info }, { privacy }) : []
  if (view.tier === 'external' && view.draft) info.push({ where: 'approvals', message: 'external outputs are drafts until the approver signs off (see the sign-off packet)' })
  return { errors, warnings, info, tier: view.tier, unmanaged: extra }
}

export function formatVet(v) {
  const out = [`Gate ${v.tier === 'external' ? 'B+C' : 'B'} (${v.tier}): ${v.errors.length} error(s), ${v.warnings.length} warning(s)`]
  for (const [label, list] of [['ERROR', v.errors], ['WARN', v.warnings], ['NOTE', v.info]]) for (const x of list) out.push(`  ${label.padEnd(5)} ${x.where}: ${x.message}`)
  return out.join('\n')
}

export { dirname }
