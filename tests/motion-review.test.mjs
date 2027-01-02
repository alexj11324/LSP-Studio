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
  const sourceSha = hash(source)
  const resultSha = hash(result)
  const run = {
    motion,
    media: 'video.mp4',
    fps: 24,
    source_sha256: sourceSha,
    sha256: resultSha,
    request: { capability: { model: { frames: 124 }, program: { motion_frames: [61, 64] } } },
  }
  const measured = {
    frames: 124,
    fps: 24,
    sha256: resultSha,
    source_sha256: sourceSha,
    motion_frames: [61, 64],
    observed: [[0.31, 0.21], [0.22, 0.42], [0.13, 0.54]],
  }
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
  assert.doesNotMatch(html, /\bmuted\b/)
  const silentProbe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json',
    '-show_entries', 'stream=codec_type,nb_frames', pair], { encoding: 'utf8' }))
  assert.deepEqual(silentProbe.streams, [{ codec_type: 'video', nb_frames: '124' }])
  assert.equal(read(join(project, '.openfilm/settings.json')).fps, 24)
  assert.deepEqual(read(join(project, 'lsp-review.json')), {
    media: 'pair.mp4',
    fps: 24,
    frameCount: 124,
    ...motion,
    observed: [[0, 0.31, 0.21], [0.5, 0.22, 0.42], [1, 0.13, 0.54]],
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
  assert.throws(() => exportTo(next, { ...run, request: { capability: { model: { frames: 192 } } } }), /frame count mismatch/)
  assert.throws(() => exportTo(next, { ...run, request: { capability: { model: { frames: 124 }, program: { motion_frames: [60, 64] } } } }), /capability motion_frames/)
  assert.throws(() => exportTo(next, { ...run, request: { capability: { model: { frames: 124 }, program: { motion_frames: [122, 125] } } }, motion: { ...motion, frames: [122, 125] } }, { ...measured, motion_frames: [122, 125] }), /window/)
  assert.throws(() => exportTo(next, { ...run, motion: { ...motion, target: motion.target.toReversed() } }), /path/)

  // Require strict measurement binding (sha256, source_sha256, motion_frames).
  const withoutSha = { ...measured }; delete withoutSha.sha256
  const withoutSourceSha = { ...measured }; delete withoutSourceSha.source_sha256
  const withoutMotionFrames = { ...measured }; delete withoutMotionFrames.motion_frames
  for (const invalid of [
    withoutSha,
    withoutSourceSha,
    withoutMotionFrames,
    { ...measured, sha256: run.source_sha256 },
    { ...measured, source_sha256: run.sha256 },
    { ...measured, motion_frames: [60, 63] },
    { ...measured, fps: 30 },
    { ...measured, frames: 123 },
    { ...measured, observed: [] },
    { ...measured, observed: [[0.2, 0.3], [0.1, 2], [0.1, 0.4]] },
    { ...measured, mean_error_px: 0 },
  ]) {
    assert.throws(() => exportTo(next, run, invalid), /Inconsistent|measured centers/)
  }

  for (const [size, rate, frames] of [['64x48', 30, 124], ['64x48', 24, 123], ['80x48', 24, 124], ['64x48', 24, 192]]) {
    const file = join(root, `${size}-${rate}-${frames}.mp4`)
    clip(file, 'black', 'white', size, rate, frames)
    const fileSha = hash(file)
    assert.throws(
      () => exportTo(next, { ...run, source_sha256: fileSha }, { ...measured, source_sha256: fileSha }, file),
      /valid H3|dimensions|frame count/,
    )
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

function probeMedia(file) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_entries',
    'format=duration:stream=codec_type,codec_name,sample_rate,channels,channel_layout,nb_frames', file],
  { encoding: 'utf8' }))
}

function toneMagnitude(file, freq, rate) {
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:a:0',
    '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'])
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
  const start = Math.floor(rate / 2)
  assert(samples.length >= start + rate, 'Expected at least 1.5 s of decoded audio')
  let re = 0, im = 0
  for (let i = 0; i < rate; i++) {
    const angle = (2 * Math.PI * freq * i) / rate
    const s = samples[start + i]
    re += s * Math.cos(angle)
    im += s * Math.sin(angle)
  }
  return Math.hypot(re, im) / rate
}

function muxAudio(video, out, { freq, rate, duration = 124 / 24, codec = 'aac', audioFirst = false }) {
  const map = audioFirst ? ['-map', '1:a:0', '-map', '0:v:0'] : ['-map', '0:v:0', '-map', '1:a:0']
  execFileSync('ffmpeg', ['-v', 'error', '-i', video, '-f', 'lavfi',
    '-i', `sine=f=${freq}:r=${rate}:d=${duration}`, '-af', 'pan=stereo|c0=c0|c1=c0',
    ...map, '-c:v', 'copy', '-c:a', codec, out])
}

