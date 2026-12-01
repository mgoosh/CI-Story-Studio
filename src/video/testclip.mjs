// Synthetic interview clip for QA of the clip path: a moving test pattern with a spoken quote in a second voice.
// Generated into the work folder on demand; no binary test media lives in the repo.
import { join } from 'node:path'
import { ff, getTTS, probe, writeWav } from './audio.mjs'

export async function makeTestClip(dir, text, { voice = 'am_michael' } = {}) {
  const wav = join(dir, 'test-clip-voice.wav')
  const path = join(dir, 'test-clip.mp4')
  const tts = await getTTS()
  const a = await tts.generate(text, { voice })
  writeWav(wav, a.audio, a.sampling_rate)
  const dur = (a.audio.length / a.sampling_rate + 1.3).toFixed(2)
  ff(['-y', '-f', 'lavfi', '-i', `testsrc2=size=1280x720:rate=30:duration=${dur}`, '-i', wav,
    '-filter_complex', '[1:a]adelay=600:all=1,apad[a]', '-map', '0:v', '-map', '[a]', '-t', dur,
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', path])
  return { path, duration: probe(path).duration }
}

/** Add the synthetic clip to a view as a video-clip that carries the opening quote (QA only; the spec is untouched). */
export function withTestClip(view, clip) {
  const id = 'test-clip'
  const m = { id, kind: 'video-clip', path: clip.path, caption: null, alt: null, credit: null,
    clip: { in: '0.3', out: (clip.duration - 0.2).toFixed(2), quote: view.quotes.opening?.id ?? null } }
  view.media.list.push(m)
  view.media.byId[id] = m
  view.formats.video.clips = [...(view.formats.video.clips ?? []), id]
  return view
}
