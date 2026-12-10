#!/usr/bin/env node
// CI Story Studio command line. Run `node src/cli.mjs help` for commands.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import YAML from 'yaml'
import { blockingErrors, formatLint, lintStory } from './lib/lint.mjs'
import { formatInputs, loadStory, TIERS, viewFor } from './lib/spec.mjs'
import { activeTheme, applyTheme, tokens } from './lib/brand.mjs'
import { deliverableName, PPT_BUILDER, ROOT, STORIES, storyDirOf, workDir } from './lib/paths.mjs'
import { formatVet, vetBuild } from './vetting/vet.mjs'

const HELP = `CI Story Studio

  node src/cli.mjs new <slug> [--engagement "<name>"] [--dir <stories folder>] [--force]
                                                        Start a story folder from the template (default: the OneDrive library).
                                                        Refuses when a story for the same engagement exists (tell it again with a variant)
  node src/cli.mjs extract <files or folders> --slug <slug>   Source files to text in work/<slug>/sources (encrypted files via Office)
  node src/cli.mjs lint <story.yaml>                    Gate A checks (schema, sources, numbers, names, voice, owner approval, results held)
  node src/cli.mjs baseline <story.yaml> [--no-pdf]     Gate A packet for the engagement owner: every fact the formats use (approvals/)
  node src/cli.mjs approve-baseline <story.yaml> --by "<engagement owner>" [--on YYYY-MM-DD] [--note "..."]
                                                        Record the engagement owner's approval; locks the facts (a change needs a new approval)
  node src/cli.mjs interview <story.yaml>               15-minute interview guide for the gaps Gate A found
  node src/cli.mjs camera-script <story.yaml> [--out <file.md>]   60-90 second presenter script for a human-led video (interview/camera-script.md)
  node src/cli.mjs view <story.yaml> --tier external [--variant <name>]   Print the resolved view a renderer receives
  node src/cli.mjs storyboard <story.yaml> [--tier internal|external|both] [--variant <name>] [--out <dir>]
                                                        The video as text in seconds (no render): narration, screens, length, quote
                                                        decision and editorial flags (work/<slug>/storyboard-<tier>.md). Run before a video build
  node src/cli.mjs build <story.yaml> [--formats onepager,slide,video | all | deck,email] [--tier internal|external|both] [--version v2] [--variant <name>] [--audience ebc|frontier|cvp] [--theme sunset|dark] [--changed] [--force] [--out <dir>]
                                                        Build deliverables (versioned, never overwritten) and run Gate B/C.
                                                        Without --formats: the standard package (one-pager, case slide and video); email and story deck on demand
                                                        --variant builds an audience variant of the approved story (story.yaml variants)
                                                        --theme builds with another brand theme (brand/tokens.json themes; default: tokens.theme)
                                                        --changed rebuilds only formats whose story.yaml inputs changed since their last build
  node src/cli.mjs vet <story.yaml> [--version v1] [--tier both]   Re-run Gate B/C on a delivered version against the current story.yaml
  node src/cli.mjs packet <story.yaml> [--version v1]   External sign-off packet (HTML + PDF) in <story>/approvals
  node src/cli.mjs catalog [--no-candidates]            Story catalog (system of record) plus candidates from the CI Event Repository
  node src/cli.mjs check-brand                          Compare brand tokens with PPTX Builder's design.ts
`

export function args(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=')
      out[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true)
    } else out._.push(a)
  }
  return out
}

const FORMATS = {
  slide: { module: './deck/slide.mjs', kind: 'Case slide', pptxBuilder: true },
  deck: { module: './deck/index.mjs', kind: 'Deck', pptxBuilder: true },
  onepager: { module: './onepager/index.mjs', kind: 'One-pager' },
  email: { module: './email/index.mjs', kind: 'Email' },
  video: { module: './video/index.mjs', kind: 'Video' },
}
// The standard package (sprint review, December 2026): the two-page one-pager, the one-slide case study (asked for
// often, for EBC and Frontier Co. decks) and the short video. The email and the story deck are built on demand with
// --formats; "all" builds every format (one-pager before email, which attaches it).
const STANDARD = ['onepager', 'slide', 'video']
export const ALL = ['onepager', 'slide', 'deck', 'email', 'video']

