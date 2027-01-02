export const H3_FPS = 24
export const H3_MIN_FRAMES = 124
export const H3_MAX_FRAMES = 345
export const H3_FRAME_STEP = 17
export const H3_FRAME_OFFSET = 5
const COORD_LIMIT = 10_000

export type Waypoint = readonly [number, number, number]
export type FrameRange = readonly [number, number]
export type Framing = 'strict' | 'clip'
export type Point2D = { x: number, y: number }
export type Guide = {
  path: Waypoint[]
  observed?: Waypoint[]
  source?: Waypoint[]
  media?: string
  frames: FrameRange
  frameCount: number
  fps: number
  framing: Framing
}

export function isValidH3Frames(frames: unknown): frames is number {
  return (
    typeof frames === 'number' &&
    Number.isInteger(frames) &&
    frames >= H3_MIN_FRAMES &&
    frames <= H3_MAX_FRAMES &&
    (frames - H3_FRAME_OFFSET) % H3_FRAME_STEP === 0
  )
}

function inferFrameCount(length: number) {
  if (length <= H3_MIN_FRAMES) return H3_MIN_FRAMES
  const delta = ((H3_FRAME_OFFSET - length) % H3_FRAME_STEP + H3_FRAME_STEP) % H3_FRAME_STEP
  return Math.min(H3_MAX_FRAMES, length + delta)
}

// A project can be edited without going through the SDK validator.
export function readPath(value: unknown, maxPoints = H3_MAX_FRAMES): Waypoint[] | null {
  if (!value || typeof value !== 'object') return null
  const row = value as { path?: unknown, framing?: unknown }
  if (row.framing !== undefined && row.framing !== 'strict' && row.framing !== 'clip') return null
  const clip = row.framing === 'clip'
  const path = row.path
  if (!Array.isArray(path) || path.length < 2 || path.length > maxPoints) return null
  let previous = -1
  for (const point of path) {
    if (!Array.isArray(point) || point.length !== 3) return null
    const [t, x, y] = point
    if (
      !Number.isFinite(t) || t < 0 || t > 1 || t <= previous ||
      !Number.isFinite(x) || !Number.isFinite(y) ||
      (clip ? Math.abs(x) > COORD_LIMIT || Math.abs(y) > COORD_LIMIT : x < 0 || x > 1 || y < 0 || y > 1)
    ) return null
    previous = t
  }
  return path[0][0] === 0 && previous === 1 ? path : null
}

export function readGuide(value: unknown, review: boolean): Guide | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (row.framing !== undefined && row.framing !== 'strict' && row.framing !== 'clip') return null
  const framing: Framing = row.framing === 'clip' ? 'clip' : 'strict'
  if (row.fps !== undefined && row.fps !== H3_FPS) return null
  const fps = H3_FPS
  if (row.frameCount !== undefined && !isValidH3Frames(row.frameCount)) return null
  if (!review) {
    const maxPoints = row.frameCount !== undefined ? row.frameCount : H3_MAX_FRAMES
    const path = readPath(row, maxPoints)
    if (!path) return null
    const frameCount = row.frameCount !== undefined ? row.frameCount : inferFrameCount(path.length)
    return { path, frames: [0, frameCount], frameCount, fps, framing }
  }
  const { frames, media } = row
  const frameCount = row.frameCount !== undefined ? row.frameCount : H3_MIN_FRAMES
  if (typeof media !== 'string' || !media || !Array.isArray(frames) || frames.length !== 2 ||
      !frames.every(Number.isInteger) || frames[0] < 0 || frames[1] > frameCount || frames[1] - frames[0] < 2) return null
  const windowLen = frames[1] - frames[0]
  const source = readPath({ path: row.source }, windowLen)
  const path = readPath({ path: row.target, framing }, windowLen)
  const observed = readPath({ path: row.observed }, windowLen)
  if (!source || !path || !observed || [source, path, observed].some(series => series.length !== windowLen)) return null
  return { media, frames: [frames[0], frames[1]], frameCount, fps, framing, source, path, observed }
}

