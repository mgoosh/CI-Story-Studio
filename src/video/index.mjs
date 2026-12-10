// VIDEO format: a branded executive cut of up to two minutes, as long as the story needs, generated from the tier
// view. It opens on a hook, tells the story once (challenge, what the team did, what changed, results, an impact quote,
// the CI lesson), plays each scene as screens keyed to the narration, shows real artifacts from the work, and closes on
// the CI lesson. Pipeline: script (storyline, 2:00 cap, beats) > narration (Kokoro, pause-snapped
// captions, per-line Whisper check) > stage render (pure frame(t), captioned and clean in one pass, real clips
// composited) > assembly (clip audio mix, -16 LUFS, mux, SRT/VTT) > QA (Whisper on the final mix, loudness, pace,
// stills and contact sheets).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mediaImage } from '../lib/media.mjs'
import { loadStory, viewFor } from '../lib/spec.mjs'
import { ff } from './audio.mjs'
import { mixAudio, mux, writeCaptions } from './assemble.mjs'
import { cameraBeats, cameraLength } from './camera-script.mjs'
import { checkLines, describe, narrate } from './narrate.mjs'
import { presenterPlan, presenterTexts } from './presenter.mjs'
import { PACE_QA, measurePace, paceFromStills, qaFinal } from './qa.mjs'
import { inspectStage, renderShots, renderVideo, startStage } from './render.mjs'
import { BUDGET, buildScript, screenTexts } from './script.mjs'
import { contactSheets } from './sheet.mjs'

export { buildScript } from './script.mjs'

const mmss = (s) => {
  const r = Math.round(s)
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`
}

/**
 * Narrate the script and keep it within BUDGET.maxSeconds: when the measured cut runs over, tighten the time budget and
 * try again (the TTS cache makes retries cheap). A cut is never grown to fill time; it runs as long as the story needs.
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
    if (d <= BUDGET.maxSeconds) break
    target -= d - (BUDGET.maxSeconds - 5)
    if (tries.some((x) => Math.abs(x.target - target) < 0.5)) break
  }
  const fits = tries.filter((x) => x.d <= BUDGET.maxSeconds)
  const best = fits.length ? fits[0] : tries.reduce((a, b) => (b.d < a.d ? b : a))
  if (best !== tries.at(-1)) best.nar = await narrate(best.script, { workDir, log: () => {} })
  return best
}

/** Artifact beats show a picture of the work: slides are exported through PowerPoint (cached), images used as they are. */
export function resolveArtifacts(timeline, notes, log = console.log) {
  for (const s of timeline.scenes) {
    s.beats = (s.beats ?? []).filter((b) => {
      if (b.type !== 'artifact') return true
      try {
        const png = mediaImage(b.media)
        if (!png || !existsSync(png)) throw new Error('no picture to show')
        b.media = { ...b.media, path: png }
        log(`  artifact ${b.media.mediaId}: ${png}`)
        return true
      } catch (e) {
        notes.push(`artifact '${b.media.mediaId}': ${String(e.message).split('\n')[0]}; not shown`)
        return false
      }
    })
  }
}

/** Notes for a pace measurement: picture changes a minute and the longest hold, against the pace profile's targets. */
export function paceNotes(p, { estimate = false, targets = null } = {}) {
  const Q = { ...PACE_QA, ...(targets ?? {}) }
  const what = estimate ? 'pace (estimate from stage stills)' : 'pace'
  const out = [`${what}: ${p.perMinute.toFixed(1)} picture changes a minute, longest hold ${p.longestHold.toFixed(0)}s at ${mmss(p.longestHoldAt)}`]
  if (p.perMinute < Q.minPerMinute) out.push(`${what} is below ${Q.minPerMinute} picture changes a minute: add screen forms, artifacts or shorter narration lines`)
  if (p.longestHold > Q.maxHold) out.push(`${what}: the picture holds ${p.longestHold.toFixed(0)}s from ${mmss(p.longestHoldAt)} (over ${Q.maxHold}s)`)
  return out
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
  if (view.presenter) return buildPresenter({ view, outDir, workDir, name, log, opt, files, notes })
  const report = { name, tier: view.tier, mode: 'narrator' }

  log(`video: script and narration (${view.tier})`)
  const { script, nar } = await fittedNarration(view, workDir, log)
  const tl = nar.timeline
  log(describe(tl, nar.stats))
  notes.push(...script.notes)
  if (script.dropped.length) notes.push(`budget: dropped ${script.dropped.length} optional narration line(s) (${script.dropped.map((d) => d.id).join(', ')})`)
  if (tl.duration > BUDGET.maxSeconds) notes.push(`running time ${mmss(tl.duration)} is over ${mmss(BUDGET.maxSeconds)}: shorten the story's lines`)
  const beats = tl.scenes.reduce((n, s) => n + (s.beats?.length ?? 0), 0)
  Object.assign(report, { duration: tl.duration, words: script.words, wpm: nar.stats.wpm, paceProfile: script.pace?.name ?? null, speed: script.speed, hook: script.hook, beats, dropped: script.dropped, scenes: tl.scenes.map((s) => ({ id: s.id, start: s.start, end: s.end, beats: (s.beats ?? []).map((b) => ({ type: b.type, t: b.t })) })) })
  resolveArtifacts(tl, notes, log)

  if (opt.asr) {
    const lc = await checkLines(tl, nar.audio, nar.clips, { workDir, log })
    report.lineCheck = { worst: lc.worst, flagged: lc.flagged }
    for (const f of lc.flagged) notes.push(`narration ${f.id}: Whisper heard "${f.heard}" for "${f.said}" (WER ${f.wer.toFixed(2)}); add a pronunciation if a word is wrong`)
  }

  const texts = [
    ...tl.lines.flatMap((l) => [{ where: `narration.${l.id}`, text: l.text }, ...(l.say !== l.text ? [{ where: `narration.${l.id}.spoken`, text: l.say }] : [])]),
    ...tl.captions.map((c, i) => ({ where: `caption.${i + 1}`, text: c.text })),
  ]
  await stageAndFinish({ view, tl, script, outDir, workDir, name, log, opt, files, notes, texts, report, overlays: clipOverlays(tl), audio: () => mixAudio(tl, workDir, log) })
  return { files, texts, notes }
}

