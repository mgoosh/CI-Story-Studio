// VIDEO format: a branded executive cut of about two minutes, generated from the tier view.
// Pipeline: script (CI-format scenes, word and time budget) > narration (Kokoro, pause-snapped captions, per-line
// Whisper check) > stage render (pure frame(t), captioned and clean in one pass, real clips composited) > assembly
// (clip audio mix, -16 LUFS, mux, SRT/VTT) > QA (Whisper on the final mix, loudness, stills and contact sheets).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ff } from './audio.mjs'
import { mixAudio, mux, writeCaptions } from './assemble.mjs'
import { checkLines, describe, narrate } from './narrate.mjs'
import { qaFinal } from './qa.mjs'
import { inspectStage, renderShots, renderVideo, startStage } from './render.mjs'
import { BUDGET, buildScript, screenTexts } from './script.mjs'
import { contactSheets } from './sheet.mjs'

export { buildScript } from './script.mjs'

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

/**
 * Fit the script to the running-time window: narrate, measure, and adjust the time budget (the TTS cache makes
 * retries cheap). Keeps the longest cut that stays within BUDGET.maxSeconds.
 */
async function fittedNarration(view, workDir, log) {
  let target = BUDGET.targetSeconds
  const tries = []
  for (let k = 0; k < 4; k++) {
    const script = buildScript(view, { targetSeconds: target })
    const nar = await narrate(script, { workDir, log: () => {} })
    const d = nar.timeline.duration
    tries.push({ script, nar, d, target })
    log(`  try ${k + 1}: ${script.words} words, ${d.toFixed(1)}s (budget ${target.toFixed(0)}s estimated)`)
    if (d > BUDGET.maxSeconds - 1) target -= d - (BUDGET.maxSeconds - 5)
    else if (d < 118 && script.dropped.length) target += Math.min(10, 124 - d)
    else break
    if (tries.some((x) => Math.abs(x.target - target) < 0.5)) break
  }
  const fits = tries.filter((x) => x.d <= BUDGET.maxSeconds)
  const best = fits.length ? fits.reduce((a, b) => (b.d > a.d ? b : a)) : tries.reduce((a, b) => (b.d < a.d ? b : a))
  if (best !== tries.at(-1)) best.nar = await narrate(best.script, { workDir, log: () => {} })
  return best
}

/**
 * Build the video deliverables.
 * options: { captions: true, clean: true, asr: true, shots: true, render: true (false: script, narration and QA stills only) }
 * Returns { files: [{ path, kind, label }], texts: [{ where, text }], notes: [string] }.
 */
