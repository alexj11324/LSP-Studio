import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { H3_FPS, H3_MAX_FRAMES, isValidH3Frames } from '../services/media/h3-contract.mjs'
import { audioCodec, comparisonOptions } from '../services/media/import.mjs'

const fps = H3_FPS
const local = ['-protocol_whitelist', 'file', '-f', 'mov', '-enable_drefs', '0']
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1
const coord = n => Number.isFinite(n) && Math.abs(n) <= 10_000
const close = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-6

function read(path) {
  const stat = lstatSync(path)
  assert(stat.isFile() && stat.size <= 2 ** 20, 'Expected a local SDK JSON file')
  return JSON.parse(readFileSync(path, 'utf8'))
}

async function digest(file) {
  assert(lstatSync(file).isFile(), 'Expected a regular local file')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

function probeVideo(file) {
  const { streams, frames } = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', ...local, '-select_streams', 'v', '-read_intervals', `%+#${H3_MAX_FRAMES + 1}`, '-show_entries',
    'stream=width,height,nb_frames,avg_frame_rate,sample_aspect_ratio:stream_side_data=rotation:frame=pts_time',
    '-of', 'json', file,
  ], { timeout: 30_000 }))
  const video = streams?.[0]
  const count = Number(video?.nb_frames)
  assert(streams?.length === 1 && video.avg_frame_rate === `${fps}/1` && isValidH3Frames(count) &&
    !video.side_data_list?.some(d => d.rotation) && (!video.sample_aspect_ratio || video.sample_aspect_ratio === '1:1') &&
    frames.length === count && frames.every((f, i) => close(Number(f.pts_time), i / fps)),
  'Expected valid H3 square-pixel frames (17*n+5 in 124..345) at 24 fps, starting at zero')
  return { width: video.width, height: video.height, count }
}

function review(run, measured, width, height, count) {
  const { frames, source, target, framing } = run.motion
  assert(framing === undefined || framing === 'strict' || framing === 'clip', 'Invalid motion framing')
  const [start, stop] = frames
  const n = stop - start
  assert(Array.isArray(frames) && frames.length === 2 && frames.every(Number.isInteger) &&
    start >= 0 && stop <= count && n >= 2, 'Invalid motion window')
  const time = i => i / (n - 1)
  const checkCoord = framing === 'clip' ? coord : unit
  for (const [path, validXY] of [[source, unit], [target, checkCoord]])
    assert(Array.isArray(path) && path.length === n && path.every((p, i) =>
      Array.isArray(p) && p.length === 3 && unit(p[0]) && validXY(p[1]) && validXY(p[2]) && close(p[0], time(i))),
    'Invalid SDK motion path')
  assert(Array.isArray(measured.observed) && measured.observed.length === n && measured.observed.every(p =>
    Array.isArray(p) && p.length === 2 && p.every(unit)), 'Missing or invalid measured centers')
  const observed = measured.observed.map((p, i) => [time(i), ...p])

  const distances = (a, b) => a.map(([, x, y], i) => Math.hypot((x - b[i][1]) * width, (y - b[i][2]) * height))
  const wanted = distances(target, source)
  const peak = wanted.indexOf(Math.max(...wanted))
  const errors = distances(target, observed).sort((a, b) => a - b)
  const q = (n - 1) * 0.95
  const stats = {
    peak_frame: start + peak, wanted_max_px: wanted[peak], measured_max_px: Math.max(...distances(observed, source)),
    mean_error_px: errors.reduce((a, b) => a + b) / n, worst_px: errors.at(-1),
    p95_error_px: errors[Math.floor(q)] + (errors[Math.ceil(q)] - errors[Math.floor(q)]) * (q % 1),
  }
  for (const [key, value] of Object.entries(stats))
    if (key in measured) assert(close(measured[key], value), `Inconsistent ${key}`)
  for (const [key, path] of [['expected_at_peak', target], ['observed_at_peak', observed]])
    if (key in measured) assert(measured[key]?.length === 2 && close(measured[key][0], path[peak][1] * width) &&
      close(measured[key][1], path[peak][2] * height), `Inconsistent ${key}`)
  return {
    media: 'pair.mp4',
    fps,
    frameCount: count,
    frames,
    ...(framing === 'clip' ? { framing: 'clip' } : {}),
    source,
    target,
    observed,
  }
}

