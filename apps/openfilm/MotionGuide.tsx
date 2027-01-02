import { useEffect, useId, useMemo, useState, type RefObject } from 'react'
import { Route } from 'lucide-react'
import { filmClipKind, filmSrcIsStill, mediaButton, sourceMsAt, type Clip, type PreviewHandle, type TimelineBlock } from '@openfilm/film/page'
import { useLanguage } from 'openfilm/studio/react'
import { Tooltip } from 'openfilm/studio/ui'
import { usePlaybackTime, type PlaybackClock } from './LiveTime'
import { arrows, clampUnit, guideClip, guidePosition, readGuide, visibleRuns, type Guide, type Waypoint } from './motion-path'

type Video = Pick<TimelineBlock, 'kind' | 'clipId' | 'src' | 'startMs' | 'endMs' | 'speed' | 'reverse' | 'inMs' | 'curve' | 'off' | 'disabled'>

export function useMotionGuide(folder: string | null, stamp: number | undefined, reviewStamp: number | undefined, blocks: readonly Video[], selection: readonly Video[]) {
  const language = useLanguage()
  const [draft, setDraft] = useState<(Guide & { url: string }) | null>(null)
  const [hidden, setHidden] = useState(false)
  const review = reviewStamp != null
  const url = !folder ? null : review ? folder + 'lsp-review.json?v=' + reviewStamp
    : stamp != null ? folder + 'lsp-motion.json?v=' + stamp : null
  useEffect(() => {
    if (!url) { setDraft(null); return }
    const controller = new AbortController()
    const { signal } = controller
    void fetch(url, { signal, cache: 'no-store' }).then(async res => {
      if (!res.ok || Number(res.headers.get('content-length')) > 256000) return null
      const text = await res.text()
      return text.length <= 256000 ? readGuide(JSON.parse(text), review) : null
    }).then(data => {
      if (!signal.aborted) setDraft(data ? { url, ...data } : null)
    }).catch(() => { if (!signal.aborted) setDraft(null) })
    return () => controller.abort()
  }, [url, review])
  const chosen = guideClip(blocks, selection)
  const clip = draft && draft.url === url && chosen && (!draft.media || draft.media === chosen.src) ? chosen : null
  const zh = language.startsWith('zh')
  const label = review ? (zh ? '轨迹对比' : 'Compare trajectories') : (zh ? '目标轨迹' : 'Target trajectory')
  const button = clip ? (
    <Tooltip label={label}>
      <button type="button" data-lsp-toggle="" aria-label={label} aria-pressed={!hidden}
        className={mediaButton(!hidden, 18)} onMouseDown={e => e.preventDefault()} onClick={() => setHidden(v => !v)}>
        <Route size={16} color={hidden ? 'currentColor' : 'var(--accent)'} />
      </button>
    </Tooltip>
  ) : null
  return { button, guide: clip && draft && !hidden ? { clip, draft, label, zh } : null }
}

// Screening (Chat) exposes seconds. Cut (Studio) already exposes a source-aware timeline in ms.
export function useScreeningGuide(folder: string | null, stamp: number | undefined, reviewStamp: number | undefined,
  pictures: readonly { at: number, end: number, clip: Clip }[], time: PlaybackClock) {
  const clock = useMemo(() => ({ subscribe: time.subscribe, get: () => time.get() * 1000 }), [time])
  const clips = useMemo(() => pictures.filter(b => filmClipKind(b.clip) === 'video' && !filmSrcIsStill(b.clip.src))
    .map(({ clip, at, end }) => ({
      kind: 'video' as const, src: clip.src, clipId: clip.id, startMs: at * 1000, endMs: end * 1000,
      inMs: (clip.time?.[0] ?? 0) * 1000, reverse: clip.reverse, speed: clip.speed, curve: clip.speedCurve,
    })), [pictures])
  return { ...useMotionGuide(folder, stamp, reviewStamp, clips, []), clock }
}

type Placement = { x: number, y: number, w: number, h: number, lspFrame: number[] }
type Props = {
  guide: { draft: Guide, clip: Video, label: string, zh: boolean }
  preview: RefObject<PreviewHandle | null>
  clock: PlaybackClock
  stage: { w: number, h: number }
  timeMs: number
}

function inUnit(x: number, y: number) {
  return x >= 0 && x <= 1 && y >= 0 && y <= 1
}

function lineOnStage(box: Placement, path: Waypoint[], left: number, width: number, radius: number) {
  const matrix = new DOMMatrix(box.lspFrame)
  const xy = (x: number, y: number) => matrix.transformPoint({
    x: box.x + (left + x * width) * box.w, y: box.y + y * box.h,
  })
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => xy(x!, y!))
  const clipPolygon = corners.map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' ')
  const runs = visibleRuns(path).map(run => run.map(p => xy(p.x, p.y)))
  const lines = runs.map(run => run.map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' '))
  const turns = runs.flatMap(run => arrows(run, radius))
  const start = path[0]!, end = path.at(-1)!
  return {
    xy,
    clipPolygon,
    lines,
    turns,
    first: inUnit(start[1], start[2]) ? xy(start[1], start[2]) : null,
    last: inUnit(end[1], end[2]) ? xy(end[1], end[2]) : null,
  }
}