export async function build({ view, outDir, workDir, name, log = console.log, options = {} }) {
  const opt = { captions: true, clean: true, asr: true, shots: true, render: true, ...options }
  mkdirSync(outDir, { recursive: true })
  mkdirSync(workDir, { recursive: true })
  const files = []
  const notes = []
  const report = { name, tier: view.tier }

  log(`video: script and narration (${view.tier})`)
  const { script, nar } = await fittedNarration(view, workDir, log)
  const tl = nar.timeline
  log(describe(tl, nar.stats))
  notes.push(...script.notes)
  if (script.dropped.length) notes.push(`budget: dropped ${script.dropped.length} optional narration line(s) (${script.dropped.map((d) => d.id).join(', ')}); they stay on screen where their scene shows them`)
  if (tl.duration < BUDGET.minSeconds || tl.duration > BUDGET.maxSeconds) notes.push(`running time ${mmss(tl.duration)} is outside the 1:45 to 2:15 window`)
  Object.assign(report, { duration: tl.duration, words: script.words, wpm: nar.stats.wpm, dropped: script.dropped, scenes: tl.scenes.map((s) => ({ id: s.id, start: s.start, end: s.end })) })

  if (opt.asr) {
    const lc = await checkLines(tl, nar.audio, nar.clips, { workDir, log })
    report.lineCheck = { worst: lc.worst, flagged: lc.flagged }
    for (const f of lc.flagged) notes.push(`narration ${f.id}: Whisper heard "${f.heard}" for "${f.said}" (WER ${f.wer.toFixed(2)}); add a pronunciation if a word is wrong`)
  }

  const texts = [
    ...tl.lines.flatMap((l) => [{ where: `narration.${l.id}`, text: l.text }, ...(l.say !== l.text ? [{ where: `narration.${l.id}.spoken`, text: l.say }] : [])]),
    ...tl.captions.map((c, i) => ({ where: `caption.${i + 1}`, text: c.text })),
  ]

  const stage = await startStage(tl, workDir)
  try {
    if (stage.fonts.source !== 'brand.mjs') notes.push(stage.fonts.source === 'fallback' ? 'Segoe Sans brand fonts not found in the Office cloud-font cache: rendered with Segoe UI' : 'brand.mjs reported an incomplete Segoe Sans set: fonts were loaded by scanning the cloud-font cache')
    const info = await inspectStage(stage.base)
    texts.push(...info.texts)
    const listed = new Set(info.texts.map((x) => x.text))
    for (const x of screenTexts(script)) if (!listed.has(x.text)) texts.push(x)
    notes.push(...info.warnings.map((w) => `layout: ${w}`), ...info.errors.map((e) => `stage error: ${e}`), ...info.problems.map((p) => `stage: ${p}`))
    report.fonts = info.fonts

    const finals = []
    if (opt.render && (opt.captions || opt.clean)) {
      log('video: rendering')
      const outputs = []
      if (opt.captions) outputs.push({ path: join(workDir, 'video-captions.mp4'), captions: true, out: join(outDir, `${name}.mp4`), label: 'Video with burned-in captions' })
      if (opt.clean) outputs.push({ path: join(workDir, 'video-clean.mp4'), captions: false, out: join(outDir, `${name} (no captions).mp4`), label: 'Video without captions' })
      const overlays = tl.scenes.filter((s) => s.clip).map((s) => ({ path: s.data.path, in: s.clip.in, dur: s.clip.dur, start: s.clip.start, show: s.clip.show, hide: s.clip.hide, rect: s.clip.rect }))
      const r = await renderVideo({ base: stage.base, timeline: tl, outputs, overlays, workDir, log })
      report.render = { seconds: r.seconds, restarts: r.restarts }
      if (r.errors.length) notes.push(...r.errors.map((e) => `stage error: ${e}`))
      log('video: assembling')
      const audio = mixAudio(tl, workDir, log)
      for (const o of outputs) {
        mux(o.path, audio.file, o.out, view.title)
        files.push({ path: o.out, kind: 'video', label: o.label })
        finals.push(o.out)
      }
    }
    for (const [i, p] of writeCaptions(tl, outDir, name).entries()) files.push({ path: p, kind: 'captions', label: i ? 'WebVTT captions' : 'SRT captions' })

    if (opt.asr && finals.length) {
      log('video: QA on the final mix')
      report.final = await qaFinal(finals[0], tl, { log })
      const f = report.final
      if (Math.abs(f.lufs - -16) > 1) notes.push(`loudness ${f.lufs.toFixed(1)} LUFS (target -16)`)
      if (f.cwer > 0.08) notes.push(`final-mix ASR content-word error rate ${(f.cwer * 100).toFixed(1)}%: listen for mispronounced words`)
    }

    if (opt.shots) {
      log('video: QA stills and contact sheets')
      const want = info.shots
      let shots
      if (finals.length) {
        const dir = join(workDir, 'shots')
        mkdirSync(dir, { recursive: true })
        shots = want.map((s) => {
          const file = join(dir, `shot-${s.t.toFixed(2).padStart(7, '0')}.png`)
          ff(['-y', '-loglevel', 'error', '-ss', s.t.toFixed(3), '-i', finals[0], '-frames:v', '1', file])
          return { ...s, file }
        })
      } else shots = await renderShots(stage.base, want, join(workDir, 'shots'))
      report.sheets = await contactSheets(shots, join(workDir, 'sheets'), { title: `${name}` })
      log(`  ${shots.length} stills, ${report.sheets.length} contact sheet(s) in ${join(workDir, 'sheets')}`)
    }
  } finally {
    await stage.close()
  }

  const f = report.final
  notes.push(`QA: ${mmss(tl.duration)} (${tl.duration.toFixed(1)}s), ${script.words} words${f ? `, final-mix ASR content-word error ${(f.cwer * 100).toFixed(1)}%, ${f.lufs.toFixed(1)} LUFS` : ''}${report.sheets?.length ? `; contact sheets: ${report.sheets.join(', ')}` : ''}`)
  report.notes = notes
  writeFileSync(join(workDir, 'qa.json'), JSON.stringify(report, null, 2))
  return { files, texts, notes }
}
