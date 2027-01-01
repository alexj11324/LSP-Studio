import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const read = file => JSON.parse(readFileSync(file))
function clip(file, before, after, size = '64x48', rate = 24, frames = 124) {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=${before}:s=${size}:r=${rate}`,
    '-vf', `drawbox=color=${after}:t=fill:enable='gte(n,62)'`, '-frames:v', String(frames), '-c:v', 'libx264', file])
}

test('motion review keeps synchronized video and measured centers separate from the plan', t => {
  const root = mkdtempSync(join(tmpdir(), 'LSP 复核 '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = join(root, 'source.mp4'), result = join(root, 'video.mp4')
  const project = join(root, 'review'), next = join(root, 'next')
  clip(source, 'red', 'lime')
  clip(result, 'blue', 'yellow')
  const motion = {
    frames: [61, 64],
    source: [[0, 0.4, 0.2], [0.5, 0.5, 0.3], [1, 0.6, 0.4]],
    target: [[0, 0.3, 0.2], [0.5, 0.2, 0.4], [1, 0.1, 0.5]],
  }
  const run = { motion, media: 'video.mp4', fps: 24, source_sha256: hash(source), sha256: hash(result) }
  const measured = { frames: 124, fps: 24, observed: [[0.31, 0.21], [0.22, 0.42], [0.13, 0.54]] }
  function exportTo(dest, report = run, measurements = measured, input = source, env = process.env) {
    writeFileSync(join(root, 'run.json'), JSON.stringify(report))
    writeFileSync(join(root, 'measurements.json'), JSON.stringify(measurements))
    execFileSync(process.execPath, ['scripts/motion-review.mjs', input, root, dest], { env, stdio: 'pipe' })
  }
  exportTo(project)
  const pair = join(project, 'pair.mp4')
  const html = readFileSync(join(project, 'film.html'), 'utf8')
  assert.match(html, /width=128, height=48/)
  assert.equal(html.match(/<video /g).length, 1)
  assert.match(html, /src="pair.mp4"/)
  assert.equal(read(join(project, '.openfilm/settings.json')).fps, 24)
  assert.deepEqual(read(join(project, 'lsp-review.json')), {
    media: 'pair.mp4', ...motion, observed: [[0, 0.31, 0.21], [0.5, 0.22, 0.42], [1, 0.13, 0.54]],
  })
  const pixels = execFileSync('ffmpeg', ['-v', 'error', '-i', pair, '-vf', "select='between(n,61,62)'",
    '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
  const color = (frame, x) => {
    const i = ((frame * 48 + 24) * 128 + x) * 3
    return [...pixels.subarray(i, i + 3)].map(v => v > 128 ? 1 : 0)
  }
  assert.deepEqual([color(0, 32), color(0, 96)], [[1, 0, 0], [0, 0, 1]])
  assert.deepEqual([color(1, 32), color(1, 96)], [[0, 1, 0], [1, 1, 0]])

  const original = hash(pair)
  assert.throws(() => exportTo(project), /EEXIST/)
  const empty = join(root, 'empty')
  mkdirSync(empty)
  assert.throws(() => exportTo(empty), /EEXIST/)
  assert.deepEqual(readdirSync(empty), [])
  const link = join(root, 'link')
  symlinkSync(project, link)
  assert.throws(() => exportTo(link), /EEXIST/)
  assert.equal(hash(pair), original)
  assert.throws(() => exportTo(next, run, measured, 'https://example.invalid/test.mp4'), /Usage/)
  assert.throws(() => exportTo(next, { ...run, media: '../source.mp4' }), /media path/)
  assert.throws(() => exportTo(next, { ...run, sha256: run.source_sha256 }), /SHA-256/)
  assert.throws(() => exportTo(next, { ...run, source_sha256: run.sha256 }), /SHA-256/)
  assert.throws(() => exportTo(next, { ...run, motion: { ...motion, frames: [122, 125] } }), /window/)
  assert.throws(() => exportTo(next, { ...run, motion: { ...motion, target: motion.target.toReversed() } }), /path/)
  for (const invalid of [{ sha256: run.source_sha256 }, { fps: 30 }, { frames: 123 }, { observed: [] },
    { observed: [[0.2, 0.3], [0.1, 2], [0.1, 0.4]] }, { mean_error_px: 0 }])
    assert.throws(() => exportTo(next, run, { ...measured, ...invalid }), /Inconsistent|measured centers/)
  for (const [size, rate, frames] of [['64x48', 30, 124], ['64x48', 24, 123], ['80x48', 24, 124]]) {
    const file = join(root, `${size}-${rate}.mp4`)
    clip(file, 'black', 'white', size, rate, frames)
    assert.throws(() => exportTo(next, { ...run, source_sha256: hash(file) }, measured, file), /124 square|dimensions/)
  }
  assert.equal(existsSync(next), false)

  // Leave probing available but remove the encoder from PATH to fail after directory creation.
  const bin = join(root, 'bin')
  mkdirSync(bin)
  symlinkSync(execFileSync('which', ['ffprobe'], { encoding: 'utf8' }).trim(), join(bin, 'ffprobe'))
  const before = readdirSync(root)
  assert.throws(() => exportTo(next, run, measured, source, { PATH: bin }), /ENOENT/)
  assert.deepEqual(readdirSync(root), before)
})