/** Clip scenes as overlays for the encoder. */
export const clipOverlays = (tl) => tl.scenes.filter((s) => s.clip).map((s) => ({ path: s.data.path, in: s.clip.in, dur: s.clip.dur, start: s.clip.start, show: s.clip.show, hide: s.clip.hide, rect: s.clip.rect }))

/** The external view of the same story: the camera script is written in its wording, so one take serves both tiers. */
function externalView(view) {
  if (view.tier === 'external') return view
  try {
    return viewFor(loadStory(view.storyFile), 'external')
  } catch {
    return view
  }
}

/**
 * Presenter cut: the take (aligned to the camera script and screened for the tier) carries the story; graphics, the
 * CI lesson and artifacts are cut around it. The presenter's voice is the only voice.
 */
async function buildPresenter({ view, outDir, workDir, name, log, opt, files, notes }) {
  const media = view.presenter.media
  const report = { name, tier: view.tier, mode: 'presenter', take: media.path, kind: media.kind }
  log(`video: presenter cut (${view.tier}, ${media.kind === 'audio' ? 'voice only' : 'on camera'})`)
  const external = externalView(view)
  const beats = cameraBeats(external)
  const plan = await presenterPlan(view, { beats, external, workDir, log })
  const tl = plan.timeline
  notes.push(...plan.notes)
  const kept = plan.screened.kept.length
  const dropped = plan.screened.dropped.length
  log(`  take ${plan.take.duration.toFixed(1)}s: ${plan.screened.sentences.length} sentences, ${kept} kept, ${dropped} cut; cut ${tl.duration.toFixed(1)}s`)
  if (tl.duration < 55 || tl.duration > 105) notes.push(`running time ${mmss(tl.duration)} is outside the 1:00 to 1:30 window of a presenter cut (camera script: ${cameraLength(beats).words} words)`)
  Object.assign(report, {
    duration: tl.duration,
    words: plan.words,
    beats: tl.scenes.reduce((n, s) => n + (s.beats?.length ?? 0), 0),
    sentences: plan.screened.sentences.map((s) => ({ start: s.start, end: s.end, beat: s.beat, sim: s.sim, spelling: s.spelling, heard: s.text, caption: s.caption, cut: s.drop })),
    segments: plan.segs,
    scenes: tl.scenes.map((s) => ({ id: s.id, start: s.start, end: s.end, beats: (s.beats ?? []).map((b) => ({ type: b.type, layout: b.layout ?? null, t: b.t })) })),
  })
  resolveArtifacts(tl, notes, log)
  const texts = presenterTexts(tl)
  await stageAndFinish({ view, tl, script: null, outDir, workDir, name, log, opt, files, notes, texts, report, overlays: plan.overlays, audio: () => mixAudio(tl, workDir, log) })
  return { files, texts, notes }
}

