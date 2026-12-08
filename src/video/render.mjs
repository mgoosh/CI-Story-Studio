// Deterministic stage rendering. For each frame: director.frame(t), then a CDP screenshot piped as MJPEG into ffmpeg
// (libx264). One pass feeds two encoders (captions burned in, and clean) from identical frames, and real clips are
// composited in the same encode (rounded corners, alpha fades). Frames are pure functions of time, so the timeline is
// split into segments rendered by parallel browsers and joined losslessly, and if Chrome crashes the renderer
// relaunches it and resumes at the failed frame with nothing to replay.
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename, extname, join } from 'node:path'
import { openPage, serve, withBrowser } from '../lib/browser.mjs'
import { asset, brandArt, cssVars, tokens } from '../lib/brand.mjs'
import { FFMPEG, ff } from './audio.mjs'
import { SCREEN_WORDS } from './beats.mjs'
import { stageFonts } from './fonts.mjs'

export const STAGE_DIR = join(import.meta.dirname, 'stage')
const CHROME_ARGS = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1920,1080']
const VIEWPORT = { width: 1920, height: 1080, deviceScaleFactor: 1 }

/** Serve the stage with this timeline: writes stage.json and brand.css into workDir. Returns { base, close, fonts }. */
export async function startStage(timeline, workDir) {
  const fonts = stageFonts('/fonts/')
  const mounts = {
    '/timeline.json': join(workDir, 'stage.json'),
    '/brand.css': join(workDir, 'brand.css'),
    '/assets/hero.jpg': asset(brandArt('heroVideo')),
    '/assets/logo.png': asset(brandArt('logo')),
    ...fonts.mounts,
  }
  const data = structuredClone(timeline)
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk)
    if (!v || typeof v !== 'object') return
    if (v.mediaId && v.path) {
      v.url = `/media/${v.mediaId}${extname(v.path).toLowerCase()}`
      mounts[v.url] = v.path
    }
    Object.values(v).forEach(walk)
  }
  for (const s of data.scenes) {
    walk(s.data)
    walk(s.beats ?? [])
  }
  data.screenWords = SCREEN_WORDS
  const cap = tokens.video?.captionStyle ?? { bg: 'rgba(9,31,44,0.82)', color: '#FFFFFF' }
  writeFileSync(join(workDir, 'stage.json'), JSON.stringify(data))
  writeFileSync(join(workDir, 'brand.css'), `${cssVars()}\n:root{--cap-bg:${cap.bg};--cap-color:${cap.color}}\n${fonts.css}\n`)
  const server = await serve(STAGE_DIR, mounts)
  return { ...server, fonts }
}

/** Open the stage page and wait for the director. Returns { page, cdp, problems, info }. */
async function openStage(browser, base) {
  const { page, problems } = await openPage(browser, `${base}/`, { viewport: VIEWPORT })
  await page.evaluate(() => window.director.ready)
  const cdp = await page.createCDPSession()
  const info = await page.evaluate(() => ({
    duration: window.director.duration, fps: window.director.fps, warnings: window.director.warnings, errors: window.director.errors,
    texts: window.director.texts(), shots: window.director.shots(), fonts: window.director.fonts(),
  }))
  return { page, cdp, problems, info }
}

const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
async function grab(cdp, format = 'jpeg') {
  const { data } = await cdp.send('Page.captureScreenshot', format === 'jpeg' ? { format, quality: 95 } : { format })
  return Buffer.from(data, 'base64')
}

/** Inspect the stage without rendering: layout warnings, on-screen texts, suggested QA times, fonts in use. */
export async function inspectStage(base) {
  return withBrowser(async (browser) => {
    const { info, problems } = await openStage(browser, base)
    return { ...info, problems }
  }, { ...VIEWPORT, args: CHROME_ARGS })
}

/** QA stills: PNG screenshots at the given times (seconds). Returns the file paths. */
export async function renderShots(base, shots, dir, { captions = true } = {}) {
  mkdirSync(dir, { recursive: true })
  return withBrowser(async (browser) => {
    const { page, cdp } = await openStage(browser, base)
    const files = []
    for (const s of shots) {
      await page.evaluate((t, c) => { window.director.captions(c); window.director.frame(t) }, s.t, captions)
      await settle(page)
      const file = join(dir, `shot-${s.t.toFixed(2).padStart(7, '0')}.png`)
      writeFileSync(file, await grab(cdp, 'png'))
      files.push({ ...s, file })
    }
    return files
  }, { ...VIEWPORT, args: CHROME_ARGS })
}

