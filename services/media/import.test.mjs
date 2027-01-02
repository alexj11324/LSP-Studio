import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {H3_FPS, H3_MAX_FRAMES, H3_MIN_FRAMES, isValidH3Frames, isValidH3Size} from './h3-contract.mjs'
import {audioCodec, comparisonOptions, importPair} from './import.mjs'

function clip(path, color, frames = 124, size = '1344x768') {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=${size}:r=24`,
    '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'ultrafast', path])
}

function probe(path) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_entries',
    'stream=width,height,nb_frames,avg_frame_rate', path])).streams[0]
}

test('H3 contract helper accepts exact native sizes and 17*n+5 frame counts in 124..345', () => {
  assert.equal(H3_FPS, 24)
  assert.equal(H3_MIN_FRAMES, 124)
  assert.equal(H3_MAX_FRAMES, 345)
  for (const valid of [124, 141, 158, 175, 192, 209, 226, 243, 260, 277, 294, 311, 328, 345]) {
    assert.equal(isValidH3Frames(valid), true)
  }
  for (const invalid of [0, 123, 125, 130, 191, 244, 344, 346, 124.5, NaN, '124']) {
    assert.equal(isValidH3Frames(invalid), false)
  }
  assert.equal(isValidH3Size(384, 256), true)
  assert.equal(isValidH3Size(1344, 768), true)
  assert.equal(isValidH3Size(1280, 720), false)
  assert.equal(isValidH3Size(64, 48), false)
  assert.throws(() => comparisonOptions(undefined, undefined, {frames: 130, fps: 24}), /17n\+5/)
  assert.throws(() => comparisonOptions(undefined, undefined, {frames: 124, fps: 30}), /17n\+5/)
})

test('local H3 pairs stay synchronized across 124/192/243 frames and both H3 resolutions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'Studio 导入 '))
  t.after(() => rm(root, {recursive: true, force: true}))
  const source = join(root, 'before red.mp4')
  const result = join(root, 'after blue.mp4')
  const directory = join(root, 'preview')
  clip(source, 'red')
  clip(result, 'blue')
  const originals = [await readFile(source), await readFile(result)]
  await mkdir(directory)
  await importPair({source, result, directory})
  const comparison = join(directory, 'comparison.mp4')
  assert.deepEqual(probe(comparison), {width: 2688, height: 768, avg_frame_rate: '24/1', nb_frames: '124'})
  const pixels = execFileSync('ffmpeg', ['-v', 'error', '-i', comparison, '-vf', 'crop=2688:2',
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  assert.ok(pixels[0] > 240 && pixels[2] < 10 && pixels.at(-3) < 10 && pixels.at(-1) > 240)
  for (const name of ['before.jpg', 'after.jpg']) {
    const {width, height} = probe(join(directory, name))
    assert.deepEqual([width, height], [2240, 64])
  }

  // Variable native H3 durations (192 frames @ 384x256, 243 frames @ 384x256) with synchronized audio.
  for (const count of [192, 243]) {
    const srcVar = join(root, `before-${count}.mp4`)
    const resVar = join(root, `after-${count}.mp4`)
    const resAudio = join(root, `after-audio-${count}.mp4`)
    clip(srcVar, 'red', count, '384x256')
    clip(resVar, 'blue', count, '384x256')
    execFileSync('ffmpeg', ['-v', 'error', '-i', resVar, '-f', 'lavfi',
      '-i', `sine=f=440:r=32000:d=${(count / 24 + 1).toFixed(3)}`,
      '-af', 'pan=stereo|c0=c0|c1=c0', '-c:v', 'copy', '-c:a', 'aac', resAudio])
    const varDir = join(root, `preview-${count}`)
    await importPair({source: srcVar, result: resAudio, directory: varDir})
    const outFile = join(varDir, 'comparison.mp4')
    const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json',
      '-show_entries', 'format=duration:stream=codec_type,width,height,nb_frames,avg_frame_rate,sample_rate', outFile]))
    assert.equal(info.streams.length, 2)
    assert.deepEqual(info.streams[0], {
      codec_type: 'video', width: 768, height: 256, avg_frame_rate: '24/1', nb_frames: String(count),
    })
    assert.equal(info.streams[1].codec_type, 'audio')
    assert.equal(info.streams[1].sample_rate, '32000')
    assert.ok(Math.abs(Number(info.format.duration) - count / 24) < 0.03)
    for (const name of ['before.jpg', 'after.jpg']) {
      const {width, height} = probe(join(varDir, name))
      assert.deepEqual([width, height], [2240, 64])
    }
  }

  const short = join(root, 'short.mp4')
  const audio = join(root, 'audio.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-i', source, '-f', 'lavfi', '-i', 'anullsrc',
    '-shortest', '-c:v', 'copy', '-c:a', 'aac', audio])
  const scored = join(root, 'result with audio.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-i', result, '-f', 'lavfi', '-i', 'sine=r=48000:d=1',
    '-map', '1:a:0', '-map', '0:v:0', '-c:v', 'copy', '-c:a', 'aac', scored])
  for (const [before, after, rate] of [[audio, result, '44100'], [audio, scored, '48000']]) {
    const dir = join(root, 'preview ' + rate)
    await importPair({source: before, result: after, directory: dir})
    const file = join(dir, 'comparison.mp4')
    const {streams} = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json',
      '-show_entries', 'stream=codec_type,sample_rate,nb_frames', file]))
    assert.deepEqual(streams.map(s => s.codec_type), ['video', 'audio'])
    assert.equal(streams[0].nb_frames, '124')
    assert.equal(streams[1].sample_rate, rate)
  }

  // Reject symlinks, mismatched dimensions/frame counts, invalid audio channels/start PTS, extra tracks, bad lengths.
  const link = join(root, 'symlink.mp4')
  await symlink(result, link)
  const small124 = join(root, 'small-124.mp4')
  clip(small124, 'blue', 124, '384x256')
  const delayedAudio = join(root, 'delayed-audio.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-i', result, '-itsoffset', '1.0', '-f', 'lavfi',
    '-i', 'sine=f=440:r=44100:d=3', '-c:v', 'copy', '-c:a', 'aac', delayedAudio])
  const surroundAudio = join(root, 'surround-audio.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-i', result, '-f', 'lavfi',
    '-i', 'anullsrc=channel_layout=5.1:sample_rate=44100', '-shortest', '-c:v', 'copy', '-c:a', 'aac', surroundAudio])
  const extra = join(root, 'extra track.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-i', audio, '-map', '0', '-map', '0:a', '-c', 'copy', extra])
  const playlist = join(root, 'playlist.mp4')
  clip(short, 'white', 123)
  await writeFile(playlist, '#EXTM3U\n#EXTINF:1,\nbefore red.mp4\n')

  const next = join(root, 'new preview')
  const files = (await readdir(root)).sort()
  await assert.rejects(audioCodec(link), /17n\+5/)
  await assert.rejects(importPair({source, result: link, directory: next}), /17n\+5/)
  await assert.rejects(importPair({source, result: small124, directory: next}), /分辨率和帧数必须完全一致/)
  await assert.rejects(importPair({source: small124, result: join(root, 'after-192.mp4'), directory: next}), /分辨率和帧数必须完全一致/)
  await assert.rejects(importPair({source, result: delayedAudio, directory: next}), /音轨/)
  await assert.rejects(importPair({source, result: surroundAudio, directory: next}), /音轨/)
  await assert.rejects(importPair({source, result: extra, directory: next}), /音轨/)
  for (const invalid of [short, playlist, 'https://example.invalid/video.mp4']) {
    await assert.rejects(importPair({source, result: invalid, directory: next}), /17n\+5/)
  }
  await assert.rejects(importPair({source, result, directory: next, signal: AbortSignal.timeout(50)}),
    {name: 'AbortError', message: '导入已取消。'})
  assert.deepEqual((await readdir(root)).sort(), files)
  assert.deepEqual([await readFile(source), await readFile(result)], originals)
})