test('motion review supports variable H3 durations (192 and 243 frames) with synchronized audio', t => {
  const root = mkdtempSync(join(tmpdir(), 'LSP 变长复核 '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const count of [192, 243]) {
    const src = join(root, `source-${count}.mp4`)
    const resSilent = join(root, `result-silent-${count}.mp4`)
    const resAudio = join(root, `result-${count}.mp4`)
    clip(src, 'red', 'lime', '64x48', 24, count)
    clip(resSilent, 'blue', 'yellow', '64x48', 24, count)
    muxAudio(resSilent, resAudio, { freq: 880, rate: 32000, duration: count / 24 + 0.5 })
    const runDir = join(root, `run-${count}`)
    const dest = join(root, `project-${count}`)
    mkdirSync(runDir)
    const video = join(runDir, 'video.mp4')
    writeFileSync(video, readFileSync(resAudio))
    const start = count - 10
    const stop = count - 7
    const motion = {
      frames: [start, stop],
      source: [[0, 0.4, 0.2], [0.5, 0.5, 0.3], [1, 0.6, 0.4]],
      target: [[0, 0.3, 0.2], [0.5, 0.2, 0.4], [1, 0.1, 0.5]],
    }
    const sourceSha = hash(src)
    const resultSha = hash(video)
    writeFileSync(join(runDir, 'run.json'), JSON.stringify({
      motion,
      media: 'video.mp4',
      fps: 24,
      source_sha256: sourceSha,
      sha256: resultSha,
      request: { capability: { model: { frames: count }, program: { motion_frames: [start, stop] } } },
    }))
    writeFileSync(join(runDir, 'measurements.json'), JSON.stringify({
      frames: count,
      fps: 24,
      sha256: resultSha,
      source_sha256: sourceSha,
      motion_frames: [start, stop],
      observed: [[0.31, 0.21], [0.22, 0.42], [0.13, 0.54]],
    }))
    execFileSync(process.execPath, ['scripts/motion-review.mjs', src, runDir, dest], { stdio: 'pipe' })
    const info = probeMedia(join(dest, 'pair.mp4'))
    assert.equal(info.streams[0].nb_frames, String(count))
    assert.equal(info.streams[1].codec_name, 'aac')
    assert.ok(Math.abs(Number(info.format.duration) - count / 24) < 0.03)
    const reviewJson = read(join(dest, 'lsp-review.json'))
    assert.equal(reviewJson.frameCount, count)
    assert.equal(reviewJson.fps, 24)
    assert.deepEqual(reviewJson.frames, [start, stop])
  }
})

test('motion review keeps a single primary soundtrack and rejects invalid audio tracks', t => {
  const root = mkdtempSync(join(tmpdir(), 'LSP 音频复核 '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const silentSource = join(root, 'source-silent.mp4')
  const silentResult = join(root, 'result-silent.mp4')
  clip(silentSource, 'red', 'lime')
  clip(silentResult, 'blue', 'yellow')

  const source44k = join(root, 'source-44k.mp4')
  const result32k = join(root, 'result-32k.mp4')
  const resultFlac = join(root, 'result-flac.mp4')
  muxAudio(silentSource, source44k, { freq: 440, rate: 44100 })
  muxAudio(silentResult, result32k, { freq: 1000, rate: 32000 })
  muxAudio(silentResult, resultFlac, { freq: 880, rate: 32000, duration: 6, codec: 'flac', audioFirst: true })

  const motion = {
    frames: [61, 64],
    source: [[0, 0.4, 0.2], [0.5, 0.5, 0.3], [1, 0.6, 0.4]],
    target: [[0, 0.3, 0.2], [0.5, 0.2, 0.4], [1, 0.1, 0.5]],
  }

  function exportPair(name, src, res) {
    const runDir = join(root, 'run-' + name)
    const dest = join(root, 'project-' + name)
    mkdirSync(runDir)
    const video = join(runDir, 'video.mp4')
    writeFileSync(video, readFileSync(res))
    const sourceSha = hash(src)
    const resultSha = hash(video)
    writeFileSync(join(runDir, 'run.json'), JSON.stringify({
      motion, media: 'video.mp4', fps: 24, source_sha256: sourceSha, sha256: resultSha,
    }))
    writeFileSync(join(runDir, 'measurements.json'), JSON.stringify({
      frames: 124,
      fps: 24,
      sha256: resultSha,
      source_sha256: sourceSha,
      motion_frames: motion.frames,
      observed: [[0.31, 0.21], [0.22, 0.42], [0.13, 0.54]],
    }))
    execFileSync(process.execPath, ['scripts/motion-review.mjs', src, runDir, dest], { stdio: 'pipe' })
    return { dest, pair: join(dest, 'pair.mp4'), html: readFileSync(join(dest, 'film.html'), 'utf8') }
  }

  // 1. Result has 32 kHz stereo AAC + source has 44.1 kHz AAC -> result's 32 kHz audio wins (not mixed, not source).
  const both = exportPair('result-wins', source44k, result32k)
  assert.doesNotMatch(both.html, /\bmuted\b/)
  const bothInfo = probeMedia(both.pair)
  assert.deepEqual(bothInfo.streams.map(s => s.codec_type), ['video', 'audio'])
  assert.equal(bothInfo.streams[0].nb_frames, '124')
  assert.equal(bothInfo.streams[1].codec_name, 'aac')
  assert.equal(bothInfo.streams[1].sample_rate, '32000')
  assert.equal(bothInfo.streams[1].channels, 2)
  assert.equal(bothInfo.streams[1].channel_layout, 'stereo')
  assert.ok(Math.abs(Number(bothInfo.format.duration) - 124 / 24) < 0.02)
  assert.ok(toneMagnitude(both.pair, 1000, 32000) > 0.04)
  assert.ok(toneMagnitude(both.pair, 440, 32000) < 0.005)

  // 2. Result is silent + source has 44.1 kHz AAC -> falls back to source audio.
  const fallback = exportPair('source-fallback', source44k, silentResult)
  assert.doesNotMatch(fallback.html, /\bmuted\b/)
  const fallbackInfo = probeMedia(fallback.pair)
  assert.deepEqual(fallbackInfo.streams.map(s => s.codec_type), ['video', 'audio'])
  assert.equal(fallbackInfo.streams[0].nb_frames, '124')
  assert.equal(fallbackInfo.streams[1].codec_name, 'aac')
  assert.equal(fallbackInfo.streams[1].sample_rate, '44100')
  assert.equal(fallbackInfo.streams[1].channels, 2)
  assert.ok(toneMagnitude(fallback.pair, 440, 44100) > 0.04)
  assert.ok(toneMagnitude(fallback.pair, 1000, 44100) < 0.005)

  // 3. Both silent -> video only, and HTML still has no forced muted attribute.
  const silent = exportPair('both-silent', silentSource, silentResult)
  assert.doesNotMatch(silent.html, /\bmuted\b/)
  const silentInfo = probeMedia(silent.pair)
  assert.deepEqual(silentInfo.streams.map(s => s.codec_type), ['video'])
  assert.equal(silentInfo.streams[0].nb_frames, '124')

  // 4. Non-AAC (6 s audio-first 32 kHz stereo FLAC) transcodes cleanly to AAC and aligns duration to 124/24 s.
  const transcoded = exportPair('flac-transcode', source44k, resultFlac)
  assert.doesNotMatch(transcoded.html, /\bmuted\b/)
  const transcodedInfo = probeMedia(transcoded.pair)
  assert.deepEqual(transcodedInfo.streams.map(s => s.codec_type), ['video', 'audio'])
  assert.equal(transcodedInfo.streams[0].nb_frames, '124')
  assert.equal(transcodedInfo.streams[1].codec_name, 'aac')
  assert.equal(transcodedInfo.streams[1].sample_rate, '32000')
  assert.equal(transcodedInfo.streams[1].channels, 2)
  assert.ok(Math.abs(Number(transcodedInfo.format.duration) - 124 / 24) < 0.02)
  assert.ok(toneMagnitude(transcoded.pair, 880, 32000) > 0.04)
  assert.ok(toneMagnitude(transcoded.pair, 440, 32000) < 0.005)

  // 5. Reject >1 audio track and unrecognized audio codec before creating the output project.
  const multiAudio = join(root, 'multi-audio.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-i', result32k, '-map', '0', '-map', '0:a', '-c', 'copy', multiAudio])
  assert.throws(() => exportPair('reject-multi', silentSource, multiAudio), /音轨/)
  assert.equal(existsSync(join(root, 'project-reject-multi')), false)

  const bogusCodec = join(root, 'bogus-codec.mp4')
  const rawFlac = Buffer.from(readFileSync(resultFlac))
  const tagAt = rawFlac.indexOf(Buffer.from('fLaC'))
  assert.notEqual(tagAt, -1)
  rawFlac.write('xxxx', tagAt, 'ascii')
  writeFileSync(bogusCodec, rawFlac)
  assert.throws(() => exportPair('reject-codec', bogusCodec, silentResult), /音轨/)
  assert.equal(existsSync(join(root, 'project-reject-codec')), false)
})
