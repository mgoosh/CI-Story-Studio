// Assembly: mixes the narration with clip audio (each clip leveled to the narration loudness first), normalizes the
// mix to -16 LUFS with two-pass loudnorm, muxes each rendered video, and writes SRT and WebVTT captions using the
// same hold rule as the burned-in captions.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ff, loudness } from './audio.mjs'

export const TARGET = { i: -16, tp: -1.5, lra: 11 }

/** Narration plus clip audio, normalized. Returns { file, measured }. */
export function mixAudio(timeline, workDir, log = console.log) {
  const narration = join(workDir, 'narration.wav')
  const clips = timeline.scenes.filter((s) => s.clip?.hasAudio)
  let src = narration
  if (clips.length) {
    const args = ['-y', '-i', narration]
    const parts = ['[0:a]aresample=48000,aformat=channel_layouts=mono[n]']
    clips.forEach((s, k) => {
      const lv = loudness(s.data.path, { input: ['-ss', String(s.clip.in), '-t', String(s.clip.dur)] })
      const gain = Number.isFinite(lv.i) ? Math.max(-20, Math.min(20, TARGET.i - lv.i)) : 0
      args.push('-ss', String(s.clip.in), '-t', String(s.clip.dur), '-i', s.data.path)
      const fadeOut = Math.max(0, s.clip.dur - 0.12).toFixed(3)
      parts.push(`[${k + 1}:a]aresample=48000,aformat=channel_layouts=mono,volume=${gain.toFixed(2)}dB,alimiter=limit=0.84,afade=t=in:d=0.08,afade=t=out:st=${fadeOut}:d=0.12,adelay=${Math.round(s.clip.start * 1000)}:all=1[c${k}]`)
      log(`  clip ${s.id}: ${lv.i.toFixed(1)} LUFS, gain ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB`)
    })
    parts.push(`[n]${clips.map((_, k) => `[c${k}]`).join('')}amix=inputs=${clips.length + 1}:normalize=0:duration=first:dropout_transition=0[m]`)
    src = join(workDir, 'mix.wav')
    ff([...args, '-filter_complex', parts.join(';'), '-map', '[m]', '-ar', '48000', '-ac', '1', src])
  }
  const m = loudness(src)
  const af = `loudnorm=I=${TARGET.i}:TP=${TARGET.tp}:LRA=${TARGET.lra}:measured_I=${m.i}:measured_TP=${m.tp}:measured_LRA=${m.lra}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true:print_format=summary,aresample=48000`
  const file = join(workDir, 'audio-48k.wav')
  ff(['-y', '-i', src, '-af', af, '-ar', '48000', '-ac', '2', file])
  log(`  audio: ${m.i.toFixed(1)} LUFS measured, normalized to ${TARGET.i} LUFS`)
  return { file, measured: m }
}

export function mux(video, audio, out, title) {
  ff(['-y', '-i', video, '-i', audio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest',
    '-metadata', `title=${title}`, '-metadata', 'artist=Microsoft Continuous Improvement', '-movflags', '+faststart', out])
  return out
}

/** Caption cues with the burned-in hold rule: a phrase stays up until the next one if the gap is short. */
export function captionCues(timeline) {
  return timeline.captions.map((c, i, a) => {
    const n = a[i + 1]
    return { text: c.text, start: Math.max(0, c.start - 0.05), end: n && n.start - c.end < 0.75 ? n.start - 0.05 : c.end + 0.35 }
  })
}

const stamp = (s, sep) => {
  const ms = Math.round(s * 1000)
  const p = (v, n = 2) => String(v).padStart(n, '0')
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${sep}${p(ms % 1000, 3)}`
}

/** Write <name>.srt and <name>.vtt into outDir. Returns the two paths. */
export function writeCaptions(timeline, outDir, name) {
  const cues = captionCues(timeline)
  const srt = join(outDir, `${name}.srt`)
  const vtt = join(outDir, `${name}.vtt`)
  writeFileSync(srt, cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n'))
  writeFileSync(vtt, `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`)
  return [srt, vtt]
}
