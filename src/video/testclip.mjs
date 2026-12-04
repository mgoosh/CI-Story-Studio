// Synthetic interview clip for QA of the clip path: a moving test pattern with a spoken quote in a second voice.
// Generated into the work folder on demand; no binary test media lives in the repo. Also a synthetic presenter take:
// a TTS voice reads the camera script (plus one planted line that must not reach the external cut) over the pattern.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ff, getTTS, probe, speechBounds, writeWav } from './audio.mjs'
import { plainSpoken } from './script.mjs'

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

/**
 * A line the presenter must not say in the external cut: a person's name and an internal-only figure from the story
 * (views: { internal, external }). Null when the story has neither.
 */
export function plantedLine(views) {
  const person = (views.external.leakEntities ?? []).find((e) => e.kind === 'person')?.match ?? null
  const outside = new Set((views.external.metrics ?? []).map((m) => m.id))
  const figure = (views.internal.metrics ?? []).find((m) => !outside.has(m.id) && !m.isCost && m.display)?.display ?? null
  if (!person && !figure) return null
  if (person && figure) return `${person} said the internal figure was ${figure}.`
  return person ? `${person} walked the process with the team.` : `The internal figure was ${figure}.`
}

const RATE = 24000
const silence = (s) => new Float32Array(Math.round(s * RATE))

/**
 * A synthetic presenter take: `voice` reads the camera-script beats (teleprompter form) with a short pause between
 * sentences and a one-second pause between beats; `planted` is read after the first sentence of the problem beat.
 * Video is a moving test pattern (or no video with audioOnly). Returns { path, duration, audioOnly, lines }.
 */
export async function makePresenterTake(dir, beats, { voice = 'am_michael', planted = null, audioOnly = false } = {}) {
  const cache = join(dir, 'take-tts')
  mkdirSync(cache, { recursive: true })
  let tts = null
  const speak = async (text) => {
    const file = join(cache, `${createHash('sha1').update(`${voice}|${text}`).digest('hex').slice(0, 14)}.f32`)
    if (existsSync(file)) {
      const b = readFileSync(file)
      return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4)
    }
    tts ??= await getTTS()
    const a = await tts.generate(text, { voice })
    const [s, e] = speechBounds(a.audio, a.sampling_rate)
    const x = a.audio.slice(s, e)
    writeFileSync(file, Buffer.from(x.buffer, x.byteOffset, x.byteLength))
    return x
  }
  const parts = [silence(0.6)]
  const lines = []
  let t = 0.6
  for (const [bi, b] of beats.entries()) {
    if (bi) { parts.push(silence(1.0)); t += 1.0 }
    const says = b.lines.map((l) => l.say)
    if (planted && b.id === 'problem') says.splice(1, 0, plainSpoken(planted))
    for (const [li, text] of says.entries()) {
      if (li) { parts.push(silence(0.4)); t += 0.4 }
      const x = await speak(text)
      parts.push(x)
      lines.push({ beat: b.id, text, start: t, end: t + x.length / RATE, planted: !!planted && text === plainSpoken(planted) })
      t += x.length / RATE
    }
  }
  parts.push(silence(0.9))
  const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { audio.set(p, at); at += p.length }
  // The same script and voice give the same take: keep the file (and its cached transcript) when nothing changed.
  const key = createHash('sha1').update(Buffer.from(audio.buffer)).update(audioOnly ? 'audio' : 'video').digest('hex').slice(0, 16)
  const wav = join(dir, 'presenter-take.wav')
  const path = audioOnly ? wav : join(dir, 'presenter-take.mp4')
  const stamp = join(dir, 'presenter-take.key')
  if (existsSync(path) && existsSync(stamp) && readFileSync(stamp, 'utf8') === key) return { path, duration: audioOnly ? audio.length / RATE : probe(path).duration, audioOnly, lines }
  writeWav(wav, audio, RATE)
  if (audioOnly) {
    writeFileSync(stamp, key)
    return { path: wav, duration: audio.length / RATE, audioOnly: true, lines }
  }
  const dur = (audio.length / RATE).toFixed(2)
  ff(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=1920x1080:rate=30:duration=${dur}`, '-i', wav,
    '-map', '0:v', '-map', '1:a', '-t', dur, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', path])
  writeFileSync(stamp, key)
  return { path, duration: probe(path).duration, audioOnly: false, lines }
}

/** Add a synthetic take to a view as its presenter (QA only; the spec is untouched). External views show the role only. */
export function withPresenter(view, take, { name = null, role = null } = {}) {
  const id = 'test-presenter'
  const m = { id, kind: take.audioOnly ? 'audio' : 'video-clip', path: take.path, slide: null, caption: null, alt: null, credit: null, clip: null }
  view.media.list.push(m)
  view.media.byId[id] = m
  view.presenter = { media: m, name: view.tier === 'external' ? null : name, role }
  view.formats.video.presenter = view.presenter
  return view
}
