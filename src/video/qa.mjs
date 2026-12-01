// QA on the delivered file: Whisper transcript of the final mix compared with the script (content words, numbers and
// fillers excluded), line timing against the timeline, integrated loudness and true peak, duration and video format.
import { editDistance, getASR, loudness, normalizeWords, probe, readAudio, tolerant } from './audio.mjs'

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