function Track({ shape, point, r, color, measured, clipId }: {
  shape: ReturnType<typeof lineOnStage>, point: { x: number, y: number, offscreen: boolean },
  r: number, color: string, measured: boolean, clipId: string
}) {
  const clamped = point.offscreen ? clampUnit(point.x, point.y) : point
  const now = shape.xy(clamped.x, clamped.y)
  return (
    <g data-lsp-track={measured ? 'measured' : 'target'} stroke={color} fill="none" strokeLinejoin="round" strokeLinecap="round">
      <defs>
        <clipPath id={clipId}>
          <polygon points={shape.clipPolygon} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {shape.lines.map((line, i) => (
          <g key={i}>
            <polyline points={line} stroke="#042334" strokeOpacity=".9" strokeWidth={8} vectorEffect="non-scaling-stroke" />
            <polyline points={line} strokeWidth={5} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        {shape.turns.map(({ x, y, angle }, i) => (
          <path key={i} d="M -1 -.8 L .6 0 L -1 .8 L -.6 0 Z" fill={color} stroke="#042334"
            transform={`translate(${x} ${y}) rotate(${angle}) scale(${r})`} strokeWidth=".14" />
        ))}
        {shape.first && <circle cx={shape.first.x} cy={shape.first.y} r={r * .62} fill="#052334" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />}
        {shape.last && (
          <>
            <circle cx={shape.last.x} cy={shape.last.y} r={r * .62} fill="#052334" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
            <circle cx={shape.last.x} cy={shape.last.y} r={r * .23} fill={color} stroke="none" />
          </>
        )}
      </g>
      <circle cx={now.x} cy={now.y} r={r * 1.55} stroke="#052334" strokeWidth={6}
        strokeDasharray={point.offscreen ? '5 4' : undefined} vectorEffect="non-scaling-stroke" />
      <circle data-lsp-marker="" data-lsp-offscreen={point.offscreen ? 'true' : undefined}
        cx={now.x} cy={now.y} r={r * 1.55} stroke={measured ? 'white' : color} strokeWidth={3}
        strokeDasharray={point.offscreen ? '5 4' : undefined} vectorEffect="non-scaling-stroke" />
    </g>
  )
}

/** A sibling of OpenFilm's safe-area overlay, never part of the exported film. */
export function MotionGuide({ guide: { clip, draft, label, zh }, preview, clock, stage, timeMs }: Props) {
  const clipBaseId = useId()
  const ms = usePlaybackTime(clock, timeMs)
  const active = ms >= clip.startMs && ms <= clip.endMs
  const [box, setBox] = useState<Placement | null>(null)
  useEffect(() => {
    if (!active) { setBox(null); return }
    let gone = false
    void preview.current?.stage?.<Placement>('pictureIn', { id: clip.clipId }).then(picture => {
      if (!gone) setBox(picture)
    })
    return () => { gone = true }
  }, [active, clip, preview, timeMs])
  const r = Math.min(stage.w, stage.h) / (draft.source ? 26 : 33)
  const paths = useMemo(() => box?.lspFrame ? {
    left: draft.source && lineOnStage(box, draft.source, 0, .5, r),
    main: lineOnStage(box, draft.path, draft.source ? .5 : 0, draft.source ? .5 : 1, r),
  } : null, [box, draft, r])
  if (!active || !paths) return null
  // At the end OpenFilm holds the last visible frame, just inside the out point.
  const local = Math.min(ms, clip.endMs - 1) - clip.startMs
  const pos = (path: Waypoint[]) =>
    guidePosition(path, sourceMsAt(clip, local), clip.reverse, draft.frames, draft.frameCount, draft.fps)
  const mark = pos(draft.observed ?? draft.path)
  if (!mark) return null
  const original = draft.source && pos(draft.source)
  const cyan = '#55efff', amber = '#ffbd36'
  const caption = (left: string, text: string, color: string) => (
    <span className="absolute bottom-2 ml-2 rounded px-2 py-1 text-xs font-medium tabular-nums"
      style={{ color, left, background: 'rgba(3,20,32,.84)' }}>{text}</span>
  )
  const offscreenTag = mark.offscreen ? (zh ? ' · 画面外' : ' · offscreen') : ''
  return (
    <div data-lsp-guide="" data-capture-hide="" data-frame={mark.frame}
      className="pointer-events-none absolute inset-0 z-[4] overflow-hidden">
      <svg role="img" aria-label={label} viewBox={`0 0 ${stage.w} ${stage.h}`} preserveAspectRatio="none"
        width="100%" height="100%">
        {original && paths.left && <Track shape={paths.left} point={original} r={r} color={amber} measured clipId={`${clipBaseId}-left`} />}
        <Track shape={paths.main} point={mark} r={r} color={cyan} measured={!!draft.observed} clipId={`${clipBaseId}-main`} />
      </svg>
      {original && caption('0%', zh ? '原片轨迹' : 'Original path', amber)}
      {caption(original ? '50%' : '0%', (original ? (zh ? '目标线 · 白圈实测' : 'Plan · measured ring') : label) + offscreenTag + '  ' + (mark.frame / draft.fps).toFixed(2) + ' s', cyan)}
    </div>
  )
}