// Rounded-corner alpha mask for clip compositing (binary PGM, read natively by ffmpeg).
function writeMask(path, w, h, r) {
  const head = Buffer.from(`P5\n${w} ${h}\n255\n`, 'latin1')
  const px = Buffer.alloc(w * h)
  for (let y = 0; y < h; y++) {
    const dy = Math.max(r - (y + 0.5), 0, y + 0.5 - (h - r))
    for (let x = 0; x < w; x++) {
      const dx = Math.max(r - (x + 0.5), 0, x + 0.5 - (w - r))
      px[y * w + x] = Math.round(255 * Math.max(0, Math.min(1, r + 0.5 - Math.hypot(dx, dy))))
    }
  }
  writeFileSync(path, Buffer.concat([head, px]))
}

/**
 * ffmpeg arguments for one output: stage frames on stdin, plus clip overlays
 * ({ path, in, dur, start, show, hide, rect, fit: 'contain' | 'cover', fadeIn, fadeOut }). `cover` crops to fill the
 * rect (side panels); `contain` letterboxes on navy.
 */
export function encoderArgs(out, fps, overlays = [], workDir = '.') {
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-']
  const base = 'scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p'
  if (!overlays.length) args.push('-vf', base)
  else {
    const parts = [`[0:v]${base}[b0]`]
    overlays.forEach((o, k) => {
      const { x, y, w, h } = o.rect
      const mask = join(workDir, `clip-mask-${w}x${h}.pgm`)
      writeMask(mask, w, h, 24)
      const show = Math.min(o.show ?? o.start, o.start)
      const pre = o.start - show
      const post = Math.max(0, (o.hide ?? o.start + o.dur) - (o.start + o.dur))
      const total = pre + o.dur + post
      const fadeIn = o.fadeIn ?? Math.min(0.35, o.dur / 4)
      const fadeOut = o.fadeOut ?? Math.min(0.45, o.dur / 4)
      const fit = o.fit === 'cover'
        ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
        : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x091F2C`
      args.push('-ss', String(o.in), '-t', String(o.dur), '-i', o.path, '-loop', '1', '-framerate', String(fps), '-t', total.toFixed(3), '-i', mask)
      const vi = 1 + k * 2
      const fades = [fadeIn > 0 ? `fade=t=in:st=0:d=${fadeIn}:alpha=1` : null, fadeOut > 0 ? `fade=t=out:st=${(total - fadeOut).toFixed(3)}:d=${fadeOut}:alpha=1` : null].filter(Boolean)
      parts.push(`[${vi}:v]setpts=PTS-STARTPTS,fps=${fps},${fit},setsar=1,`
        + `tpad=start_mode=clone:start_duration=${pre.toFixed(3)}:stop_mode=clone:stop_duration=${post.toFixed(3)},format=yuva420p[c${k}]`)
      parts.push(`[${vi + 1}:v]format=gray,setpts=PTS-STARTPTS[m${k}]`)
      parts.push(`[c${k}][m${k}]alphamerge${fades.length ? `,${fades.join(',')}` : ''},setpts=PTS+${show}/TB[o${k}]`)
      parts.push(`[b${k}][o${k}]overlay=x=${x}:y=${y}:eof_action=pass:format=auto,format=yuv420p[b${k + 1}]`)
    })
    args.push('-filter_complex', parts.join(';'), '-map', `[b${overlays.length}]`)
  }
  args.push('-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-tune', 'animation', '-r', String(fps), '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', out)
  return args
}

function startEncoder(out, fps, overlays, workDir) {
  const ff = spawn(FFMPEG, encoderArgs(out, fps, overlays, workDir), { stdio: ['pipe', 'ignore', 'pipe'] })
  let err = ''
  ff.stderr.on('data', (d) => { err = (err + d).slice(-8000) })
  const done = new Promise((resolve, reject) => ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg (${out}) exited ${code}: ${err}`)))))
  done.catch(() => {})
  return {
    write: (buf) => new Promise((r, j) => {
      if (ff.exitCode != null) return j(new Error(`ffmpeg (${out}) stopped: ${err}`))
      ff.stdin.write(buf) ? r() : ff.stdin.once('drain', r)
    }),
    end: () => { ff.stdin.end(); return done },
  }
}

/** Split [0, total) into up to n contiguous segments whose boundaries never fall inside an `avoid` frame window. */
export function segments(total, n, avoid = []) {
  const cuts = []
  for (let j = 1; j < n; j++) {
    let b = Math.round((j * total) / n)
    for (const [a, z] of avoid) if (b > a && b <= z) b = z + 1
    if (b > (cuts.at(-1) ?? 0) && b < total) cuts.push(b)
  }
  const edges = [0, ...cuts, total]
  return edges.slice(0, -1).map((from, k) => ({ from, to: edges[k + 1] }))
}

