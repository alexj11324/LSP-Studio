import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {importPair} from './import.mjs'

function clip(path, color, frames = 124) {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=1344x768:r=24`,
    '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'ultrafast', path])
}

function probe(path) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_entries',
    'stream=width,height,nb_frames,avg_frame_rate', path])).streams[0]
}

test('local H3 pairs stay synchronized and publish only complete previews', async t => {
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
  const extra = join(root, 'extra track.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-i', audio, '-map', '0', '-map', '0:a', '-c', 'copy', extra])
  const playlist = join(root, 'playlist.mp4')
  clip(short, 'white', 123)
  await writeFile(playlist, '#EXTM3U\n#EXTINF:1,\nbefore red.mp4\n')
  const next = join(root, 'new preview')
  const files = (await readdir(root)).sort()
  await assert.rejects(importPair({source, result: extra, directory: next}), /音轨/)
  for (const invalid of [short, playlist, 'https://example.invalid/video.mp4']) {
    await assert.rejects(importPair({source, result: invalid, directory: next}), /124 帧/)
  }
  await assert.rejects(importPair({source, result, directory: next, signal: AbortSignal.timeout(50)}),
    {name: 'AbortError', message: '导入已取消。'})
  assert.deepEqual((await readdir(root)).sort(), files)
  assert.deepEqual([await readFile(source), await readFile(result)], originals)
})
