#!/usr/bin/env node
// CI Story Studio command line. Run `node src/cli.mjs help` for commands.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import YAML from 'yaml'
import { formatLint, lintStory } from './lib/lint.mjs'
import { loadStory, viewFor } from './lib/spec.mjs'
import { tokens } from './lib/brand.mjs'
import { PPT_BUILDER } from './lib/paths.mjs'

const HELP = `CI Story Studio

  node src/cli.mjs lint <story.yaml>                    Gate A checks (schema, sources, numbers, names, voice)
  node src/cli.mjs view <story.yaml> --tier external    Print the resolved view a renderer receives
  node src/cli.mjs build <story.yaml> --formats deck,onepager,email,video --tier internal|external|both [--version v1]
  node src/cli.mjs vet <story.yaml> --tier external [--version v1]   Gate B/C checks on built outputs
  node src/cli.mjs packet <story.yaml> [--version v1]   External sign-off packet (every claim with its source)
  node src/cli.mjs interview <story.yaml>               Interview guide for the gaps Gate A found
  node src/cli.mjs new <slug> [--dir <stories folder>]  Start a story folder from the template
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

const commands = {
  async lint(a) {
    const loaded = loadStory(a._[1])
    const r = lintStory(loaded)
    console.log(formatLint(r, `Gate A: ${loaded.spec.meta?.slug ?? a._[1]}`))
    return r.errors.length ? 1 : 0
  },
  async view(a) {
    const v = viewFor(loadStory(a._[1]), a.tier ?? 'internal')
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
  if (!['help', 'check-brand', 'new'].includes(cmd) && (!a._[1] || !existsSync(resolve(a._[1])))) {
    console.error(`${cmd}: story file not found: ${a._[1] ?? '(none)'}`)
    return 2
  }
  return commands[cmd](a)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code ?? 0), (e) => { console.error(e.stack ?? e.message); process.exit(1) })
}
export { commands, writeFileSync }
