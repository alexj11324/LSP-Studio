import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { changes, localEdit, shortcut, timecode } from '../apps/studio/src/logic.ts'
import { videoResponse } from '../apps/studio/desktop/video.mjs'
import { sample } from '../apps/studio/desktop/bridge.mjs'

const project = { frameCount: 124 }

test('timecodes, transport shortcuts and boundaries use zero-based frames', () => {
  assert.equal(timecode(62, 24), '00:00:02:14')
  assert.equal(timecode(124, 24), '00:00:05:04')
  assert.equal(shortcut('跳到第 0 帧', project).frame, 0)
  assert.equal(shortcut('第 123 帧', project).frame, 123)
  assert.throws(() => shortcut('第 124 帧', project))
  assert.equal(shortcut('不要跳到第 5 帧', project), undefined)
  assert.equal(shortcut('播放', project).action, 'play')
  assert.equal(shortcut('暂停', project).action, 'pause')
  assert.throws(() => sample('../secret'))
})

test('changes are proposals, preserve other regions and reject ambiguous edits', () => {
  const inputs = {
    regions: [
      { name: 'eastern sky', box: [0.6, 0, 1, 0.4], noise: 0.97 },
      { name: 'western sky', box: [0, 0, 0.4, 0.4], noise: 0.98 },
    ],
  }
  const plan = localEdit('把西侧天空的噪声强度改为 0.82', inputs)
  assert.deepEqual(changes(inputs, plan.inputs), [{ label: '西侧天空', from: '0.98', to: '0.82' }])
  assert.equal(plan.inputs.regions[0].noise, 0.97)
  assert.equal(inputs.regions[1].noise, 0.98)
  assert.throws(() => localEdit('左右各改到 0.4', inputs))
  assert.throws(() => localEdit('不要把西侧天空的噪声强度改为 0.5', inputs))
})

test('seekable previews return exact byte intervals and reject bad ranges', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'lsp-range-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'video.mp4')
  await writeFile(file, '0123456789')
  const get = (range, method = 'GET') =>
    videoResponse(
      file,
      new Request('lsp://studio/media/clip.mp4', { method, headers: range ? { Range: range } : {} }),
    )
  const whole = await get()
  assert.equal(whole.status, 200)
  assert.equal(whole.headers.get('content-length'), '10')
  assert.equal(await whole.text(), '0123456789')
  for (const [range, want, interval] of [
    ['2-4', '234', '2-4'],
    ['8-', '89', '8-9'],
    ['-4', '6789', '6-9'],
    ['6-21', '6789', '6-9'],
  ]) {
    const r = await get('bytes=' + range)
    assert.equal(r.status, 206)
    assert.equal(r.headers.get('content-range'), 'bytes ' + interval + '/10')
    assert.equal(await r.text(), want)
  }
  for (const range of ['bytes=-', 'bytes=5-1', 'bytes=0-1,2-3', 'bytes=10-', 'bytes=-0', 'bytes=abc']) {
    assert.equal((await get(range)).status, 416)
  }
  assert.equal((await get(null, 'HEAD')).body, null)
  assert.equal(await readFile(file, 'utf8'), '0123456789')
})

test('a per-turn undo preserves independent edits, and never partly overwrites a conflicting change', async () => {
  const { revertTurn } = await import('../apps/studio/src/logic.ts')
  const before = {
    prompt: 'initial',
    regions: [
      { name: 'west', noise: 0.98 },
      { name: 'east', noise: 0.97 },
    ],
  }
  const after = {
    prompt: 'new',
    regions: [
      { name: 'west', noise: 0.82 },
      { name: 'east', noise: 0.97 },
    ],
  }
  const current = {
    prompt: 'new',
    regions: [
      { name: 'west', noise: 0.82 },
      { name: 'east', noise: 0.68 },
    ],
  }
  const edit = { before, after }
  assert.deepEqual(revertTurn(edit, current), {
    prompt: 'initial',
    regions: [
      { name: 'west', noise: 0.98 },
      { name: 'east', noise: 0.68 },
    ],
  })
  current.regions[0].noise = 0.41
  assert.equal(revertTurn(edit, current), null)
  assert.equal(current.prompt, 'new')
  assert.equal(after.regions[0].noise, 0.82)
})
