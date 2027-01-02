import assert from 'node:assert/strict'
import test from 'node:test'
import {
  H3_FPS,
  H3_MAX_FRAMES,
  H3_MIN_FRAMES,
  arrows,
  clampUnit,
  clipSegmentToUnit,
  guideClip,
  guidePosition,
  isValidH3Frames,
  readGuide,
  readPath,
  visibleRuns,
} from '../apps/openfilm/motion-path.ts'
import * as contract from '../services/media/h3-contract.mjs'

const path = [[0, 0.8, 0.6], [72 / 123, 0.2, 0.1], [1, 0.4, 0.7]]

test('motion-path H3 constants and validator stay locked to h3-contract.mjs', () => {
  assert.equal(H3_FPS, contract.H3_FPS)
  assert.equal(H3_MIN_FRAMES, contract.H3_MIN_FRAMES)
  assert.equal(H3_MAX_FRAMES, contract.H3_MAX_FRAMES)
  for (let n = 0; n <= 400; n++) {
    assert.equal(isValidH3Frames(n), contract.isValidH3Frames(n), `frame ${n}`)
  }
})

test('the preview follows the source clock and includes the exact 3 s turn', () => {
  assert.deepEqual(readPath({ path }), path)
  assert.equal(guidePosition(path, 0).x, 0.8)
  assert.equal(guidePosition(path, 1500).x, 0.5)
  const hit = guidePosition(path, 3000)
  assert.equal(hit.frame, 72)
  assert.equal(hit.offscreen, false)
  assert.ok(Math.hypot(hit.x - 0.2, hit.y - 0.1) < 1e-12)
  for (const f of [71, 73]) assert.ok(guidePosition(path, f * 1000 / 24).x > hit.x)
  assert.equal(guidePosition(path, 124 * 1000 / 24, true).frame, 123)
  assert.equal(guidePosition(path, 124 * 1000 / 24), null)
  assert.equal(guidePosition(path, -1), null)
  const tooLong = Array.from({ length: 346 }, (_, i) => [i / 345, 0.5, 0.5])
  for (const bad of [[], null, [[0, 1, 1]], [[0, 0, 0], [1, null, 0]], [...path, path.at(-1)],
    [[0, 1, 2], [1, 1, 1]], [[0, 0, 0], [1, 0, NaN]], tooLong]) {
    assert.equal(readPath({ path: bad }), null)
  }
})

test('supports variable H3 durations (192, 243, 345) and backward-compatible 124-frame JSONs', () => {
  const dense192 = Array.from({ length: 192 }, (_, i) => [i / 191, i / 191, 0.5])
  const guide192 = readGuide({ path: dense192 }, false)
  assert.equal(guide192.frameCount, 192)
  assert.deepEqual(guide192.frames, [0, 192])
  const end192 = guidePosition(guide192.path, 191 * 1000 / 24, false, guide192.frames, guide192.frameCount, guide192.fps)
  assert.equal(end192.frame, 191)
  assert.equal(end192.x, 1)
  assert.equal(guidePosition(guide192.path, 192 * 1000 / 24, false, guide192.frames, guide192.frameCount, guide192.fps), null)

  // Review JSON with explicit frameCount=243 and motion window past frame 124.
  const source = [[0, 0.5, 0.2], [1, 0.3, 0.7]]
  const target = [[0, 0.5, 0.2], [1, 0.8, 0.1]]
  const observed = [[0, 0.49, 0.2], [1, 0.79, 0.1]]
  const longReview = readGuide({ media: 'pair.mp4', fps: 24, frameCount: 243, frames: [200, 202], source, target, observed }, true)
  assert.equal(longReview.frameCount, 243)
  assert.equal(longReview.fps, 24)
  const at201 = guidePosition(longReview.path, 201 * 1000 / 24, false, longReview.frames, longReview.frameCount, longReview.fps)
  assert.equal(at201.frame, 201)
  assert.equal(at201.x, 0.8)

  // Reject non-H3 frameCount values (e.g. 130, 346) or bad fps.
  assert.equal(readGuide({ path, frameCount: 130 }, false), null)
  assert.equal(readGuide({ path, frameCount: 346 }, false), null)
  assert.equal(readGuide({ path, fps: 30 }, false), null)
  assert.equal(readGuide({ media: 'pair.mp4', frameCount: 130, frames: [10, 12], source, target, observed }, true), null)
})

test('framing="clip" preserves offscreen waypoints and clips visible guide runs cleanly', () => {
  const clippedPath = [[0, 0.2, 0.5], [0.5, 1.4, 0.5], [1, 0.6, 0.5]]
  assert.equal(readGuide({ path: clippedPath }, false), null)
  assert.equal(readGuide({ path: clippedPath, framing: 'strict' }, false), null)
  assert.equal(readGuide({ path: clippedPath, framing: 'unknown' }, false), null)

  const guide = readGuide({ path: clippedPath, framing: 'clip' }, false)
  assert.ok(guide)
  assert.equal(guide.framing, 'clip')
  assert.deepEqual(guide.path, clippedPath)

  // Midpoint is offscreen (x > 1), flagged cleanly without returning null.
  const mid = guidePosition(guide.path, 62 * 1000 / 24, false, guide.frames, guide.frameCount, guide.fps)
  assert.ok(mid)
  assert.equal(mid.offscreen, true)
  assert.deepEqual(clampUnit(mid.x, mid.y), { x: 1, y: 0.5 })

  // Visible segments are clipped to [0, 1] x [0, 1] without losing re-entry.
  const runs = visibleRuns(clippedPath)
  assert.equal(runs.length, 1)
  assert.deepEqual(runs[0][0], { x: 0.2, y: 0.5 })
  assert.deepEqual(runs[0][1], { x: 1, y: 0.5 })
  assert.deepEqual(runs[0][2], { x: 0.6, y: 0.5 })

  // Segment completely outside the unit square returns null.
  assert.equal(clipSegmentToUnit({ x: 1.5, y: 0.5 }, { x: 2.5, y: 0.5 }), null)
  // Extreme offscreen coordinate still rejected beyond +/-10_000.
  assert.equal(readGuide({ path: [[0, 0.5, 0.5], [1, 10_001, 0.5]], framing: 'clip' }, false), null)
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
  assert.equal(clip.frameCount, 124)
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
  assert.deepEqual(arrows([], 1), [])
  assert.deepEqual(arrows([a], 1), [])
  assert.deepEqual(arrows([a, a], 1), [])
  assert.deepEqual(arrows([a, a, b, b], 1).map(v => v.angle), [180, 180])
  assert.equal(guidePosition(path, 833).frame, 20)
})
