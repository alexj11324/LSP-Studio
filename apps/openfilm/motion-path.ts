export type Waypoint = readonly [number, number, number]
export type FrameRange = readonly [number, number]
export type Guide = { path: Waypoint[], observed?: Waypoint[], source?: Waypoint[], media?: string, frames: FrameRange }

// A project can be edited without going through the SDK validator.
export function readPath(value: unknown): Waypoint[] | null {
  const path = (value as { path?: unknown } | null)?.path
  if (!Array.isArray(path) || path.length < 2 || path.length > 124) return null
  let previous = -1
  for (const point of path) {
    if (!Array.isArray(point) || point.length !== 3 ||
        !point.every(n => Number.isFinite(n) && n >= 0 && n <= 1) || point[0] <= previous) return null
    previous = point[0]
  }
  return path[0][0] === 0 && previous === 1 ? path : null
}

export function readGuide(value: unknown, review: boolean): Guide | null {
  if (!review) {
    const path = readPath(value)
    return path ? { path, frames: [0, 124] } : null
  }
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const { frames, media } = row
  if (typeof media !== 'string' || !media || !Array.isArray(frames) || frames.length !== 2 ||
      !frames.every(Number.isInteger) || frames[0] < 0 || frames[1] > 124 || frames[1] - frames[0] < 2) return null
  const [source, path, observed] = [row.source, row.target, row.observed].map(path => readPath({ path }))
  if (!source || !path || !observed || [source, path, observed].some(series => series.length !== frames[1] - frames[0])) return null
  return { media, frames: [frames[0], frames[1]], source, path, observed }
}

// Match OpenFilm's nearest frame and the SDK's piecewise linear center(path, t).
export function guidePosition(path: readonly Waypoint[], sourceMs: number, reverse = false, [start, stop]: FrameRange = [0, 124]) {
  const tick = sourceMs * 24 / 1000
  if (!Number.isFinite(tick) || (reverse ? tick <= 0 || tick > 124 : tick < 0 || tick >= 124)) return null
  const frame = Math.max(0, Math.min(123, Math.round(tick) - (reverse ? 1 : 0)))
  if (frame < start || frame >= stop) return null
  const t = (frame - start) / (stop - 1 - start)
  const i = path.findIndex((p, i) => i > 0 && p[0] >= t)
  const [a, x, y] = path[i - 1]!
  const [b, u, v] = path[i]!
  const w = (t - a) / (b - a)
  return { frame, x: x + w * (u - x), y: y + w * (v - y) }
}

// Space arrows by distance so repeated frames never change their direction.
export function arrows(points: readonly { x: number, y: number }[], radius: number) {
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