async function main(args) {
  assert(args.length === 3 && args.every(s => s && !/^[a-z][a-z+.\d-]*:/i.test(s)),
    'Usage: node scripts/motion-review.mjs <source.mp4> <SDK output directory> <new project directory>')
  const [source, out, project] = args.map(p => resolve(p))
  assert(extname(source).toLowerCase() === '.mp4' && lstatSync(out).isDirectory(), 'Expected local MP4 and SDK directory')
  const result = join(out, 'video.mp4')
  const run = read(join(out, 'run.json'))
  const measured = read(join(out, 'measurements.json'))
  assert(!('media' in run) || run.media === 'video.mp4', 'Unexpected SDK media path')
  const sourceInfo = probeVideo(source)
  const resultInfo = probeVideo(result)
  const { width, height, count } = sourceInfo
  assert(resultInfo.width === width && resultInfo.height === height, 'Mismatched video dimensions')
  assert.equal(resultInfo.count, count, 'Mismatched video frame count')
  assert(run.fps === fps && measured.fps === fps && measured.frames === count, 'Inconsistent frame count or fps')
  const capability = run.request?.capability
  if (capability?.model) assert.equal(capability.model.frames, count, 'SDK frame count mismatch')
  if (capability?.program?.motion_frames) assert.deepEqual(capability.program.motion_frames, run.motion.frames, 'Inconsistent capability motion_frames')
  const sourceHash = await digest(source)
  const resultHash = await digest(result)
  assert(typeof run.source_sha256 === 'string' && run.source_sha256 === sourceHash, 'Source SHA-256 mismatch')
  assert(typeof run.sha256 === 'string' && run.sha256 === resultHash, 'Result SHA-256 mismatch')
  assert.equal(measured.sha256, run.sha256, 'Inconsistent measured sha256')
  assert.equal(measured.source_sha256, run.source_sha256, 'Inconsistent measured source_sha256')
  assert.deepEqual(measured.motion_frames, run.motion.frames, 'Inconsistent measured motion_frames')
  for (const key of Object.keys(measured))
    if (key.endsWith('sha256')) assert.equal(measured[key], run[key], `Inconsistent ${key}`)
  if (measured.commit && run.source_commit) assert.equal(measured.commit, run.source_commit, 'SDK revision mismatch')
  const data = review(run, measured, width, height, count)
  const options = comparisonOptions(await audioCodec(source), await audioCodec(result), { frames: count, fps })

  // Exclusive creation also rejects an empty destination or a dangling symlink.
  mkdirSync(project, { mode: 0o700 })
  const created = lstatSync(project)
  try {
    const pair = join(project, data.media)
    execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-xerror', '-n', ...local, '-i', source, ...local, '-i', result,
      ...options, pair], { timeout: 120_000 })
    const pairInfo = probeVideo(pair)
    assert.deepEqual([pairInfo.width, pairInfo.height, pairInfo.count], [2 * width, height, count])
    mkdirSync(join(project, '.openfilm'))
    writeFileSync(join(project, '.openfilm/settings.json'), JSON.stringify({
      fps, trackNames: [{ name: '原片与实测结果', index: 0, clips: ['pair'] }],
    }), { flag: 'wx' })
    writeFileSync(join(project, 'lsp-review.json'), JSON.stringify(data), { flag: 'wx' })
    writeFileSync(join(project, 'film.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=${2 * width}, height=${height}">
<section id="comparison">
  <video id="pair" title="原片与实测结果" src="pair.mp4" style="object-fit: contain"></video>
</section>
`, { flag: 'wx' })
  } catch (e) {
    const current = lstatSync(project, { throwIfNoEntry: false })
    if (current?.ino === created.ino && current.dev === created.dev) rmSync(project, { recursive: true })
    throw e
  }
}

main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1 })
