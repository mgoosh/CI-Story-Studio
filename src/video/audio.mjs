// Audio and media helpers: Kokoro TTS, Whisper ASR, WAV I/O, ffmpeg/ffprobe wrappers, loudness and word error rate.
import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

export const FFMPEG = process.env.FFMPEG_PATH ?? 'ffmpeg'
export const FFPROBE = process.env.FFPROBE_PATH ?? 'ffprobe'

let ttsPromise = null
export async function getTTS() {
  ttsPromise ??= (async () => {
    const { KokoroTTS } = await import('kokoro-js')
    return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' })
  })()
  return ttsPromise
}

let asrPromise = null
export async function getASR(model = 'onnx-community/whisper-small.en') {
  asrPromise ??= (async () => {
    const { pipeline } = await import('@huggingface/transformers')
    return pipeline('automatic-speech-recognition', model, { dtype: 'fp32', device: 'cpu' })
  })()
  return asrPromise
}

/** Write mono float32 samples as 16-bit PCM WAV. */
export function writeWav(path, samples, sampleRate) {
  const n = samples.length
  const buf = Buffer.alloc(44 + n * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * 2, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    buf.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), 44 + i * 2)
  }
  writeFileSync(path, buf)
}

/** Run ffmpeg synchronously; returns stderr. Throws with the tail of stderr on failure. */
export function ff(args) {
  const r = spawnSync(FFMPEG, ['-hide_banner', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) throw new Error(`ffmpeg failed (${args.join(' ').slice(0, 300)}): ${String(r.stderr).slice(-2000)}`)
  return r.stderr
}

/** Run ffmpeg asynchronously (for long encodes) and resolve with stderr. */
export function ffAsync(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG, ['-hide_banner', ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => { err = (err + d).slice(-20000) })
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(`ffmpeg failed: ${err.slice(-2000)}`))))
  })
}

/** Decode any audio (or the audio of a video) to mono float32 at the given rate. `start`/`dur` trim in seconds. */
export function readAudio(path, rate = 16000, { start = null, dur = null } = {}) {
  const args = ['-v', 'error']
  if (start != null) args.push('-ss', String(start))
  if (dur != null) args.push('-t', String(dur))
  args.push('-i', path, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-')
  const r = spawnSync(FFMPEG, args, { maxBuffer: 1 << 30 })
  if (r.status !== 0) throw new Error(`ffmpeg decode failed for ${path}: ${r.stderr}`)
  const b = r.stdout
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4).slice()
}

/** ffprobe summary: { duration, video: {width, height, fps} | null, audio: boolean }. */
export function probe(path) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', path], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffprobe failed for ${path}: ${r.stderr}`)
  const j = JSON.parse(r.stdout)
  const v = (j.streams ?? []).find((s) => s.codec_type === 'video')
  const fps = v?.r_frame_rate ? v.r_frame_rate.split('/').reduce((a, b) => Number(a) / Number(b)) : null
  return {
    duration: Number(j.format?.duration ?? 0),
    video: v ? { width: v.width, height: v.height, fps } : null,
    audio: (j.streams ?? []).some((s) => s.codec_type === 'audio'),
  }
}

/** EBU R128 measurement via loudnorm: { i, tp, lra, thresh, offset } (LUFS, dBTP, LU). `input` adds input options (trim). */
export function loudness(path, { input = [], filter = '' } = {}) {
  const err = ff([...input, '-i', path, '-vn', '-af', `${filter ? `${filter},` : ''}loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'])
  const m = JSON.parse(err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1))
  return { i: Number(m.input_i), tp: Number(m.input_tp), lra: Number(m.input_lra), thresh: Number(m.input_thresh), offset: Number(m.target_offset) }
}

/** Leading/trailing near-silence bounds (keeps a small guard). Returns [startIndex, endIndex). */
export function speechBounds(samples, sampleRate, threshold = 0.006, guardMs = 35) {
  const win = Math.round(sampleRate * 0.01)
  const rms = (i) => {
    let s = 0
    for (let k = i; k < Math.min(samples.length, i + win); k++) s += samples[k] * samples[k]
    return Math.sqrt(s / win)
  }
  let start = 0
  while (start < samples.length && rms(start) < threshold) start += win
  let end = samples.length
  while (end > start && rms(Math.max(start, end - win)) < threshold) end -= win
  const guard = Math.round((sampleRate * guardMs) / 1000)
  return [Math.max(0, start - guard), Math.min(samples.length, end + guard)]
}

/** Pauses inside speech: runs of low energy of at least `minMs`. Returns [{center, len}] in seconds. */
export function pauses(samples, sampleRate, { threshold = 0.012, minMs = 60 } = {}) {
  const win = Math.round(sampleRate * 0.01)
  const need = Math.max(1, Math.round(minMs / 10))
  const out = []
  let run = 0
  for (let i = 0, k = 0; i + win <= samples.length; i += win, k++) {
    let s = 0
    for (let j = i; j < i + win; j++) s += samples[j] * samples[j]
    if (Math.sqrt(s / win) < threshold) run++
    else {
      if (run >= need) out.push({ center: ((k - run / 2) * win) / sampleRate, len: (run * win) / sampleRate })
      run = 0
    }
  }
  return out
}

const NUM_WORDS = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', twenty: '20', thirty: '30', forty: '40', fifty: '50', hundred: '100',
}
export function normalizeWords(text) {
  return String(text)
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, '')
    .replace(/%/g, ' percent ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => NUM_WORDS[w] ?? w)
}

export function editDistance(r, h) {
  const d = Array.from({ length: r.length + 1 }, (_, i) => [i, ...Array(h.length).fill(0)])
  for (let j = 1; j <= h.length; j++) d[0][j] = j
  for (let i = 1; i <= r.length; i++) {
    for (let j = 1; j <= h.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1))
  }
  return d[r.length][h.length]
}

// ASR spells some words differently from the script without mishearing them: compounds ("Co-Pilot" for "Copilot",
// "Risktriage" for "risk triage") and homophone spellings of names ("Sammy" for "Sammi").
const phonetic = (w) => w.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/(ie|y)$/, 'i').replace(/(.)\1+/g, '$1')
function joinCompounds(a, b) {
  const bs = new Set(b)
  const out = []
  for (let i = 0; i < a.length; i++) {
    if (i + 1 < a.length && !bs.has(a[i]) && bs.has(a[i] + a[i + 1])) {
      out.push(a[i] + a[i + 1])
      i++
    } else out.push(a[i])
  }
  return out
}
/** Word lists made comparable: compounds joined across the pair, then a light phonetic key. */
export function tolerant(r, h) {
  const h2 = joinCompounds(h, r)
  const r2 = joinCompounds(r, h2)
  return [r2.map(phonetic), h2.map(phonetic)]
}

/** Word error rate between reference and hypothesis (after normalization). */
export function wer(reference, hypothesis) {
  const [r, h] = tolerant(normalizeWords(reference), normalizeWords(hypothesis))
  return r.length ? editDistance(r, h) / r.length : 0
}