/** Output root for a tier: the story library, or --out when given. */
const tierBase = (a, storyFile, tier) => (a.out ? resolve(a.out, tier) : join(storyDirOf(storyFile), 'outputs', tier))
const versionsIn = (dir) => (existsSync(dir) ? readdirSync(dir).map((d) => d.match(/^v(\d+)$/)).filter(Boolean).map((m) => Number(m[1])) : [])

/** Next free version folder (v1, v2, ...) across both tiers, so internal and external builds of one run share a version. */
function nextVersion(a, storyFile) {
  return `v${Math.max(0, ...TIERS.flatMap((t) => versionsIn(tierBase(a, storyFile, t)))) + 1}`
}

/** Newest earlier build of a format in a tier (of the same variant, or the base story), as { version, inputs }, or null. */
function lastBuilt(a, storyFile, tier, format) {
  const base = tierBase(a, storyFile, tier)
  for (const n of versionsIn(base).sort((x, y) => y - x)) {
    const file = join(base, `v${n}`, 'manifest.json')
    const manifest = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
    if ((manifest?.variant ?? null) !== (a.variant ?? null)) continue
    const entry = manifest?.formats?.[format]
    if (entry && !entry.error && !entry.skipped) return { version: `v${n}`, inputs: entry.inputs ?? null }
  }
  return null
}

/** --changed: per tier, the requested formats whose spec inputs differ from their newest earlier build. */
function changedFormats(a, loaded, tiers, formats) {
  const plan = {}
  for (const tier of tiers) {
    const stale = formats.filter((f) => {
      const prev = lastBuilt(a, loaded.file, tier, f)
      const why = !prev ? 'not built yet' : !prev.inputs ? `${prev.version} has no input fingerprint` : prev.inputs !== formatInputs(loaded.spec, f, tier, a.variant ?? null) ? `story.yaml changed since ${prev.version}` : null
      console.log(`[${tier}] ${f}: ${why ? `rebuild (${why})` : `unchanged, current build is ${prev.version}`}`)
      return Boolean(why)
    })
    if (stale.includes('onepager') && formats.includes('email') && !stale.includes('email')) {
      stale.push('email')
      console.log(`[${tier}] email: rebuild (attaches the new one-pager)`)
    }
    plan[tier] = formats.filter((f) => stale.includes(f))
  }
  return plan
}