// Match OpenFilm's nearest frame and the SDK's piecewise linear center(path, t).
export function guidePosition(
  path: readonly Waypoint[],
  sourceMs: number,
  reverse = false,
  [start, stop]: FrameRange = [0, H3_MIN_FRAMES],
  frameCount = Math.max(H3_MIN_FRAMES, stop),
  fps = H3_FPS,
) {
  const tick = sourceMs * fps / 1000
  if (!Number.isFinite(tick) || (reverse ? tick <= 0 || tick > frameCount : tick < 0 || tick >= frameCount)) return null
  const frame = Math.max(0, Math.min(frameCount - 1, Math.round(tick) - (reverse ? 1 : 0)))
  if (frame < start || frame >= stop) return null
  const t = (frame - start) / (stop - 1 - start)
  const i = path.findIndex((p, idx) => idx > 0 && p[0] >= t)
  if (i <= 0) return null
  const [a, x, y] = path[i - 1]!
  const [b, u, v] = path[i]!
  const w = (t - a) / (b - a)
  const px = x + w * (u - x)
  const py = y + w * (v - y)
  return { frame, x: px, y: py, offscreen: px < 0 || px > 1 || py < 0 || py > 1 }
}

// Liang-Barsky clip of a normalized segment to [0, 1] x [0, 1] for framing="clip" overlays.
export function clipSegmentToUnit(a: Point2D, b: Point2D): [Point2D, Point2D] | null {
  const dx = b.x - a.x, dy = b.y - a.y
  let t0 = 0, t1 = 1
  for (const [p, q] of [[-dx, a.x], [dx, 1 - a.x], [-dy, a.y], [dy, 1 - a.y]] as const) {
    if (p === 0) {
      if (q < 0) return null
    } else {
      const r = q / p
      if (p < 0) {
        if (r > t1) return null
        if (r > t0) t0 = r
      } else {
        if (r < t0) return null
        if (r < t1) t1 = r
      }
    }
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ]
}

export function visibleRuns(path: readonly Waypoint[]): Point2D[][] {
  const runs: Point2D[][] = []
  let current: Point2D[] | null = null
  for (let i = 1; i < path.length; i++) {
    const a = { x: path[i - 1]![1], y: path[i - 1]![2] }
    const b = { x: path[i]![1], y: path[i]![2] }
    const clipped = clipSegmentToUnit(a, b)
    if (!clipped) {
      current = null
      continue
    }
    const [p, q] = clipped
    const tail = current?.at(-1)
    if (tail && Math.hypot(tail.x - p.x, tail.y - p.y) < 1e-9) {
      current!.push(q)
    } else {
      current = [p, q]
      runs.push(current)
    }
  }
  return runs
}

export function clampUnit(x: number, y: number): Point2D {
  return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
}

// Space arrows by distance so repeated frames never change their direction.
export function arrows(points: readonly Point2D[], radius: number) {
  if (points.length < 2) return []
  const distance = [0]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!
    distance.push(distance[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y))
  }
  const length = distance.at(-1)!
  if (length < radius * 3) return []
  function at(t: number) {
    const i = distance.findIndex(s => s >= t * length)
    const f = (t * length - distance[i - 1]!) / (distance[i]! - distance[i - 1]!)
    const a = points[i - 1]!, b = points[i]!
    return { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) }
  }
  return (length > radius * 9 ? [.29, .73] : [.5]).map(t => {
    const a = at(t - .06), b = at(t + .06)
    return { ...at(t), angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI }
  })
}

type Clip = { kind: string, clipId?: string, off?: boolean, disabled?: boolean }

export function guideClip<T extends Clip>(blocks: readonly T[], selection: readonly T[]) {
  // A path belongs to one source. Never guess between clips in a montage.
  const choices = selection.length ? selection : blocks.filter(b => b.kind === 'video' && !b.off && !b.disabled)
  const only = choices.length === 1 ? choices[0] : null
  return only?.clipId && only.kind === 'video' && !only.off && !only.disabled ? only : null
}
