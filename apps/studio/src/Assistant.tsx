import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowRight,
  ArrowUp,
  ArrowUUpLeft,
  CaretDown,
  Check,
  ClockCounterClockwise,
  PlusSquare,
  Stop,
} from '@phosphor-icons/react'
import type { Agent, Inputs, Message, Project, Reply, Spec } from './types'
import { changes, localEdit, shortcut, revertTurn, type AppliedEdit } from './logic'
import { Mark } from './Brand'
import type { Transport } from './Monitor'

const names = { codex: 'Codex', claude: 'Claude Code', local: '本地指令' }
type Provider = keyof typeof names
type Thread = { id: string; messages: (Message & { edit?: AppliedEdit })[] }
const createThread = (): Thread => ({ id: crypto.randomUUID(), messages: [] })
function read(key: string) {
  try {
    const threads: Thread[] = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Array.isArray(threads) && threads.length && threads.every((t) => Array.isArray(t.messages)))
      return threads
  } catch {
    /* A broken local history must not prevent opening the editor. */
  }
  return [createThread()]
}
type Props = {
  project: Project
  spec: Spec
  inputs: Inputs
  agents: Agent[]
  monitor: RefObject<Transport | null>
  apply: (inputs: Inputs) => Promise<void>
  busy: boolean
  setBusy: (busy: boolean) => void
  report: (text: string) => void
}

function Diff({ before, after }: { before: Inputs; after: Inputs }) {
  return changes(before, after).map((row) => (
    <div key={row.label} className={'diff ' + (row.from.length + row.to.length > 24 ? 'long' : '')}>
      <strong>{row.label}</strong>
      <span>{row.from}</span>
      <ArrowRight />
      <b>{row.to}</b>
    </div>
  ))
}

