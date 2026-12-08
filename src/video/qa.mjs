// QA on the delivered file: Whisper transcript of the final mix compared with the script (content words, numbers and
// fillers excluded), line timing against the timeline, integrated loudness and true peak, duration and video format,
// and pace: how often the picture changes, measured the way the reference explainers were measured.
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { FFMPEG, editDistance, getASR, loudness, normalizeWords, probe, readAudio, tolerant } from './audio.mjs'

// Pace method: 1 frame a second, downscaled to 43x24 grayscale; a change is a mean absolute difference over 8 (0-255).
// A dissolve longer than a few frames can straddle two samples, so a run of changed seconds counts as one change.
// References (WSJ, Economist, TED-Ed explainers) change picture 20 to 50 times a minute and hold at most 5 to 12 s.
export const PACE_QA = { fps: 1, w: 43, h: 24, threshold: 8, minPerMinute: 15, maxHold: 10 }

/**
 * Picture changes in a sequence of grayscale frames (Uint8Array of w*h each, sampled at `fps`). Returns
 * { changes, perMinute, longestHold, longestHoldAt, duration, times, diffs }; holds count from the start and to the end.
 */
export function paceStats(frames, { fps = PACE_QA.fps, threshold = PACE_QA.threshold, duration = null } = {}) {
  const diffs = []
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]
    const b = frames[i]
    let s = 0
    for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k])
    diffs.push(s / a.length)
  }
  const times = diffs.flatMap((d, i) => (d > threshold && !(diffs[i - 1] > threshold) ? [(i + 1) / fps] : []))
  const dur = duration ?? frames.length / fps
  const marks = [0, ...times, dur]
  let longestHold = 0
  let longestHoldAt = 0
  for (let i = 1; i < marks.length; i++) {
    if (marks[i] - marks[i - 1] > longestHold) { longestHold = marks[i] - marks[i - 1]; longestHoldAt = marks[i - 1] }
  }
  return { changes: times.length, perMinute: dur ? times.length / (dur / 60) : 0, longestHold, longestHoldAt, duration: dur, times, diffs: diffs.map((d) => Math.round(d * 10) / 10) }
}

function grayFrames(input, { sample = false } = {}) {
  const { w, h, fps } = PACE_QA
  const vf = `${sample ? `fps=${fps},` : ''}scale=${w}:${h}:flags=area,format=gray`
  const r = spawnSync(FFMPEG, ['-v', 'error', ...input, '-vf', vf, ...(sample ? [] : ['-fps_mode', 'passthrough']), '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 })
  if (r.status !== 0) throw new Error(`ffmpeg pace sampling failed: ${String(r.stderr).slice(-400)}`)
  const n = Math.floor(r.stdout.length / (w * h))
  return Array.from({ length: n }, (_, i) => r.stdout.subarray(i * w * h, (i + 1) * w * h))
}

/** Pace of a video file, sampled at 1 fps. */
export function measurePace(file) {
  return paceStats(grayFrames(['-i', file], { sample: true }), { duration: probe(file).duration })
}

/** Pace of stage stills taken once a second (an estimate before encoding). files: PNG paths in time order. */
export function paceFromStills(files, duration, workDir) {
  const list = join(workDir, 'pace-stills.txt')
  writeFileSync(list, files.map((f) => `file '${resolve(f).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'))
  return paceStats(grayFrames(['-f', 'concat', '-safe', '0', '-i', list]), { duration })
}

const FILLER = new Set(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'twenty', 'thirty', 'third', 'and', 'a', 'an', 'the', 'percent'])
export const contentWords = (t) => normalizeWords(String(t).replace(/(\d)-(\w)/g, '$1 $2')).flatMap((w) => w.split('-')).filter((w) => w && !/^\d+(rd|th|st|nd)?$/.test(w) && !FILLER.has(w))

/** Reference speech in timeline order: narration lines (plain spoken form) and clip transcripts. */
function reference(timeline) {
  const items = [
    ...timeline.lines.map((l) => ({ start: l.start, text: l.plain ?? l.text, id: l.id })),
    ...timeline.scenes.filter((s) => s.clip && s.data.transcript).map((s) => ({ start: s.clip.start, text: s.data.transcript, id: s.id })),
  ]
  return items.sort((a, b) => a.start - b.start)
}

export async function qaFinal(file, timeline, { log = console.log } = {}) {
  const p = probe(file)
  const lv = loudness(file)
  const asr = await getASR()
  const out = await asr(readAudio(file, 16000), { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true })
  const chunks = out.chunks ?? []
  const refItems = reference(timeline)
  const ref = contentWords(refItems.map((r) => r.text).join(' '))
  const hyp = contentWords(chunks.map((c) => c.text).join(' '))
  const errors = editDistance(...tolerant(ref, hyp))
  const starts = chunks.map((c) => c.timestamp[0]).filter((t) => t !== null)
  const offsets = refItems.map((l) => {
    const nearest = starts.reduce((best, t) => (Math.abs(t - l.start) < Math.abs(best - l.start) ? t : best), Infinity)
    return { id: l.id, delta: nearest - l.start }
  })
  const matched = offsets.filter((o) => Math.abs(o.delta) < 1.5).map((o) => Math.abs(o.delta)).sort((a, b) => a - b)
  const result = {
    file,
    duration: p.duration,
    video: p.video,
    audio: p.audio,
    lufs: lv.i,
    truePeak: lv.tp,
    cwer: ref.length ? errors / ref.length : 0,
    cwerErrors: errors,
    refWords: ref.length,
    startsMatched: matched.length,
    lines: offsets.length,
    medianOffset: matched.length ? matched[Math.floor(matched.length / 2)] : null,
    transcript: chunks.map((c) => ({ t: c.timestamp[0], text: c.text.trim() })),
  }
  log(`  final: ${result.duration.toFixed(2)}s, ${p.video?.width}x${p.video?.height} @ ${p.video?.fps?.toFixed(2)} fps, ${result.lufs.toFixed(1)} LUFS, true peak ${result.truePeak.toFixed(1)} dBTP`)
  log(`  ASR on the final mix: content-word error rate ${(result.cwer * 100).toFixed(1)}% (${errors}/${ref.length}); line starts matched ${matched.length}/${offsets.length}, median offset ${result.medianOffset?.toFixed(2) ?? 'n/a'}s`)
  return result
}