/**
 * Stage, render, assemble and QA a laid-out timeline (shared by the narrated and the presenter cut). Fills files,
 * texts, notes and report; writes qa.json.
 */
export async function stageAndFinish({ view, tl, script, outDir, workDir, name, log, opt, files, notes, texts, report, overlays, audio }) {
  const stage = await startStage(tl, workDir)
  try {
    if (stage.fonts.source !== 'brand.mjs') notes.push(stage.fonts.source === 'fallback' ? 'Segoe Sans brand fonts not found in the Office cloud-font cache: rendered with Segoe UI' : 'brand.mjs reported an incomplete Segoe Sans set: fonts were loaded by scanning the cloud-font cache')
    const info = await inspectStage(stage.base)
    texts.push(...info.texts)
    const listed = new Set(info.texts.map((x) => x.text))
    if (script) for (const x of screenTexts(script)) if (!listed.has(x.text)) texts.push(x)
    notes.push(...info.warnings.map((w) => `layout: ${w}`), ...info.errors.map((e) => `stage error: ${e}`), ...info.problems.map((p) => `stage: ${p}`))
    report.fonts = info.fonts

    const finals = []
    let clean = null
    if (opt.render && (opt.captions || opt.clean)) {
      log('video: rendering')
      const outputs = []
      if (opt.captions) outputs.push({ path: join(workDir, 'video-captions.mp4'), captions: true, out: join(outDir, `${name}.mp4`), label: 'Video with burned-in captions' })
      if (opt.clean) outputs.push({ path: join(workDir, 'video-clean.mp4'), captions: false, out: join(outDir, `${name} (no captions).mp4`), label: 'Video without captions' })
      const r = await renderVideo({ base: stage.base, timeline: tl, outputs, overlays, workDir, log })
      report.render = { seconds: r.seconds, restarts: r.restarts }
      if (r.errors.length) notes.push(...r.errors.map((e) => `stage error: ${e}`))
      log('video: assembling')
      const mixed = audio()
      for (const o of outputs) {
        mux(o.path, mixed.file, o.out, view.title)
        files.push({ path: o.out, kind: 'video', label: o.label })
        finals.push(o.out)
      }
      clean = outputs.find((o) => !o.captions)?.out ?? null
    }
    for (const [i, p] of writeCaptions(tl, outDir, name).entries()) files.push({ path: p, kind: 'captions', label: i ? 'WebVTT captions' : 'SRT captions' })

    // Pace: measured on the clean video (captions change on their own), else estimated from stage stills, against the
    // targets of the story's pace profile.
    const targets = tl.pace?.qa ?? null
    const method = { ...PACE_QA, ...(targets ?? {}), profile: tl.pace?.name ?? null }
    if (clean || finals.length) {
      report.pace = { ...measurePace(clean ?? finals[0]), file: clean ?? finals[0], method }
      if (!clean) notes.push('pace measured on the captioned video (no clean render)')
      notes.push(...paceNotes(report.pace, { targets }))
    } else if (opt.shots) {
      log('video: pace estimate from stage stills')
      const times = Array.from({ length: Math.floor(tl.duration) + 1 }, (_, i) => ({ t: i, label: '' }))
      const stills = await renderShots(stage.base, times, join(workDir, 'pace'), { captions: false })
      report.paceEstimate = { ...paceFromStills(stills.map((s) => s.file), tl.duration, workDir), method }
      notes.push(...paceNotes(report.paceEstimate, { estimate: true, targets }))
    }
    if (report.pace ?? report.paceEstimate) {
      const p = report.pace ?? report.paceEstimate
      log(`  pace: ${p.perMinute.toFixed(1)} changes/min, longest hold ${p.longestHold.toFixed(0)}s at ${mmss(p.longestHoldAt)}`)
    }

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
  const p = report.pace ?? report.paceEstimate
  notes.push(`QA: ${mmss(tl.duration)} (${tl.duration.toFixed(1)}s)${report.words ? `, ${report.words} words` : ''}${f ? `, final-mix ASR content-word error ${(f.cwer * 100).toFixed(1)}%, ${f.lufs.toFixed(1)} LUFS` : ''}${p ? `, ${p.perMinute.toFixed(1)} picture changes a minute, longest hold ${p.longestHold.toFixed(0)}s` : ''}${report.sheets?.length ? `; contact sheets: ${report.sheets.join(', ')}` : ''}`)
  report.notes = notes
  writeFileSync(join(workDir, 'qa.json'), JSON.stringify(report, null, 2))
}
