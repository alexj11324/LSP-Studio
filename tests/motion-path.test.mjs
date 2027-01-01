import assert from 'node:assert/strict'
import test from 'node:test'
import { arrows, guideClip, guidePosition, readGuide, readPath } from '../apps/openfilm/motion-path.ts'

const path = [[0, 0.8, 0.6], [72 / 123, 0.2, 0.1], [1, 0.4, 0.7]]

test('the preview follows the source clock and includes the exact 3 s turn', () => {
  assert.deepEqual(readPath({ path }), path)
  assert.equal(guidePosition(path, 0).x, 0.8)
  assert.equal(guidePosition(path, 1500).x, 0.5)
  const hit = guidePosition(path, 3000)
  assert.equal(hit.frame, 72)
  assert.ok(Math.hypot(hit.x - 0.2, hit.y - 0.1) < 1e-12)
  for (const f of [71, 73]) assert.ok(guidePosition(path, f * 1000 / 24).x > hit.x)
  assert.equal(guidePosition(path, 124 * 1000 / 24, true).frame, 123)
  assert.equal(guidePosition(path, 124 * 1000 / 24), null)
  assert.equal(guidePosition(path, -1), null)
  for (const bad of [[], null, [[0, 1, 1]], [[0, 0, 0], [1, null, 0]], [...path, path.at(-1)],
    [[0, 1, 2], [1, 1, 1]], [[0, 0, 0], [1, 0, NaN]], Array(125).fill(path[0])]) {
    assert.equal(readPath({ path: bad }), null)
  }
})

test('an ambiguous timeline requires a single selected video', () => {
  const a = { kind: 'video', clipId: 'a' }, b = { kind: 'video', clipId: 'b' }
  const music = { kind: 'music', clipId: 'score' }
  assert.equal(guideClip([a, music], []), a)
  assert.equal(guideClip([a, b], []), null)
  assert.equal(guideClip([a, b], [b]), b)
  assert.equal(guideClip([a], [music]), null)
  assert.equal(guideClip([a], [{ ...a, off: true }]), null)
})

test('a comparison keeps measured positions separate from the plan and respects its edit window', () => {
  const source = [[0, .52, .2], [1, .28, .7]]
  const target = [[0, .52, .2], [1, .7, .1]]
  const observed = [[0, .51, .2], [1, .69, .1]]
  const pair = { media: 'pair.mp4', frames: [71, 73], source, target, observed }
  const clip = readGuide(pair, true)
  assert.equal(guidePosition(clip.path, 3000, false, clip.frames).x, .7)
  assert.equal(guidePosition(clip.observed, 3000, false, clip.frames).x, .69)
  assert.equal(guidePosition(clip.source, 3000, false, clip.frames).x, .28)
  for (const tick of [70, 73]) assert.equal(guidePosition(clip.source, tick * 1000 / 24, false, clip.frames), null)
  for (const invalid of [{ observed: null }, { target: source.slice(1) }, { frames: [2, 1] }, { frames: [71, 74] }, { media: 15 }]) {
    assert.equal(readGuide({ ...pair, ...invalid }, true), null)
  }
  assert.equal(readGuide(pair, false), null)
  assert.equal(readGuide({ path }, false).source, undefined)
})

test('direction arrows follow travel across held frames and disappear at rest', () => {
  const a = { x: 20, y: 15 }, b = { x: 2, y: 15 }
  assert.deepEqual(arrows([a, a], 1), [])
  assert.deepEqual(arrows([a, a, b, b], 1).map(v => v.angle), [180, 180])
  assert.equal(guidePosition(path, 833).frame, 20)
})
