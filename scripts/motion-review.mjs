import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const fps = 24, count = 124
const local = ['-protocol_whitelist', 'file', '-f', 'mov', '-enable_drefs', '0']
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1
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

function dimensions(file) {
  const { streams, frames } = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', ...local, '-select_streams', 'v', '-read_intervals', '%+#125', '-show_entries',
    'stream=width,height,nb_frames,avg_frame_rate,sample_aspect_ratio:stream_side_data=rotation:frame=pts_time',
    '-of', 'json', file,
  ], { timeout: 30_000 }))
  const video = streams[0]
  assert(streams.length === 1 && video.avg_frame_rate === '24/1' && +video.nb_frames === count &&
    !video.side_data_list?.some(d => d.rotation) && (!video.sample_aspect_ratio || video.sample_aspect_ratio === '1:1') &&
    frames.length === count && frames.every((f, i) => close(Number(f.pts_time), i / fps)),
  'Expected 124 square-pixel frames at 24 fps, starting at zero')
  return [video.width, video.height]
}

function review(run, measured, width, height) {
  const { frames, source, target } = run.motion
  const [start, stop] = frames
  const n = stop - start
  assert(Array.isArray(frames) && frames.length === 2 && frames.every(Number.isInteger) &&
    start >= 0 && stop <= count && n >= 2, 'Invalid motion window')
  const time = i => i / (n - 1)
  for (const path of [source, target])
    assert(Array.isArray(path) && path.length === n && path.every((p, i) =>
      Array.isArray(p) && p.length === 3 && p.every(unit) && close(p[0], time(i))), 'Invalid SDK motion path')
  assert(Array.isArray(measured.observed) && measured.observed.length === n && measured.observed.every(p =>
    Array.isArray(p) && p.length === 2 && p.every(unit)), 'Missing or invalid measured centers')
  const observed = measured.observed.map((p, i) => [time(i), ...p])

  // Some SDK reports omit video hashes. Check their pixel summaries against the actual tracks.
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
  return { media: 'pair.mp4', frames, source, target, observed }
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
  assert(run.fps === fps && measured.fps === fps && measured.frames === count, 'Inconsistent frame count or fps')
  const capability = run.request?.capability
  if (capability?.model) assert.equal(capability.model.frames, count, 'SDK frame count mismatch')
  if (capability?.program?.motion_frames) assert.deepEqual(capability.program.motion_frames, run.motion.frames)
  assert.equal(await digest(source), run.source_sha256, 'Source SHA-256 mismatch')
  assert.equal(await digest(result), run.sha256, 'Result SHA-256 mismatch')
  for (const key of Object.keys(measured))
    if (key.endsWith('sha256')) assert.equal(measured[key], run[key], `Inconsistent ${key}`)
  if (measured.commit && run.source_commit) assert.equal(measured.commit, run.source_commit, 'SDK revision mismatch')
  const [width, height] = dimensions(source)
  assert.deepEqual(dimensions(result), [width, height], 'Mismatched video dimensions')
  const data = review(run, measured, width, height)

  // Exclusive creation also rejects an empty destination or a dangling symlink.
  mkdirSync(project, { mode: 0o700 })
  const created = lstatSync(project)
  try {
    const pair = join(project, data.media)
    execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-xerror', '-n', ...local, '-i', source, ...local, '-i', result,
      '-filter_complex', '[0:v:0][1:v:0]hstack=inputs=2:shortest=1', '-an', '-c:v', 'libx264', '-crf', '12',
      '-preset', 'fast', '-g', '12', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', pair], { timeout: 120_000 })
    assert.deepEqual(dimensions(pair), [2 * width, height])
    mkdirSync(join(project, '.openfilm'))
    writeFileSync(join(project, '.openfilm/settings.json'), JSON.stringify({
      fps, trackNames: [{ name: '原片与实测结果', index: 0, clips: ['pair'] }],
    }), { flag: 'wx' })
    writeFileSync(join(project, 'lsp-review.json'), JSON.stringify(data), { flag: 'wx' })
    writeFileSync(join(project, 'film.html'), `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=${2 * width}, height=${height}">
<section id="comparison">
  <video id="pair" title="原片与实测结果" src="pair.mp4" muted style="object-fit: contain"></video>
</section>
`, { flag: 'wx' })
  } catch (e) {
    const current = lstatSync(project, { throwIfNoEntry: false })
    if (current?.ino === created.ino && current.dev === created.dev) rmSync(project, { recursive: true })
    throw e
  }
}

main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1 })
