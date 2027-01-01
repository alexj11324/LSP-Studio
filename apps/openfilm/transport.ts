// Adapter for the original Cut workbench. Its own player remains the clock.
import { useEffect } from 'react'
export function useStudioTransport(
  projectId: string,
  front: boolean,
  timeMs: number,
  playing: boolean,
  seek: (ms: number) => void,
  pause: () => void,
  toggle: () => void,
) {
  useEffect(() => {
    if (!front) return
    function handle(e: Event) {
      const request = (e as CustomEvent).detail
      if (request?.projectId !== projectId) return
      if (request.action === 'seek' && Number.isInteger(request.frame)) {
        pause()
        seek((request.frame * 1000) / 24)
      }
      if (request.action === 'play' && !playing) toggle()
      if (request.action === 'pause') pause()
    }
    window.addEventListener('lsp:transport', handle)
    return () => window.removeEventListener('lsp:transport', handle)
  }, [projectId, front, playing, seek, pause, toggle])
  useEffect(() => {
    if (front)
      window.dispatchEvent(
        new CustomEvent('lsp:playhead', {
          detail: { projectId, frame: Math.max(0, Math.min(123, Math.round((timeMs * 24) / 1000))) },
        }),
      )
  }, [timeMs, projectId, front])
}
