#!/usr/bin/env node
// Standalone one-pager build.
//   node src/onepager/cli.mjs <story.yaml> --tier internal|external|both [--out <dir>] [--work <dir>] [--version v1] [--qa]
// --out defaults to work/<slug>/onepager/out and --work to work/<slug>/onepager (never OneDrive); scratch files (HTML,
// screenshots, measured scene, PowerPoint renders) go to <work>/<tier>. --qa renders the PPTX through PowerPoint,
// writes side-by-side comparisons and checks that PowerPoint wraps every text box like Chrome.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadStory, viewFor } from '../lib/spec.mjs'
import { deliverableName, workDir } from '../lib/paths.mjs'
import { build } from './index.mjs'

function parse(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { out._.push(a); continue }
    const [k, v] = a.slice(2).split('=')
    out[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true)
  }
  return out
}

export async function main(argv = process.argv.slice(2)) {
  const a = parse(argv)
  const file = a._[0]
  const tiers = !a.tier || a.tier === 'both' ? ['internal', 'external'] : [a.tier]
  if (!file || !existsSync(resolve(file)) || !tiers.every((t) => ['internal', 'external'].includes(t))) {
    console.error('usage: node src/onepager/cli.mjs <story.yaml> --tier internal|external|both [--out <dir>] [--work <dir>] [--version v1] [--qa]')
    return 2
  }
  const loaded = loadStory(file)
  for (const tier of tiers) {
    const view = viewFor(loaded, tier)
    const outDir = a.out ? resolve(a.out) : workDir(view.slug, 'onepager', 'out')
    const scratch = a.work ? join(resolve(a.work), tier) : workDir(view.slug, 'onepager', tier)
    const name = deliverableName(view.title, 'One-pager', tier, a.version ?? 'v1')
    const r = await build({ view, outDir, workDir: scratch, name, options: { qa: !!a.qa } })
    if (r.qa) console.log(`  qa (${tier}): ${[...r.qa.slides, ...r.qa.compare].join('\n    ')}`)
  }
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code ?? 0), (e) => { console.error(e.stack ?? e.message); process.exit(1) })
}
