#!/usr/bin/env node
// Standalone video build.
//   node src/video/cli.mjs <story.yaml> --tier internal|external --out <dir> [--shots-only] [--no-asr]
//   Other flags: --version v1, --work <dir>, --no-clean, --no-captions, --no-shots,
//   --test-clip (QA: synthesizes an interview clip that carries the opening quote and cuts it in).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadStory, viewFor } from '../lib/spec.mjs'
import { deliverableName, workDir as workDirFor } from '../lib/paths.mjs'
import { build } from './index.mjs'
import { makeTestClip, withTestClip } from './testclip.mjs'

const USAGE = 'usage: node src/video/cli.mjs <story.yaml> --tier internal|external --out <dir> [--shots-only] [--no-asr] [--test-clip]'

function parse(argv) {
  const a = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]
    if (!x.startsWith('--')) { a._.push(x); continue }
    const [k, v] = x.slice(2).split('=')
    a[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith('--') && ['tier', 'out', 'work', 'version'].includes(k) ? argv[++i] : true)
  }
  return a
}

export async function main(argv = process.argv.slice(2)) {
  const a = parse(argv)
  const file = a._[0]
  if (!file || !existsSync(resolve(file))) {
    console.error(`${USAGE}\nstory file not found: ${file ?? '(none)'}`)
    return 2
  }
  const tier = a.tier ?? 'internal'
  const version = a.version ?? 'v1'
  const view = viewFor(loadStory(file), tier)
  const work = a.work ? resolve(a.work) : workDirFor(view.slug, `video-${tier}${a['test-clip'] ? '-clip' : ''}`)
  const out = a.out ? resolve(a.out) : join(work, 'out')
  mkdirSync(work, { recursive: true })
  if (a['test-clip']) {
    const q = view.quotes.opening
    if (!q) throw new Error('--test-clip needs an opening quote in this tier')
    withTestClip(view, await makeTestClip(work, q.text))
  }
  const name = deliverableName(view.title, 'Video', tier, version)
  const t0 = performance.now()
  const r = await build({
    view, outDir: out, workDir: work, name,
    options: { render: !a['shots-only'], asr: !a['no-asr'], clean: !a['no-clean'], captions: !a['no-captions'], shots: !a['no-shots'] },
  })
  writeFileSync(join(work, 'texts.json'), JSON.stringify(r.texts, null, 2))
  console.log(`\n${name}: ${((performance.now() - t0) / 1000).toFixed(0)}s`)
  for (const f of r.files) console.log(`  ${f.kind.padEnd(8)} ${f.path}`)
  console.log(`  ${r.texts.length} texts listed in ${join(work, 'texts.json')}; QA report ${join(work, 'qa.json')}`)
  if (r.notes.length) console.log(`NOTES\n${r.notes.map((n) => `  - ${n}`).join('\n')}`)
  return 0
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code ?? 0), (e) => { console.error(e.stack ?? e.message); process.exit(1) })
}
