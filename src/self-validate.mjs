// End-to-end self-check: build the fictional Contoso story through every format and both tiers, then verify the files
// and the gates. Usage: npm run self-validate [-- --formats deck,email] [--skip-video]
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { args, main as cli } from './cli.mjs'
import { ROOT, WORK } from './lib/paths.mjs'

const a = args(process.argv.slice(2))
const available = ['deck', 'onepager', 'email', 'video'].filter((f) => existsSync(join(ROOT, 'src', f, 'index.mjs')))
let formats = a.formats ? String(a.formats).split(',') : available
if (a['skip-video']) formats = formats.filter((f) => f !== 'video')
const out = join(WORK, 'self-validate')
rmSync(out, { recursive: true, force: true })
const story = join(ROOT, 'fixtures', 'contoso', 'story.yaml')

console.log(`self-validate: ${formats.join(', ')} x internal, external -> ${out}`)
const code = await cli(['build', story, '--formats', formats.join(','), '--tier', 'both', '--out', out, '--version', 'v1'])
const problems = []
if (code !== 0) problems.push(`build exited ${code}`)
for (const tier of ['internal', 'external']) {
  const dir = join(out, tier, 'v1')
  const manifestFile = join(dir, 'manifest.json')
  if (!existsSync(manifestFile)) { problems.push(`${tier}: no manifest`); continue }
  const m = JSON.parse(readFileSync(manifestFile, 'utf8'))
  for (const f of formats) {
    const r = m.formats[f]
    if (!r || r.error) { problems.push(`${tier}/${f}: ${r?.error ?? 'not built'}`); continue }
    for (const file of r.files) {
      const p = join(dir, file.path)
      if (!existsSync(p) || statSync(p).size === 0) problems.push(`${tier}/${f}: missing or empty ${file.path}`)
    }
    if (!r.texts?.length) problems.push(`${tier}/${f}: reported no texts`)
  }
  const report = readFileSync(join(dir, 'vetting-report.txt'), 'utf8')
  if (!/: 0 error\(s\)/.test(report.split('\n')[0])) problems.push(`${tier}: ${report.split('\n')[0]}`)
}
console.log(problems.length ? `\nSELF-VALIDATE FAILED\n  ${problems.join('\n  ')}` : '\nself-validate: all formats built, all gates clean')
process.exit(problems.length ? 1 : 0)