async function renderSegment({ base, fps, seg, outputs, overlays, workDir, log, tick }) {
  const encoders = outputs.map((o) => startEncoder(o.part, fps, overlays, workDir))
  let i = seg.from
  let restarts = 0
  const errors = []
  while (i < seg.to) {
    let lost = null
    try {
      await withBrowser(async (browser) => {
        const st = await openStage(browser, base)
        for (; i < seg.to; i++) {
          const bufs = []
          try {
            for (const o of outputs) {
              await st.page.evaluate((t, c) => { window.director.captions(c); window.director.frame(t) }, i / fps, o.captions)
              await settle(st.page)
              bufs.push(await grab(st.cdp))
            }
          } catch (e) {
            lost = e
            return
          }
          await Promise.all(bufs.map((b, k) => encoders[k].write(b)))
          tick()
        }
        errors.push(...(await st.page.evaluate(() => window.director.errors)))
      }, { ...VIEWPORT, args: CHROME_ARGS })
    } catch (e) {
      lost = e
    }
    if (lost) {
      if (++restarts > 3) throw lost
      log(`  browser lost at frame ${i} (${lost.message.split('\n')[0]}); relaunching to resume`)
    }
  }
  await Promise.all(encoders.map((e) => e.end()))
  return { restarts, errors }
}

/**
 * Render the stage to video. outputs: [{ path, captions }]. overlays: [{ path, in, dur, start, rect }].
 * Segments render in parallel browsers (frames are pure functions of time) and are joined losslessly.
 * Returns { frames, seconds, restarts, errors }.
 */
export async function renderVideo({ base, timeline, outputs, overlays = [], workDir, log = console.log, workers = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3))) }) {
  const fps = timeline.fps
  const total = Math.round(timeline.duration * fps)
  const win = (o) => [o.show ?? o.start, o.hide ?? o.start + o.dur]
  // Clip overlays keep a worker to themselves; presenter overlays (split) are cut at worker edges, except in their fades.
  const avoid = overlays.flatMap((o) => {
    const [a, z] = win(o)
    if (!o.split) return [[Math.floor(a * fps) - 2, Math.ceil(z * fps) + 2]]
    return [[Math.floor(a * fps) - 1, Math.ceil((a + (o.fadeIn ?? 0)) * fps) + 1], [Math.floor((z - (o.fadeOut ?? 0)) * fps) - 1, Math.ceil(z * fps) + 1]]
  })
  const segs = segments(total, workers, avoid)
  const t0 = performance.now()
  let done = 0
  const tick = () => {
    if (++done % 300 === 0) log(`  frame ${done}/${total} (${((performance.now() - t0) / 1000).toFixed(0)}s)`)
  }
  const shift = (v, T0) => (v == null ? v : Math.round((v - T0) * 1000) / 1000)
  const results = await Promise.all(segs.map((seg, k) => {
    const T0 = seg.from / fps
    const T1 = seg.to / fps
    const mine = overlays.flatMap((o) => {
      const [a, z] = win(o)
      if (!o.split) return a >= T0 && a < T1 ? [{ ...o, start: shift(o.start, T0), show: shift(o.show, T0), hide: shift(o.hide, T0) }] : []
      // Frames are pure functions of time, so the two parts of a cut overlay join seamlessly.
      const s = Math.max(a, T0)
      const e = Math.min(z, T1)
      if (e - s < 1 / fps) return []
      return [{ ...o, in: Math.round((o.in + (s - o.start)) * 1000) / 1000, dur: Math.round((e - s) * 1000) / 1000, start: shift(s, T0), show: shift(s, T0), hide: shift(e, T0), fadeIn: s > a + 1e-6 ? 0 : o.fadeIn, fadeOut: e < z - 1e-6 ? 0 : o.fadeOut }]
    })
    const outs = outputs.map((o) => ({ ...o, part: segs.length > 1 ? `${o.path}.part${k}.mp4` : o.path }))
    return renderSegment({ base, fps, seg, outputs: outs, overlays: mine, workDir, log, tick })
  }))
  if (segs.length > 1) {
    for (const o of outputs) {
      const list = join(workDir, `${basename(o.path)}.parts.txt`)
      writeFileSync(list, segs.map((_, k) => `file '${`${o.path}.part${k}.mp4`.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'))
      ff(['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', o.path])
      segs.forEach((_, k) => rmSync(`${o.path}.part${k}.mp4`, { force: true }))
      rmSync(list, { force: true })
    }
  }
  const seconds = (performance.now() - t0) / 1000
  const restarts = results.reduce((n, r) => n + r.restarts, 0)
  log(`  rendered ${total} frames (${(total / fps).toFixed(2)}s of video) x${outputs.length} in ${seconds.toFixed(0)}s on ${segs.length} worker(s)${restarts ? ` with ${restarts} browser restart(s)` : ''}`)
  return { frames: total, seconds, restarts, errors: [...new Set(results.flatMap((r) => r.errors))] }
}
