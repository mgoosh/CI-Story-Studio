// Intake: turn source files into plain text the agent can read and cite (work/<slug>/sources/*.txt, never OneDrive).
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

/** WebVTT or SRT captions as "[hh:mm:ss] Speaker: text" lines, merging consecutive cues from the same speaker. */
export function captionsToText(raw) {
  const out = []
  let last = null
  for (const block of raw.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n').filter(Boolean)
    const ti = lines.findIndex((l) => /-->/.test(l))
    if (ti < 0) continue
    const start = lines[ti].split('-->')[0].trim().replace(/[.,]\d+$/, '')
    let text = lines.slice(ti + 1).join(' ').replace(/<\/?[^>]+>/g, '').trim()
    const voice = lines.slice(ti + 1).join(' ').match(/<v ([^>]+)>/)
    const speaker = voice ? voice[1].trim() : (text.match(/^([A-Z][\w .'-]{1,40}):\s/) ?? [])[1] ?? null
    if (speaker && text.startsWith(`${speaker}:`)) text = text.slice(speaker.length + 1).trim()
    if (last && last.speaker === speaker) last.text += ` ${text}`
    else { last = { start, speaker, text }; out.push(last) }
  }
  return out.map((c) => `[${c.start}] ${c.speaker ? `${c.speaker}: ` : ''}${c.text}`).join('\n')
}

/**
 * Extract every file (or every file in a folder) into outDir. Office files go through python-pptx/python-docx, and
 * through Office COM when they are MIP-encrypted. Returns [{ file, out, status }].
 */
export function extractSources(inputs, outDir, log = console.log) {
  mkdirSync(outDir, { recursive: true })
  const files = inputs.flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).map((f) => join(p, f)) : [p])).filter((f) => statSync(f).isFile())
  const results = []
  const office = files.filter((f) => /\.(pptx|docx)$/i.test(f))
  if (office.length) {
    const r = spawnSync('python', [join(HERE, 'extract_office.py'), outDir, ...office], { encoding: 'utf8', maxBuffer: 1 << 26 })
    for (const line of r.stdout.split(/\r?\n/).filter(Boolean)) { try { results.push(JSON.parse(line)) } catch { /* not a status line */ } }
    const encrypted = results.filter((x) => x.status === 'encrypted').map((x) => x.file)
    if (encrypted.length) {
      log(`intake: ${encrypted.length} encrypted file(s), reading through Office`)
      const c = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, 'extract-office.ps1'), '-Files', ...encrypted, '-OutDir', outDir], { encoding: 'utf8', maxBuffer: 1 << 26 })
      for (const f of encrypted) {
        const out = join(outDir, `${basename(f, extname(f))}.txt`)
        const hit = results.find((x) => x.file === f)
        hit.status = existsSync(out) ? 'ok (via Office)' : `error: ${c.stderr.slice(-300)}`
        hit.out = existsSync(out) ? out : null
      }
    }
  }
  for (const f of files.filter((x) => !/\.(pptx|docx)$/i.test(x))) {
    const ext = extname(f).toLowerCase()
    const out = join(outDir, `${basename(f, ext)}.txt`)
    if (ext === '.vtt' || ext === '.srt') {
      writeFileSync(out, `# Source: ${f}\n${captionsToText(readFileSync(f, 'utf8'))}\n`)
      results.push({ file: f, out, status: 'ok' })
    } else if (['.txt', '.md'].includes(ext)) {
      copyFileSync(f, out)
      results.push({ file: f, out, status: 'ok' })
    } else {
      results.push({ file: f, out: null, status: `skipped (${ext || 'no extension'}: use Work IQ or open it and export text)` })
    }
  }
  return results
}
