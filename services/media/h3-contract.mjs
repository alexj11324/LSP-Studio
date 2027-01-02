export const H3_FPS = 24
export const H3_MIN_FRAMES = 124
export const H3_MAX_FRAMES = 345
export const H3_FRAME_STEP = 17
export const H3_FRAME_OFFSET = 5

export const H3_SIZES = Object.freeze([
  Object.freeze([384, 256]),
  Object.freeze([1344, 768]),
])

export function isValidH3Frames(frames) {
  return (
    Number.isInteger(frames) &&
    frames >= H3_MIN_FRAMES &&
    frames <= H3_MAX_FRAMES &&
    (frames - H3_FRAME_OFFSET) % H3_FRAME_STEP === 0
  )
}

export function isValidH3Size(width, height) {
  return H3_SIZES.some(([w, h]) => width === w && height === h)
}
