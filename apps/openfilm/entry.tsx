// Built inside the upstream desktop workspace. Studio owns its editor and dock layout.
import React, { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { create } from 'zustand'
import { App } from 'openfilm/studio-ui/App.tsx'
import { FocusNav } from 'openfilm/studio-ui/components/FocusNav.tsx'
import { applyStudioHost, type StudioHost, type HostPanelState } from 'openfilm/studio-ui/lib/host.ts'
import { DESKTOP_TITLEBAR_HEIGHT } from 'openfilm/studio-ui/lib/workspaces.ts'
import { setThemeMode } from 'openfilm/studio-ui/components/settings/theme.ts'
import { setLanguageChoice } from 'openfilm/studio-ui/i18n/index.ts'
import { setLanguage } from '../chat/src/i18n'
import { Conversation } from '../chat/src/lsp/Conversation'
import type { Project, Spec } from '../chat/src/lsp/types'
import './shell.css'
import '../chat/src/chat.css'

const column = document.getElementById('of-chat')!
const chat = createRoot(column)
const listeners = new Set<(state: HostPanelState) => void>()
const placement: HostPanelState = {
  open: true,
  preferredWidth: 380,
  width: 380,
  side: 'right',
  libraryDock: 'left',
}
type Rect = { left: number; top: number; width: number; height: number }
let bounds: Rect | null = null
let inset = 0
function place() {
  const width = bounds?.width ?? Math.min(placement.preferredWidth!, Math.max(300, innerWidth - 660))
  placement.width = placement.open ? width : 0
  column.hidden = !placement.open
  column.dataset.side = placement.side
  column.toggleAttribute('data-workspace-bounds', !!bounds)
  Object.assign(column.style, {
    width: width + 'px',
    top: (bounds?.top ?? DESKTOP_TITLEBAR_HEIGHT) + 'px',
    height: bounds ? bounds.height + 'px' : 'auto',
    bottom: bounds ? 'auto' : '0px',
    left: bounds ? bounds.left + 'px' : placement.side === 'left' ? inset + 'px' : 'auto',
    right: bounds || placement.side === 'left' ? 'auto' : '0px',
  })
  for (const fn of listeners) fn({ ...placement })
}
const profiles = window.studio.projects() as Promise<(Project & { studioId: string })[]>
const useShot = create<{ active?: { project: Project; spec: Spec }; frame: number; error: string }>(() => ({
  frame: 0,
  error: '',
}))
let selected = '',
  generation = 0
function control(action: 'seek' | 'pause' | 'play', frame?: number) {
  window.dispatchEvent(new CustomEvent('lsp:transport', { detail: { action, frame, projectId: selected } }))
}
function Chat() {
  const { active, frame, error } = useShot()
  if (error) return <p role="alert" style={{ padding: 20, lineHeight: 1.7 }}>{error}</p>
  return active ? <Conversation key={active.project.id} {...active} frame={frame} control={control} /> : null
}
async function pick(id: string) {
  if (!id || id === selected) return
  selected = id
  useShot.setState({ active: undefined, frame: 0, error: '' })
  const ticket = ++generation
  try {
    const list = await profiles
    if (ticket !== generation) return
    const project = list.find((s) => s.studioId === id)
    if (!project) {
      useShot.setState({ error: '当前项目尚未关联 LSP 参数。请切换到内置示例进行对话编辑。' })
      return
    }
    const spec = await window.studio.validate(project.example)
    if (ticket !== generation) return
    useShot.setState({ active: { project, spec } })
  } catch {
    if (ticket === generation) useShot.setState({ error: '无法读取当前项目的 LSP 参数。' })
  }
}
const host: StudioHost = {
  name: 'LSP Studio',
  version: 1,
  projectChanged: (p) => {
    if (location.pathname === '/projects/' + encodeURIComponent(p.id)) void pick(p.id)
  },
  panel: {
    label: 'LSP',
    ...placement,
    setOpen(open) {
      placement.open = open
      place()
    },
    setWidth(width) {
      placement.preferredWidth = Math.min(800, Math.max(300, width))
      place()
    },
    setBounds(next, left = 0) {
      if (JSON.stringify(bounds) === JSON.stringify(next) && inset === left) return
      bounds = next
      inset = left
      place()
    },
    setPlacement(p) {
      Object.assign(placement, p)
      place()
    },
    onChange(fn) {
      listeners.add(fn)
      fn({ ...placement })
      return () => {
        listeners.delete(fn)
      }
    },
  },
}
Object.assign(window, { openfilmHost: host })
applyStudioHost()
if (!localStorage.getItem('openfilm.theme')) setThemeMode('dark')
if (!localStorage.getItem('openfilm.language')) setLanguageChoice('zh-CN')
setLanguage('zh-CN')
addEventListener('resize', place)
addEventListener('lsp:playhead', (e) => {
  const info = (e as CustomEvent).detail
  if (selected !== info.projectId) void pick(info.projectId)
  if (useShot.getState().frame !== info.frame) useShot.setState({ frame: info.frame })
})
place()
const here = /^\/projects\/([^/]+)/.exec(location.pathname)
if (here) void pick(decodeURIComponent(here[1]))
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FocusNav />
    <App />
  </StrictMode>,
)

chat.render(<Chat />)