export function Assistant({ project, spec, inputs, agents, monitor, apply, busy, setBusy, report }: Props) {
  const key = 'lsp.history.' + project.id
  const [threads, setThreads] = useState(() => read(key))
  const [active, ...previous] = threads
  const [showHistory, show] = useState(false)
  const [message, setMessage] = useState('')
  const [error, fail] = useState('')
  const [proposal, propose] = useState<{ before: Inputs; after: Inputs } | null>(null)
  const [preferred, choose] = useState(() => localStorage.getItem('lsp.provider'))
  const [committing, setCommitting] = useState(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const detecting = agents.length === 0
  const available = agents.filter((a) => a.available)
  const provider: Provider = preferred
    ? (available.find((a) => a.id === preferred)?.id ?? 'local')
    : (available[0]?.id ?? 'local')
  const recent = active.messages
  const [running, setRunning] = useState(false)
  const camera = spec.capability === 'reframe'
  const examples = [
    '跳到第 62 帧',
    camera ? '查看当前参数' : '把西侧天空的噪声强度改为 0.82',
    camera ? '让镜头移动得更缓慢，保持起点和终点不变' : '查看当前参数',
  ]
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(threads))
    } catch {
      report('本机存储已满，当前对话只保留到窗口关闭。')
    }
  }, [threads, key])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [threads, proposal, busy, error])
  function logMessage(role: Message['role'], content: string, edit?: AppliedEdit) {
    setThreads(([thread, ...older]) => [
      { ...thread, messages: [...thread.messages, { role, content, edit }].slice(-100) },
      ...older,
    ])
  }
  function select(thread?: Thread) {
    if (busy || committing) return
    if (thread) setThreads([thread, ...threads.filter((t) => t.id !== thread.id && t.messages.length)])
    else if (recent.length) setThreads([createThread(), ...threads])
    show(false)
    fail('')
    propose(null)
    setMessage('')
    composer.current?.focus()
  }
  async function send(raw: string) {
    const text = raw.trim()
    if (!text || busy || proposal || committing || detecting) return
    setMessage('')
    fail('')
    show(false)
    logMessage('user', text)
    setBusy(true)
    setRunning(true)
    try {
      const player = monitor.current!
      const plan: Reply =
        shortcut(text, project) ??
        (provider === 'local'
          ? localEdit(text, inputs)
          : await window.studio.ask({
              provider,
              message: text,
              example: project.example,
              frame: player.frame(),
              history: recent.slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 3000) })),
              inputs,
            }))
      if (plan.action === 'edit') {
        const checked = await window.studio.validate(project.example, plan.inputs)
        if (!changes(inputs, checked.inputs).length) logMessage('assistant', '当前已使用这组参数。')
        else {
          if (plan.reply) logMessage('assistant', plan.reply)
          propose({ before: inputs, after: checked.inputs })
        }
      } else {
        if (plan.action === 'seek') player.seek(plan.frame)
        if (plan.action === 'pause') player.pause()
        if (plan.action === 'play') player.play()
        logMessage('assistant', plan.reply)
      }
    } catch (e) {
      fail((e as Error).message)
      setMessage((current) => current || text)
    } finally {
      setRunning(false)
      setBusy(false)
    }
  }
  async function decide(accepted: boolean) {
    if (!proposal || committing) return
    if (!accepted) {
      propose(null)
      logMessage('assistant', '已放弃这次修改。')
      return
    }
    setCommitting(true)
    try {
      if (proposal.before !== inputs) throw Error('参数已变化，请放弃旧建议并重新提问。')
      await apply(proposal.after)
      const delta = changes(proposal.before, proposal.after)
        .map((c) => c.label + (c.to.length < 18 ? ' ' + c.from + ' → ' + c.to : '已更新'))
        .join('，')
      logMessage('assistant', '已保存草稿。' + delta + '。预览仍为已有成片。', proposal)
      propose(null)
      fail('')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setCommitting(false)
    }
  }
  async function undoTurn(edit: AppliedEdit) {
    const next = revertTurn(edit, inputs)
    if (!next) {
      fail('该参数已被再次修改，已保留最新值。')
      return
    }
    setBusy(true)
    try {
      await apply(next)
      logMessage('assistant', '已撤销该轮修改。其余参数保持不变。')
      fail('')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="chat">
      <div className="thread-actions">
        {previous.length > 0 && (
          <button
            className="icon"
            title="历史对话"
            aria-label="历史对话"
            aria-expanded={showHistory}
            disabled={busy || committing}
            onClick={() => show(!showHistory)}
          >
            <ClockCounterClockwise />
          </button>
        )}
        <button disabled={busy || committing} onClick={() => select()}>
          <PlusSquare />
          新建对话
        </button>
      </div>
      {showHistory && (
        <div className="history">
          <strong>历史对话</strong>
          {threads
            .filter((t) => t.messages.length)
            .map((t) => (
              <button key={t.id} onClick={() => select(t)}>
                {t.messages[0]?.content}
                {t === active && <Check />}
              </button>
            ))}
        </div>
      )}
      <div ref={log} className="messages" role="log" aria-live="polite">
        {!recent.length && (
          <div className="welcome">
            <Mark />
            <h2>想改哪一处？</h2>
            <p>定位到指定帧，对照原片和成片，或为下一次生成调整{camera ? '运镜路径' : '天空区域'}。</p>
            {examples
              .filter((_, i) => !camera || provider !== 'local' || i !== 2)
              .map((q) => (
                <button key={q} disabled={busy || detecting} onClick={() => send(q)}>
                  {q}
                  <ArrowUp />
                </button>
              ))}
          </div>
        )}
        {recent.map((m, i) => (
          <div key={i} className={'message ' + m.role}>
            {m.role === 'assistant' && <Mark />}
            <div>
              {m.content}
              {m.edit && revertTurn(m.edit, inputs) && (
                <button
                  className="undo-turn"
                  disabled={busy || !!proposal || committing}
                  onClick={() => undoTurn(m.edit!)}
                >
                  <ArrowUUpLeft />
                  撤销这次修改
                </button>
              )}
            </div>
          </div>
        ))}
        {running && (
          <div role="status" className="working">
            <Mark />
            正在处理…
          </div>
        )}
        {proposal && (
          <div className="message proposal">
            <Mark />
            <div>
              <Diff before={proposal.before} after={proposal.after} />
              <div className="decision">
                <button disabled={committing} onClick={() => decide(false)}>
                  放弃
                </button>
                <button
                  className="primary"
                  disabled={committing || proposal.before !== inputs}
                  onClick={() => decide(true)}
                >
                  应用
                </button>
              </div>
              {proposal.before !== inputs && <small>当前参数已更新，请放弃后重新提问。</small>}
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="feedback">
            {error}
          </p>
        )}
      </div>
      <div className="composer-wrap">
        <label className="hint">
          {detecting
            ? '正在检测本机助手…'
            : provider === 'local'
              ? '指令在本机处理。'
              : '所选助手会收到对话和参数，视频保留在本机。'}
        </label>
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            void send(message)
          }}
        >
          <textarea
            ref={composer}
            rows={2}
            aria-label="描述修改"
            placeholder={proposal ? '请先应用或放弃上方建议' : '描述你想要的修改…'}
            value={message}
            disabled={!!proposal || detecting}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={3000}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void send(message)
              }
            }}
          />
          <div>
            <label className="provider">
              <select
                aria-label="选择助手"
                value={provider}
                disabled={busy || detecting}
                onChange={(e) => {
                  choose(e.target.value)
                  localStorage.setItem('lsp.provider', e.target.value)
                }}
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id} disabled={!a.available}>
                    {names[a.id]}
                    {!a.available ? ' · 未连接' : ''}
                  </option>
                ))}
                <option value="local">本地指令</option>
              </select>
              <CaretDown />
            </label>
            {running ? (
              <button
                className="primary"
                key="stop"
                type="button"
                title="取消请求"
                aria-label="取消请求"
                onClick={() => window.studio.cancel()}
              >
                <Stop weight="fill" />
              </button>
            ) : (
              <button
                key="send"
                className="primary"
                disabled={busy || !!proposal || !message.trim()}
                aria-label="发送"
                title="发送 (Enter)"
              >
                <ArrowUp weight="bold" />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
