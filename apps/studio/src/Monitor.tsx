import {
  memo,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type Ref,
} from 'react'
import { Timeline, TimelineEditProvider, liveTime, usePlayerStore } from '@hyperframes/studio'
import {
  ArrowCounterClockwise,
  BoundingBox,
  Camera,
  CornersIn,
  CornersOut,
  FilmStrip,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
} from '@phosphor-icons/react'
import { timecode, regionName } from './logic'
import type { Inputs, Project } from './types'

export interface Transport {
  seek: (frame: number) => void
  play: () => void
  pause: () => void
  frame: () => number
}
type Mode = 'compare' | 'before' | 'after'
const views = { compare: '对比', before: '原片', after: '成片' }

function Film({ src, name }: { src: string; name?: string }) {
  const node = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState(12)
  useLayoutEffect(() => {
    const resize = new ResizeObserver(([entry]) => {
      setCount(Math.max(1, Math.min(100, Math.round(entry.contentRect.width / 74))))
    })
    resize.observe(node.current!)
    return () => resize.disconnect()
  }, [])
  return (
    <div className="strip" ref={node}>
      {Array.from({ length: count }, (_, i) => {
        const index = Math.min(19, Math.floor(((i + 0.5) * 20) / count))
        return (
          <i
            key={i}
            style={{ backgroundImage: 'url("' + src + '")', backgroundPositionX: (index / 19) * 100 + '%' }}
          />
        )
      })}
      <span>
        <FilmStrip size={13} />
        {name}
      </span>
    </div>
  )
}