const commands = {
  // The narrated cut as text (seconds, no render): what each scene says and shows, its length, the quote decision and
  // editorial flags. Run it and fix story.yaml before rendering a video.
  async storyboard(a) {
    const loaded = loadStory(a._[1])
    const variant = a.variant ? String(a.variant) : null
    const tiers = a.tier === 'both' ? TIERS : [a.tier ?? 'internal']
    const { storyboard } = await import('./video/storyboard.mjs')
    for (const tier of tiers) {
      const view = viewFor(loaded, tier, { variant })
      const sb = storyboard(view, { specQuotes: loaded.spec.quotes ?? [] })
      const name = `storyboard-${tier}${variant ? `-${variant}` : ''}.md`
      const file = a.out ? join(resolve(a.out), name) : join(workDir(view.slug), name)
      mkdirSync(resolve(file, '..'), { recursive: true })
      writeFileSync(file, sb.markdown)
      const m = Math.round(sb.seconds)
      console.log(`[${tier}] storyboard: about ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}, ${sb.words} words: ${file}`)
      for (const f of sb.flags) console.log(`  FLAG  ${f}`)
      if (!sb.flags.length) console.log('  no editorial flags')
    }
    return 0
  },
  async build(a) {
    const loaded = loadStory(a._[1])
    const gate = lintStory(loaded)
    console.log(formatLint(gate, `Gate A: ${loaded.spec.meta.slug}`))
    const tiers = a.tier === 'both' || !a.tier ? TIERS : [a.tier]
    if (gate.errors.some((e) => !e.tier)) { console.error('Gate A failed: fix story.yaml before building.'); return 1 }
    // A tier with Gate A errors of its own (an external story that leads with a result that has not held) is skipped.
    const buildTiers = tiers.filter((t) => !blockingErrors(gate, t).length)
    for (const t of tiers.filter((x) => !buildTiers.includes(x))) console.error(`[${t}] skipped: Gate A errors for the ${t} tier (see above)`)
    if (!buildTiers.length) return 1
    const variant = a.variant ? String(a.variant) : null
    if (variant && !loaded.spec.variants?.[variant]) { console.error(`unknown variant '${variant}' (story variants: ${Object.keys(loaded.spec.variants ?? {}).join(', ') || 'none'})`); return 2 }
    // A brand theme for this build (brand/tokens.json themes); the default theme otherwise.
    if (a.theme) { try { console.log(`brand theme: ${applyTheme(String(a.theme))}`) } catch (e) { console.error(e.message); return 2 } }
    const views = variant ? Object.fromEntries(buildTiers.map((t) => [t, viewFor(loaded, t, { variant })])) : gate.views
    const audience = a.audience ?? views[buildTiers[0]].audience ?? undefined
    const formats = a.formats === 'all' ? ALL : a.formats ? String(a.formats).split(',').map((s) => s.trim()).filter(Boolean) : STANDARD
    for (const f of formats) if (!FORMATS[f]) { console.error(`unknown format '${f}' (use ${Object.keys(FORMATS).join(', ')})`); return 2 }
    const version = a.version ?? nextVersion(a, loaded.file)
    const plan = a.changed ? changedFormats(a, loaded, buildTiers, formats) : Object.fromEntries(buildTiers.map((t) => [t, formats]))
    if (buildTiers.every((t) => !plan[t].length)) { console.log('Nothing changed since the last build: no rebuild needed.'); return 0 }
    let failed = tiers.length - buildTiers.length
    for (const tier of buildTiers) {
      const tierFormats = plan[tier]
      if (!tierFormats.length) continue
      const view = views[tier]
      const outDir = resolve(tierBase(a, loaded.file, tier), version)
      mkdirSync(outDir, { recursive: true })
      const manifestFile = join(outDir, 'manifest.json')
      const previous = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : null
      if (previous && (previous.variant ?? null) !== variant) { console.error(`${outDir} holds the ${previous.variant ? `${previous.variant} variant` : 'base story'}; build ${variant ? `the ${variant} variant` : 'the base story'} into its own version (omit --version)`); return 1 }
      const clash = previous ? tierFormats.filter((f) => previous.formats?.[f] && !previous.formats[f].skipped) : []
      if (clash.length && !a.force) { console.error(`${outDir} already has ${clash.join(', ')}; pass --version vN for a new version or --force to rebuild`); return 1 }
      // Formats can be added to a version one at a time (the video takes longest); the manifest keeps them all.
      const manifest = { story: loaded.file, slug: view.slug, tier, version, variant, theme: activeTheme(), builtAt: new Date().toISOString(), marker: view.marker, baseline: view.baseline, outDir, formats: { ...(previous?.formats ?? {}) } }
      for (const f of tierFormats) {
        // The case slide and story deck are drawn by PPTX Builder; without it they are skipped, and the rest builds.
        if (FORMATS[f].pptxBuilder && !existsSync(join(PPT_BUILDER, 'src', 'cli.ts'))) {
          const why = `PPTX Builder is not installed at ${PPT_BUILDER}, so the ${FORMATS[f].kind.toLowerCase()} was not built (ask the CI Story Studio maintainer for it, or install PPTX Builder)`
          manifest.formats[f] = { skipped: why }
          console.log(`\n[${tier}] ${f}: skipped. ${why}`)
          continue
        }
        const mod = await import(FORMATS[f].module)
        const name = deliverableName(view.title, FORMATS[f].kind, tier, version, variant)
        const wd = workDir(view.slug, tier, f)
        console.log(`\n[${tier}] ${f}: ${name}`)
        try {
          const r = await mod.build({ view, outDir, workDir: wd, name, options: { version, audience } })
          if (tier === 'external') {
            for (const file of r.files.filter((x) => /\.pptx$/i.test(x.path))) {
              const s = spawnSync('python', [join(ROOT, 'src', 'vetting', 'scrub_pptx.py'), file.path, '--title', view.title], { encoding: 'utf8' })
              if (s.status !== 0) throw new Error(`metadata scrub failed for ${file.path}: ${s.stderr}`)
              r.notes = [...(r.notes ?? []), `${basename(file.path)}: ${s.stdout.trim()} (re-apply a sensitivity label after delivery)`]
            }
          }
          manifest.formats[f] = { files: r.files.map((x) => ({ ...x, path: basename(x.path) })), notes: r.notes, texts: r.texts, inputs: formatInputs(loaded.spec, f, tier, variant) }
          for (const file of r.files) console.log(`  ${file.label}: ${file.path}`)
          for (const n of r.notes ?? []) console.log(`  note: ${n}`)
        } catch (e) {
          failed++
          manifest.formats[f] = { error: e.message }
          console.error(`  FAILED: ${e.stack ?? e.message}`)
        }
      }
      writeFileSync(manifestFile, JSON.stringify(manifest, null, 2))
      const vet = vetBuild(loaded, view, manifest)
      writeFileSync(join(outDir, 'vetting-report.txt'), formatVet(vet))
      console.log(`\n${formatVet(vet)}`)
      if (vet.errors.length) failed++
    }
    return failed ? 1 : 0
  },
  async vet(a) {
    const loaded = loadStory(a._[1])
    const gate = lintStory(loaded)
    const tiers = a.tier === 'both' || !a.tier ? TIERS : [a.tier]
    const latest = Math.max(0, ...tiers.flatMap((t) => versionsIn(tierBase(a, loaded.file, t))))
    const version = a.version ?? (latest ? `v${latest}` : null)
    if (!version) { console.error('no build to vet yet'); return 1 }
    let failed = 0
    for (const tier of tiers) {
      const outDir = resolve(tierBase(a, loaded.file, tier), version)
      const manifestFile = join(outDir, 'manifest.json')
      if (!existsSync(manifestFile)) { console.log(`[${tier}] no build in ${version}`); continue }
      const manifest = { ...JSON.parse(readFileSync(manifestFile, 'utf8')), outDir }
      const view = manifest.variant ? viewFor(loaded, tier, { variant: manifest.variant }) : gate.views[tier]
      const vet = vetBuild(loaded, view, manifest)
      writeFileSync(join(outDir, 'vetting-report.txt'), formatVet(vet))
      console.log(`\n${formatVet(vet)}`)
      if (vet.errors.length) failed++
    }
    return failed ? 1 : 0
  },
  async lint(a) {
    const loaded = loadStory(a._[1])
    const r = lintStory(loaded)
    console.log(formatLint(r, `Gate A: ${loaded.spec.meta?.slug ?? a._[1]}`))
    return r.errors.length ? 1 : 0
  },
  async extract(a) {
    const { extractSources } = await import('./intake/extract.mjs')
    const files = a._.slice(1)
    if (!files.length || !a.slug) { console.error('usage: extract <file or folder> [...] --slug <story-slug>'); return 2 }
    const out = workDir(a.slug, 'sources')
    const results = extractSources(files.map((f) => resolve(f)), out)
    for (const r of results) console.log(`${r.status.padEnd(16)} ${r.file}${r.out ? `\n                 -> ${r.out}` : ''}`)
    return results.some((r) => /^error/.test(r.status)) ? 1 : 0
  },
  async interview(a) {
    const { interviewGuide } = await import('./intake/interview.mjs')
    console.log(`interview guide: ${interviewGuide(loadStory(a._[1]))}`)
    return 0
  },
  async 'camera-script'(a) {
    const loaded = loadStory(a._[1])
    const gate = lintStory(loaded)
    if (gate.errors.length) { console.log(formatLint(gate, `Gate A: ${loaded.spec.meta.slug}`)); console.error('Gate A failed: fix story.yaml first.'); return 1 }
    const { writeCameraScript } = await import('./video/camera-script.mjs')
    const outFile = a.out ? resolve(a.out) : join(storyDirOf(loaded.file), 'interview', 'camera-script.md')
    console.log(`camera script: ${await writeCameraScript({ loaded, views: gate.views, outFile })}`)
    return 0
  },
  async packet(a) {
    const { writePacket } = await import('./vetting/packet.mjs')
    const files = await writePacket(loadStory(a._[1]), { version: a.version, pdf: !a['no-pdf'] })
    for (const f of files) console.log(`sign-off packet: ${f}`)
    return 0
  },
  async baseline(a) {
    const loaded = loadStory(a._[1])
    const gate = lintStory(loaded)
    const blocking = gate.errors.filter((e) => !e.tier && e.path !== 'approvals.baseline')
    if (blocking.length) { console.log(formatLint(gate, `Gate A: ${loaded.spec.meta.slug}`)); console.error('Fix the Gate A errors first: the owner approves a story that passes its checks.'); return 1 }
    const { writeBaselinePacket } = await import('./vetting/baseline.mjs')
    const files = await writeBaselinePacket(loaded, { pdf: !a['no-pdf'] })
    const owner = loaded.spec.meta.engagement_owner?.name ?? 'the engagement owner'
    for (const f of files) console.log(`Gate A packet: ${f}`)
    console.log(`Send it to ${owner}. When they approve, record it: node src/cli.mjs approve-baseline "${loaded.file}" --by "${owner}"`)
    return 0
  },
  async 'approve-baseline'(a) {
    const loaded = loadStory(a._[1])
    const gate = lintStory(loaded)
    const blocking = gate.errors.filter((e) => !e.tier && e.path !== 'approvals.baseline')
    if (blocking.length) { console.log(formatLint(gate, `Gate A: ${loaded.spec.meta.slug}`)); console.error('Fix the Gate A errors first: an approval records a story that passes its checks.'); return 1 }
    const { recordBaseline } = await import('./vetting/baseline.mjs')
    const r = recordBaseline(loaded, { by: a.by === true ? null : a.by, on: a.on, note: a.note === true ? null : a.note })
    console.log(`Gate A recorded: ${loaded.spec.meta.engagement_owner.name} approved the facts (fingerprint ${r.fingerprint}).\nApproved facts: ${r.snapFile}\nInternal builds no longer carry the owner draft marker; changing a fact needs a new approval.`)
    return 0
  },
  async catalog(a) {
    const { writeCatalog } = await import('./catalog.mjs')
    const r = writeCatalog({ withCandidates: !a['no-candidates'] })
    console.log(`catalog: ${r.file}\n${r.stories.length} stor${r.stories.length === 1 ? 'y' : 'ies'}; ${r.candidates.length} candidate initiative(s)`)
    for (const s of r.stories) console.log(`  ${s.slug.padEnd(28)} ${String(s.status).padEnd(16)} internal ${s.builds.internal?.version ?? '-'}  external ${s.builds.external?.version ?? '-'}  approval ${s.approval}`)
    for (const c of r.candidates.slice(0, 10)) console.log(`  candidate: ${c.area} / ${c.initiative} (${c.reports} report-out file(s), latest ${c.latest})${c.story ? ' [story exists]' : ''}`)
    return 0
  },
  async new(a) {
    const slug = a._[1]
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug ?? '')) { console.error('usage: new <slug> (lowercase words joined by hyphens)'); return 2 }
    const root = a.dir ? resolve(a.dir) : STORIES
    const dir = join(root, slug)
    if (existsSync(join(dir, 'story.yaml'))) { console.error(`${dir} already has a story.yaml`); return 1 }
    // One story per engagement (sprint review, December 2026): a new audience gets a variant of the approved story.
    const { similarStories } = await import('./catalog.mjs')
    const same = similarStories(root, { slug, engagement: a.engagement === true ? null : a.engagement })
    if (same.length && !a.force) {
      for (const s of same) console.error(`A story for this engagement may already exist: ${s.slug} "${s.title}" (engagement owner ${s.engagementOwner ?? 'not named'}, ${s.status})`)
      console.error('Tell it to another audience with a variant in its story.yaml (variants:, then build --variant <name>), or pass --force to start a separate story.')
      return 1
    }
    for (const d of ['', 'sources', 'interview', 'approvals', 'media', 'outputs']) mkdirSync(join(dir, d), { recursive: true })
    let text = readFileSync(join(ROOT, 'templates', 'story.template.yaml'), 'utf8').replace('slug: SLUG', `slug: ${slug}`)
    if (a.engagement && a.engagement !== true) text = text.replace(/engagement: "TODO[^"\n]*"/, `engagement: ${JSON.stringify(String(a.engagement))}`)
    writeFileSync(join(dir, 'story.yaml'), text)
    console.log(`new story: ${join(dir, 'story.yaml')}\nfill the TODOs, then: node src/cli.mjs lint "${join(dir, 'story.yaml')}"`)
    return 0
  },
  async view(a) {
    const v = viewFor(loadStory(a._[1]), a.tier ?? 'internal', { variant: a.variant ?? null })
    const printable = { ...v, allowedNumbers: [...v.allowedNumbers].sort((x, y) => x - y), media: v.media.list }
    console.log(YAML.stringify(printable, { lineWidth: 140 }))
    return 0
  },
  async 'check-brand'() {
    const design = readFileSync(join(PPT_BUILDER, 'src', 'design.ts'), 'utf8')
    const read = (key) => (design.match(new RegExp(`\\b${key}:\\s*"([0-9A-Fa-f]{6})"`)) ?? [])[1]?.toUpperCase()
    const pairs = [['accent', 'burgundy'], ['accent2', 'magenta'], ['accent3', 'coral'], ['surface', 'surface'], ['muted', 'muted']]
    let bad = 0
    for (const [ppt, ours] of pairs) {
      const a = read(ppt), b = tokens.colors[ours].replace('#', '').toUpperCase()
      const ok = a === b
      if (!ok) bad++
      console.log(`${ok ? 'ok  ' : 'DIFF'} ${ours.padEnd(9)} tokens #${b}  PPTX Builder ${ppt} ${a ? '#' + a : '(not found)'}`)
    }
    return bad ? 1 : 0
  },
  help() { console.log(HELP); return 0 },
}

export async function main(argv = process.argv.slice(2)) {
  const a = args(argv)
  const cmd = a._[0] ?? 'help'
  if (!commands[cmd]) {
    console.error(`unknown command '${cmd}'\n${HELP}`)
    return 2
  }
  if (!['help', 'check-brand', 'new', 'extract', 'catalog'].includes(cmd) && (!a._[1] || !existsSync(resolve(a._[1])))) {
    console.error(`${cmd}: story file not found: ${a._[1] ?? '(none)'}`)
    return 2
  }
  return commands[cmd](a)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code ?? 0), (e) => { console.error(e.stack ?? e.message); process.exit(1) })
}
export { commands, writeFileSync }
