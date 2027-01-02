import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowUUpLeft,
  ArrowUUpRight,
  CaretDown,
  Check,
  Export,
  FileVideo,
  FolderOpen,
} from '@phosphor-icons/react'
import '@hyperframes/studio/styles.css'
import './studio.css'
import { Assistant } from './Assistant'
import { Mark } from './Brand'
import { Monitor, type Transport } from './Monitor'
import { Parameters } from './Parameters'
import type { Agent, Inputs, Project, Spec } from './types'

function Workspace({
  project,
  projects,
  select,
  agents,
  report,
}: {
  project: Project
  projects: Project[]
  select: (project: Project) => void
  agents: Agent[]
  report: (text: string) => void
}) {
  const key = 'lsp.draft.' + project.id
  const [spec, setSpec] = useState<Spec>()
  const [edits, setEdits] = useState<Inputs[]>([])
  const [cursor, move] = useState(0)
  const [problem, setProblem] = useState('')
  const [tab, chooseTab] = useState<'chat' | 'params'>('chat')
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const [expanded, expand] = useState(false)
  const [menu, setMenu] = useState(false)
  const projectMenu = useRef<HTMLDivElement>(null)
  const monitor = useRef<Transport>(null)
  const inputs = edits[cursor]
  const locked = busy || importing
  useEffect(() => {
    let disposed = false
    async function load() {
      const fresh = await window.studio.validate(project.example)
      let restored = fresh.inputs
      try {
        const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
        if (saved?.digest === fresh.digest)
          restored = (await window.studio.validate(project.example, saved.inputs)).inputs
      } catch {
        report('无法恢复旧参数，已打开示例默认值。')
      }
      if (!disposed) {
        setSpec(fresh)
        setEdits([restored])
      }
    }
    load().catch((e) => {
      if (!disposed) setProblem(e.message)
    })
    return () => {
      disposed = true
    }
  }, [project])
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!projectMenu.current?.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  function save(value: Inputs) {
    localStorage.setItem(key, JSON.stringify({ digest: spec?.digest, inputs: value }))
  }
  async function apply(next: Inputs) {
    const checked = await window.studio.validate(project.example, next)
    const updated = [...edits.slice(0, cursor + 1), checked.inputs].slice(-51)
    save(checked.inputs)
    setEdits(updated)
    move(updated.length - 1)
  }
  function history(delta: number) {
    if (locked || !edits[cursor + delta]) return
    try {
      save(edits[cursor + delta])
      move(cursor + delta)
      report(delta < 0 ? '已撤销参数修改' : '已重做参数修改')
    } catch {
      report('无法保存草稿，请检查可用空间。')
    }
  }
  async function exportInputs() {
    if (!inputs) return
    try {
      const file = await window.studio.save(project.example, inputs)
      if (file) report('已导出 ' + file)
    } catch (e) {
      report((e as Error).message)
    }
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false)
      if (!e.metaKey && !e.ctrlKey) return
      if (e.key.toLowerCase() === 's') {
        e.preventDefault()
        void exportInputs()
      }
      if (
        e.key.toLowerCase() === 'z' &&
        !(e.target as Element)?.closest('input,textarea,[contenteditable=true]')
      ) {
        e.preventDefault()
        history(e.shiftKey ? 1 : -1)
      }
    }
    document.addEventListener('keydown', keys)
    return () => document.removeEventListener('keydown', keys)
  })
  async function importClips() {
    setMenu(false)
    monitor.current?.pause()
    setImporting(true)
    try {
      const next = await window.studio.importPair(project.example)
      if (next) select(next)
    } catch (e) {
      report((e as Error).message)
    } finally {
      setImporting(false)
    }
  }
  if (problem)
    return (
      <div className="loading" role="alert">
        {problem}
        <button onClick={() => location.reload()}>重试</button>
      </div>
    )
  if (!spec || !inputs)
    return (
      <div className="loading">
        <Mark />
        正在读取本机参数…
      </div>
    )
  return (
    <div className={'workspace' + (expanded ? ' expanded' : '')}>
      <header className="appbar">
        <div className="brand">
          <Mark />
          LSP Studio
        </div>
        <div ref={projectMenu} className="picker">
          <button aria-label="切换项目" aria-expanded={menu} disabled={locked} onClick={() => setMenu(!menu)}>
            <FolderOpen />
            <span>{project.title}</span>
            <CaretDown />
          </button>
          {menu && (
            <div className="projects" role="menu">
              {projects.map((p) => (
                <button
                  key={p.id}
                  role="menuitem"
                  onClick={() => {
                    setMenu(false)
                    select(p)
                  }}
                >
                  <img src={p.after} alt="" />
                  <span>{p.title}</span>
                  {p.id === project.id && <Check />}
                </button>
              ))}
              <div className="import-area">
                <button role="menuitem" onClick={importClips}>
                  <FileVideo />
                  导入原片与成片…
                </button>
                <small>
                  使用 {spec.capability} 默认参数。请选择两条无声 MP4，1344 × 768、24 fps、124 帧。
                </small>
              </div>
            </div>
          )}
        </div>
        <nav>
          <button
            className="icon"
            aria-label="撤销"
            title="撤销 (⌘Z)"
            disabled={!cursor || locked}
            onClick={() => history(-1)}
          >
            <ArrowUUpLeft />
          </button>
          <button
            className="icon"
            aria-label="重做"
            title="重做 (⇧⌘Z)"
            disabled={cursor >= edits.length - 1 || locked}
            onClick={() => history(1)}
          >
            <ArrowUUpRight />
          </button>
          <button className="primary" title="导出当前已应用的 SDK 输入 (⌘S)" onClick={exportInputs}>
            <Export />
            导出参数
          </button>
        </nav>
      </header>
      <Monitor
        ref={monitor}
        project={project}
        inputs={inputs}
        expanded={expanded}
        onExpand={() => expand(!expanded)}
        report={report}
      />
      <aside className="inspector">
        <div className="tabs">
          <button aria-pressed={tab === 'chat'} onClick={() => chooseTab('chat')}>
            对话
          </button>
          <button aria-pressed={tab === 'params'} disabled={locked} onClick={() => chooseTab('params')}>
            参数
          </button>
        </div>
        <div className="pane" hidden={tab !== 'chat'}>
          <Assistant
            project={project}
            spec={spec}
            inputs={inputs}
            agents={agents}
            monitor={monitor}
            apply={apply}
            busy={busy}
            setBusy={setBusy}
            report={report}
          />
        </div>
        <div className="pane" hidden={tab !== 'params'}>
          <Parameters
            key={JSON.stringify(inputs)}
            inputs={inputs}
            spec={spec}
            apply={apply}
            report={report}
          />
        </div>
      </aside>
      {importing && (
        <div className="veil" role="status">
          <div>
            正在准备本地视频…<button onClick={() => window.studio.cancel()}>取消</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Studio() {
  const [projects, list] = useState<Project[]>([])
  const [selected, open] = useState(() => localStorage.getItem('lsp.project'))
  const [agents, setAgents] = useState<Agent[]>([])
  const [notice, notify] = useState('')
  const [error, fail] = useState('')
  const timer = useRef<number | undefined>(undefined)
  const report = useCallback((text: string) => {
    notify(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => notify(''), 4500)
  }, [])
  useEffect(() => {
    window.studio
      .projects()
      .then(list)
      .catch((e) => fail(e.message))
    window.studio
      .agents()
      .then(setAgents)
      .catch(() => {
        setAgents([
          { id: 'codex', available: false },
          { id: 'claude', available: false },
        ])
        report('无法读取本机助手，仍可使用本地指令。')
      })
  }, [])
  function select(project: Project) {
    if (!projects.some((p) => p.id === project.id)) list([...projects, project])
    open(project.id)
    localStorage.setItem('lsp.project', project.id)
  }
  const project = projects.find((p) => p.id === selected) ?? projects[0]
  if (!project)
    return (
      <div className="loading">
        <Mark />
        {error || '正在打开 LSP Studio…'}
      </div>
    )
  return (
    <>
      <Workspace
        key={project.id}
        project={project}
        projects={projects}
        select={select}
        agents={agents}
        report={report}
      />
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Studio />)