const Tracks = memo(function Tracks({
  project,
  mode,
  view,
  seek,
}: {
  project: Project
  mode: Mode
  view: (mode: Mode) => void
  seek: (frame: number) => void
}) {
  const { fps, frameCount, before, after } = project
  useLayoutEffect(() => {
    const store = usePlayerStore.getState()
    store.reset()
    store.setDuration(frameCount / fps)
    store.setZoomMode('fit')
    store.setTimeDisplayMode('time')
    store.setTimelineReady(true)
    store.markPreviewBooted()
    return () => {
      store.setIsPlaying(false)
      store.reset()
    }
  }, [project])
  useLayoutEffect(() => {
    usePlayerStore.getState().setElements(
      ['before', 'after'].map((id, track) => ({
        id,
        domId: id,
        key: id,
        hfId: id,
        tag: 'video',
        start: 0,
        duration: frameCount / fps,
        track,
        authoredTrack: track,
        hidden: mode !== 'compare' && id !== mode,
        label: track ? '成片' : '原片',
        muted: true,
      })),
    )
  }, [project, mode, frameCount, fps])
  // In side-by-side review a strip scrubs both views. Never drag just one out of sync.
  const scrub = useRef<{ left: number; width: number; pointer: number } | null>(null)
  function drag(e: PointerEvent<HTMLDivElement>) {
    const active = scrub.current
    if (!active || active.pointer !== e.pointerId) return
    e.stopPropagation()
    seek(Math.floor(((e.clientX - active.left) / active.width) * frameCount))
  }
  return (
    <div
      className="tracks"
      onPointerDownCapture={(e) => {
        const clip = (e.target as Element).closest('[data-clip="true"]')
        if (!clip || e.button !== 0) return
        const { left, width } = clip.getBoundingClientRect()
        e.preventDefault()
        scrub.current = { left, width, pointer: e.pointerId }
        e.currentTarget.setPointerCapture(e.pointerId)
        drag(e)
      }}
      onPointerMoveCapture={drag}
      onLostPointerCapture={() => {
        scrub.current = null
      }}
      onContextMenuCapture={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <TimelineEditProvider
        value={{
          onToggleTrackHidden: (track, hidden) => {
            view(!hidden || mode !== 'compare' ? 'compare' : track === 0 ? 'after' : 'before')
          },
        }}
      >
        <Timeline
          trackPadding={{ top: 6, bottom: 4 }}
          showAudioEffects={false}
          showKeyframes={false}
          onSeek={(s) => seek(Math.round(s * fps))}
          renderClipContent={(item) => <Film src={item.id === 'before' ? before : after} name={item.label} />}
        />
      </TimelineEditProvider>
    </div>
  )
})
function Overlay({ inputs, frame }: { inputs: Inputs; frame: number }) {
  const boxes = [
    { name: '主体', box: inputs.target_region },
    ...inputs.regions,
    ...inputs.protect
      .filter((p) => p[0] <= frame)
      .map((p) => ({ name: '保护参考 · 第 ' + p[0] + ' 帧', box: p.slice(1) })),
  ]
  return (
    <div className="overlay" aria-label="输入参考区域">
      {boxes.map(({ name, box: [l, t, r, b] }, i) => (
        <div
          key={i}
          style={{
            left: l * 100 + '%',
            top: t * 100 + '%',
            width: (r - l) * 100 + '%',
            height: (b - t) * 100 + '%',
          }}
        >
          <span>{regionName(name)}</span>
        </div>
      ))}
    </div>
  )
}

export function Monitor({
  project,
  inputs,
  expanded,
  onExpand,
  report,
  ref,
}: {
  project: Project
  inputs: Inputs
  expanded: boolean
  onExpand: () => void
  report: (message: string) => void
  ref: Ref<Transport>
}) {
  const { fps, frameCount } = project
  const video = useRef<HTMLVideoElement>(null)
  const current = useRef(0)
  const [frame, setFrame] = useState(0)
  const [mode, view] = useState<Mode>('compare')
  const [playing, setPlaying] = useState(false)
  const [loop, repeat] = useState(true)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [overlay, setOverlay] = useState(false)
  const [locating, setLocating] = useState(false)
  const [destination, setDestination] = useState('')
  function update(n: number, seek = false) {
    current.current = n
    setFrame(n)
    usePlayerStore.getState().setCurrentTime(n / fps)
    if (seek) liveTime.notifySeek(n / fps)
    else liveTime.notify(n / fps)
  }
  const jump = useRef((n: number) => {})
  jump.current = (n) => {
    const v = video.current
    if (!v || !Number.isFinite(n) || !v.readyState) return
    const clamped = Math.min(frameCount - 1, Math.max(0, Math.round(n)))
    v.pause()
    // Use an instant just inside the frame to avoid being rounded to the preceding timestamp.
    v.currentTime = (clamped + 0.01) / fps
    update(clamped, true)
  }
  const seek = useRef((n: number) => jump.current(n)).current
  function play() {
    const v = video.current
    if (!v || !ready) return
    if (v.ended || current.current === frameCount - 1) seek(0)
    v.play().catch((e) => {
      if (e.name !== 'AbortError') report('暂时无法播放视频，请重试。')
    })
  }
  function pause() {
    video.current?.pause()
  }
  function syncPlay(value: boolean) {
    setPlaying(value)
    usePlayerStore.getState().setIsPlaying(value)
  }
  useImperativeHandle(ref, () => ({ seek, play, pause, frame: () => current.current }))
  useEffect(() => {
    const v = video.current!
    let handle = 0
    const watch = (_: number, meta: VideoFrameCallbackMetadata) => {
      if (!v.seeking && !v.paused) update(Math.min(frameCount - 1, Math.round(meta.mediaTime * fps)))
      handle = v.requestVideoFrameCallback(watch)
    }
    handle = v.requestVideoFrameCallback(watch)
    return () => v.cancelVideoFrameCallback(handle)
  }, [project])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (e.target as Element)?.closest('input,textarea,select,[contenteditable=true],[role=menu]')
      )
        return
      if (e.key === 'Escape' && expanded) onExpand()
      if (e.key === ' ') {
        e.preventDefault()
        video.current?.paused ? play() : pause()
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        seek(current.current + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? fps : 1))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function capture() {
    const v = video.current!
    pause()
    try {
      if (v.seeking)
        await new Promise<void>((resolve) => v.addEventListener('seeked', () => resolve(), { once: true }))
      const canvas = document.createElement('canvas')
      canvas.width = v.videoWidth / (mode === 'compare' ? 1 : 2)
      canvas.height = v.videoHeight
      canvas.getContext('2d')!.drawImage(v, mode === 'after' ? -canvas.width : 0, 0)
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
      if (!blob) throw Error('无法读取这一帧。')
      const name = await window.studio.snapshot(current.current, new Uint8Array(await blob.arrayBuffer()))
      if (name) report('已保存 ' + name)
    } catch (e) {
      report((e as Error).message)
    }
  }
  function zoom(scale: number) {
    const store = usePlayerStore.getState()
    if (scale === 1) return store.setZoomMode('fit')
    store.setZoomMode('manual')
    store.setManualZoomPercent((store.zoomMode === 'fit' ? 100 : store.manualZoomPercent) * scale)
  }
  return (
    <main className="monitor">
      <div className="modebar">
        <div className="segments" aria-label="预览模式">
          {(Object.keys(views) as Mode[]).map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => view(m)}>
              {views[m]}
            </button>
          ))}
        </div>
        <button
          className="icon"
          title={expanded ? '退出专注模式' : '专注模式'}
          aria-label={expanded ? '退出专注模式' : '专注模式'}
          onClick={onExpand}
        >
          {expanded ? <CornersIn /> : <CornersOut />}
        </button>
      </div>
      <div className="screen" onDoubleClick={onExpand}>
        <div className={'picture ' + mode}>
          <video
            ref={video}
            src={project.video}
            muted
            loop={loop}
            playsInline
            preload="auto"
            onLoadedData={() => {
              setReady(true)
              seek(Math.floor(frameCount / 2))
            }}
            onError={() => setFailed(true)}
            onPlay={() => syncPlay(true)}
            onPause={() => syncPlay(false)}
            onClick={() => (playing ? pause() : play())}
          />
          {ready && (
            <>
              {mode !== 'after' && <span className="tag">原片</span>}
              {mode !== 'before' && <span className="tag second">成片</span>}
              {overlay && <Overlay frame={frame} inputs={inputs} />}
            </>
          )}
        </div>
        {!ready && <span role="status">{failed ? '视频载入失败，请检查本地文件。' : '正在打开视频…'}</span>}
      </div>
      <div className="transport">
        {locating ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              seek(+destination)
              setLocating(false)
            }}
          >
            <label>
              第{' '}
              <input
                autoFocus
                type="number"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                min={0}
                max={frameCount - 1}
                required
                aria-label="目标帧"
                onBlur={() => setLocating(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setLocating(false)
                }}
              />{' '}
              帧
            </label>
          </form>
        ) : (
          <button
            title="定位到指定帧"
            className="time"
            aria-label={'定位到指定帧，当前第 ' + frame + ' 帧'}
            onClick={() => {
              pause()
              setDestination(String(frame))
              setLocating(true)
            }}
          >
            {timecode(frame, fps)} <span>/ {timecode(frameCount, fps)}</span>
          </button>
        )}
        <div className="controls">
          <button
            aria-label="上一帧"
            title="上一帧 (←)"
            disabled={!ready || frame === 0}
            onClick={() => seek(frame - 1)}
          >
            <SkipBack weight="fill" />
          </button>
          <button
            aria-label={playing ? '暂停' : '播放'}
            title="播放或暂停 (空格)"
            disabled={!ready}
            className="play"
            onClick={playing ? pause : play}
          >
            {playing ? <Pause weight="fill" /> : <Play weight="fill" />}
          </button>
          <button
            aria-label="下一帧"
            title="下一帧 (→)"
            disabled={!ready || frame === frameCount - 1}
            onClick={() => seek(frame + 1)}
          >
            <SkipForward weight="fill" />
          </button>
          <button aria-label="循环播放" title="循环播放" aria-pressed={loop} onClick={() => repeat(!loop)}>
            <Repeat />
          </button>
        </div>
        <span>{fps} fps</span>
      </div>
      <div className="timeline">
        <div className="timeline-tools">
          <button
            aria-label="显示参考区域"
            title="显示参数里的主体与参考区域"
            aria-pressed={overlay}
            onClick={() => setOverlay(!overlay)}
          >
            <BoundingBox />
          </button>
          <button aria-label="保存当前帧" title="将当前画面保存为 PNG" disabled={!ready} onClick={capture}>
            <Camera />
          </button>
          <i />
          <button aria-label="缩小时间线" title="缩小时间线" onClick={() => zoom(0.5)}>
            <MagnifyingGlassMinus />
          </button>
          <button aria-label="放大时间线" title="放大时间线" onClick={() => zoom(2)}>
            <MagnifyingGlassPlus />
          </button>
          <button aria-label="适应时间线" title="适应时间线" onClick={() => zoom(1)}>
            <ArrowCounterClockwise />
          </button>
          <span>第 {frame} 帧</span>
        </div>
        <Tracks project={project} mode={mode} view={view} seek={seek} />
      </div>
    </main>
  )
}
