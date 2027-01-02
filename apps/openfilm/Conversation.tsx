import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, Download, SlidersHorizontal, Square } from 'lucide-react'
import { AgentIcon } from '@/components/AgentIcons'
import { CardActions, CardButton, ChoiceRow, ComposerCard } from '@/components/ComposerCard'
import { ComposerAction } from '@/components/ComposerTools'
import { ConversationTitle } from '@/components/ConversationSessionBar'
import { Notice } from '@/components/NoticeCard'
import { Popover } from '@/components/Popover'
import { ProjectConversation, TurnUndoContext, primeStoredTranscript } from '@/components/ProjectConversation'
import type { ProjectVersion } from '@/components/project-version'
import { PromptEditor, type PromptEditorHandle } from '@/components/prompt-editor'
import { StickToBottomContext, useStickToBottom } from '@/components/useStickToBottom'
import { useOneLine } from '@/lib/use-one-line'
import type { ProjectSessionItem } from '@/lib/project-sessions'
import { changes, localEdit, revertTurn, shortcut, type AppliedEdit } from './logic'
import type { Agent, Inputs, Message, Project, Spec } from './types'

type Props = {
  project: Project
  spec: Spec
  frame: number
  control: (action: 'seek' | 'pause' | 'play', frame?: number) => void
}
const providers = { local: '本地指令', codex: 'Codex', claude: 'Claude Code' }
type Provider = keyof typeof providers
const editable = ['prompt', 'target_region', 'protect', 'regions', 'path'] as const
type Turn = ProjectVersion & { answer: string; edit?: AppliedEdit }
type Thread = ProjectSessionItem & { entries: Turn[] }

function newThread(): Thread {
  const now = new Date().toISOString()
  return { id: crypto.randomUUID(), title: '', createdAt: now, updatedAt: now, turns: 0, entries: [] }
}

// Seed OpenFilm's local transcript before the turn mounts so it never requests a server progress log.
function prime(turn: Turn) {
  primeStoredTranscript(turn.assetId, [{ id: 'text:' + turn.assetId, kind: 'text', phase: 'final_answer', pending: false, text: turn.answer }])
}

function restore(key: string): Thread[] {
  try {
    const saved: Thread[] = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(saved) && saved.length && saved.every(t => Array.isArray(t.entries))) {
      for (const thread of saved) thread.entries.forEach(prime)
      return saved
    }
  } catch { /* Keep the project usable if the saved chat is unreadable. */ }
  return [newThread()]
}

export function Conversation(props: Props) {
  return <ProjectChat key={props.project.id + ':' + props.spec.digest} {...props} />
}

function ProjectChat({ project, spec, frame, control }: Props) {
  const historyKey = 'lsp.openfilm.' + project.id + '.' + spec.digest
  const draftKey = 'lsp.draft.' + project.id
  const [threads, setThreads] = useState(() => restore(historyKey))
  const active = threads[0]
  const [inputs, setInputs] = useState<Inputs | null>(null)
  const [agents, setAgents] = useState<Agent[]>([])
  const [provider, choose] = useState<Provider>('local')
  const [menu, setMenu] = useState(false)
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState<Turn | null>(null)
  const [review, setReview] = useState<(AppliedEdit & { undo?: boolean }) | null>(null)
  const [saving, setSaving] = useState(false)
  const [parameters, editParameters] = useState<string | null>(null)
  const [error, fail] = useState('')
  const [saved, setSaved] = useState('')
  const editor = useRef<PromptEditorHandle>(null)
  const box = useRef<HTMLDivElement>(null)
  const oneLine = useOneLine(box, draft, false)
  const scroll = useStickToBottom()
  const running = useRef<AbortController | null>(null)
  const busy = !!pending || saving || !inputs
  const locked = busy || !!review || parameters !== null
  const turns = useMemo(() => pending ? [...active.entries, pending] : active.entries, [active, pending])

  useEffect(() => {
    let disposed = false
    async function load() {
      let value = spec.inputs
      try {
        const saved = JSON.parse(localStorage.getItem(draftKey) ?? 'null')
        if (saved?.digest === spec.digest) value = (await window.studio.validate(project.example, saved.inputs)).inputs
      } catch {
        if (!disposed) fail('无法恢复旧草稿，已载入原始参数。')
      }
      if (disposed) return
      setInputs(value)
      try {
        const list = await window.studio.agents()
        if (!disposed) setAgents(list)
      } catch {
        if (!disposed) fail('无法检测助手，仍可使用本地指令。')
      }
    }
    void load()
    return () => {
      disposed = true
      if (running.current) {
        running.current.abort()
        running.current = null
        void window.studio.cancel().catch(() => {})
      }
    }
  }, [])

  useEffect(() => {
    try { localStorage.setItem(historyKey, JSON.stringify(threads)) }
    catch { fail('本机空间不足，当前对话只能保留到关闭窗口。') }
  }, [threads, historyKey])

  function select(thread: Thread) {
    if (locked) return
    setThreads([thread, ...threads.filter(t => t.id !== thread.id && t.turns)])
    setDraft('')
    fail('')
    setSaved('')
    scroll.scrollToBottom()
  }

  function finish(turn: Turn) {
    prime(turn)
    setThreads(([current, ...rest]) => {
      const entries = [...current.entries.filter(row => row.assetId !== turn.assetId), turn]
      return [{ ...current, title: current.title || turn.prompt.slice(0, 36), updatedAt: new Date().toISOString(),
        turns: entries.length, entries }, ...rest]
    })
  }

  async function send() {
    const message = draft.trim()
    if (!message || locked || !inputs || running.current) return
    if (message.length > 3000) return fail('请把消息缩短到 3000 字以内。')
    const turn: Turn = {
      assetId: crypto.randomUUID(), label: '', title: '', prompt: message, attachments: [], current: false,
      agent: provider === 'local' ? undefined : provider, createdAt: new Date().toISOString(), status: 'active', answer: '',
    }
    setPending(turn)
    const request = new AbortController()
    running.current = request
    editor.current?.clear()
    setDraft('')
    fail('')
    setSaved('')
    scroll.scrollToBottom({ smooth: true })
    try {
      const history = active.entries.filter(t => !t.outcome).slice(-6).flatMap<Message>(t => [
        { role: 'user', content: t.prompt }, { role: 'assistant', content: t.answer.slice(0, 3000) },
      ])
      const plan = shortcut(message, project) ?? (provider === 'local' ? localEdit(message, inputs)
        : await window.studio.ask({ example: project.example, provider, message, history, frame, inputs }))
      request.signal.throwIfAborted()
      let answer = plan.reply
      if (plan.action === 'edit') {
        const after = (await window.studio.validate(project.example, plan.inputs)).inputs
        request.signal.throwIfAborted()
        if (changes(inputs, after).length) {
          setReview({ before: inputs, after })
          answer ||= '已校验' + changes(inputs, after).map(row => row.label).join('、') + '的修改。'
        } else answer = '当前已使用这组参数。'
      } else if (plan.action !== 'none') control(plan.action, plan.action === 'seek' ? plan.frame : undefined)
      finish({ ...turn, answer, status: 'ready', settledAt: new Date().toISOString() })
    } catch (e) {
      if (!running.current) return
      const stopped = request.signal.aborted
      finish({ ...turn, status: 'failed', outcome: stopped ? 'stopped' : 'failed',
        answer: stopped ? '已停止。' : (e as Error).message })
      editor.current?.setText(message)
    } finally {
      running.current = null
      setPending(null)
    }
  }

  function openParameters() {
    if (!inputs || locked) return
    setSaved('')
    editParameters(JSON.stringify(Object.fromEntries(editable.map(key => [key, inputs[key]])), null, 2))
  }

  async function previewParameters() {
    if (!inputs || parameters === null || busy) return
    setSaving(true)
    try {
      const patch = JSON.parse(parameters)
      if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
        Object.keys(patch).some(key => !editable.some(field => key === field))) return fail('只能编辑当前列出的 SDK 字段。')
      const after = (await window.studio.validate(project.example, { ...inputs, ...patch })).inputs
      if (!changes(inputs, after).length) return fail('可修改提示词、区域、保护轨迹或相机路径。')
      finish({ assetId: crypto.randomUUID(), label: '', title: '', prompt: '编辑 SDK 参数', attachments: [],
        current: false, status: 'ready', answer: '参数已通过 SDK 校验。' })
      editParameters(null)
      setReview({ before: inputs, after })
      fail('')
    } catch (e) { fail(e instanceof SyntaxError ? '请检查 JSON 格式。' : (e as Error).message) }
    finally { setSaving(false) }
  }

  async function decide(accept: boolean) {
    if (!review || busy) return
    const last = active.entries.at(-1)!
    if (!accept) {
      fail('')
      if (!review.undo) finish({ ...last, answer: last.answer + '\n\n已放弃修改。' })
      setReview(null)
      return
    }
    setSaving(true)
    try {
      const next = (await window.studio.validate(project.example, review.after)).inputs
      localStorage.setItem(draftKey, JSON.stringify({ digest: spec.digest, inputs: next }))
      setInputs(next)
      const summary = changes(review.before, next).map(c => c.label + (c.to.length < 20 ? ' → ' + c.to : '')).join('、')
      finish({ ...last, answer: last.answer + '\n\n' + (review.undo ? '已撤销' : '已保存草稿，') + summary + '。预览仍为已有成片。',
        edit: review.undo ? undefined : review, undoable: !review.undo, changesUndone: review.undo })
      setReview(null)
      fail('')
    } catch (e) { fail((e as Error).message) }
    finally { setSaving(false) }
  }

  function undo(entry: ProjectVersion) {
    const edit = active.entries.at(-1)?.edit
    if (locked || !edit || !inputs || entry.assetId !== active.entries.at(-1)?.assetId) return
    const after = revertTurn(edit, inputs)
    if (!after) return fail('该参数已被再次修改，已保留最新值。')
    setReview({ before: inputs, after, undo: true })
  }

  async function exportDraft() {
    if (!inputs || locked) return
    setSaving(true)
    try {
      const path = await window.studio.save(project.example, inputs)
      if (path) setSaved('已导出 ' + path)
    } catch (e) { fail((e as Error).message) }
    finally { setSaving(false) }
  }

  return (
    <StickToBottomContext.Provider value={scroll}>
      <aside data-chat-drop="" className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-panel)]">
        <div className="flex h-10 shrink-0 items-center px-2">
          <ConversationTitle key={active.id} sessionId={active.id} title={active.title} pinned={false} unread={false} running={busy}
            onRename={(id, title) => setThreads(list => list.map(t => t.id === id ? { ...t, title } : t))}
            onNew={() => select(newThread())} history={{ sessions: threads, running: new Set(pending ? [active.id] : []),
              onSelectSession: id => select(threads.find(t => t.id === id)!) }} />
        </div>
        <div ref={scroll.viewportRef} data-conversation-viewport=""
          className={`flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-4 [overflow-anchor:none] ${turns.length ? 'pt-8 pb-16' : 'justify-center py-4'}`}>
          <div ref={scroll.contentRef} className="mx-auto w-full min-w-0 max-w-[var(--chat-column)] shrink-0">
            {turns.length ? (
              <TurnUndoContext.Provider value={locked ? null : undo}>
                <ProjectConversation turns={turns} liveAssetId={pending?.assetId ?? null} liveActive={!!pending} liveActivity={null} liveTranscript={[]} />
              </TurnUndoContext.Provider>
            ) : (
              <div data-project-starters="" className="mx-auto flex max-w-[360px] flex-col items-center gap-3 text-center">
                <h2 className="text-[17px] font-semibold">{project.title}</h2>
                <div className="flex flex-wrap justify-center gap-2">
                  {['查看当前参数', '跳到第 ' + Math.floor(project.frameCount / 2) + ' 帧',
                    ...(inputs?.regions.some(r => r.name === 'western sky') ? ['把西侧天空的噪声强度改为 0.82'] : [])].map(text =>
                    <CardButton key={text} onClick={() => { editor.current?.setText(text); editor.current?.focus() }}>{text}</CardButton>)}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-[var(--chat-column)] shrink-0 flex-col gap-2 px-4 pb-1.5" data-composer-cards="">
          {error && <Notice tone="error" onClose={() => fail('')}>{error}</Notice>}
          {saved && <Notice onClose={() => setSaved('')}>{saved}</Notice>}
          {parameters !== null && <ComposerCard title="SDK 参数" body={
            <textarea className="w-full resize-none rounded-lg bg-[var(--bg-field)] p-2 font-mono text-xs text-[var(--text)]"
              rows={10} aria-label="SDK 参数 JSON" spellCheck={false} value={parameters}
              disabled={saving} onChange={event => editParameters(event.target.value)} />
          }>
            <CardActions>
              <CardButton disabled={saving} weight="quiet" onClick={() => { editParameters(null); fail('') }}>取消</CardButton>
              <CardButton disabled={saving} weight="primary" onClick={previewParameters}>预览修改</CardButton>
            </CardActions>
          </ComposerCard>}
          {review && <ComposerCard title={review.undo ? '撤销本轮修改？' : '确认参数修改'} role="alertdialog"
            body={changes(review.before, review.after).map(row => <div key={row.label} className="mb-1 break-all">
              <strong>{row.label}</strong>　{row.from} → {row.to}
            </div>)}>
            <CardActions>
              <CardButton disabled={saving} weight="quiet" onClick={() => decide(false)}>{review.undo ? '取消' : '放弃'}</CardButton>
              <CardButton disabled={saving} weight={review.undo ? 'danger' : 'primary'} onClick={() => decide(true)}>{review.undo ? '确认撤销' : '应用修改'}</CardButton>
            </CardActions>
          </ComposerCard>}
          <div className="flex flex-col gap-1">
            <div data-prompt-shell="" className="rounded-[14px] border border-[var(--border)] bg-[var(--chat-composer-bg)] focus-within:border-[var(--border-strong)]">
              <div ref={box} data-composer-line={oneLine ? 'one' : 'tall'} className="openfilm-composer-line">
                <div data-composer-start="">
                  <ComposerAction label="编辑 SDK 参数" disabled={locked} onClick={openParameters}>
                    <SlidersHorizontal size={16} />
                  </ComposerAction>
                </div>
                <div data-composer-words="">
                  <PromptEditor ref={editor} key={active.id} defaultValue="" references={[]} onChange={({ text }) => setDraft(text)}
                    onSubmit={send} disabled={!!pending} removeLabel="移除" placeholder={provider === 'local' ? '输入本地指令' : '描述想做的修改'}
                    minHeight={22} maxHeight={158} contentClassName="text-[13.5px] leading-[22px] text-[var(--text)]" />
                </div>
                <div data-composer-end="">
                  {pending ? <ComposerAction label="停止" look="stop" onClick={() => {
                    running.current?.abort()
                    void window.studio.cancel().catch(e => fail(e.message))
                  }}>
                    <Square size={11} fill="currentColor" />
                  </ComposerAction> : <ComposerAction label="发送" look="send" shortcut="Enter" data-composer-action="" onClick={send} disabled={locked || !draft.trim()}>
                    <ArrowUp size={17} strokeWidth={2.2} />
                  </ComposerAction>}
                </div>
              </div>
            </div>
            <div className="openfilm-composer-foot">
              <CardButton weight="quiet" onClick={exportDraft} disabled={locked}><Download size={14} />导出 JSON</CardButton>
              <div data-composer-model="">
                <Popover open={menu} onOpenChange={setMenu} align="end" placement="top" bare trigger={
                  <CardButton weight="quiet" aria-expanded={menu} onClick={() => setMenu(!menu)} disabled={locked}>
                    {provider !== 'local' && <AgentIcon id={provider} size={14} />}{providers[provider]}<ChevronDown size={13} />
                  </CardButton>}>
                  <div className="of-menu w-60">
                    {(Object.keys(providers) as Provider[]).map(id => {
                      const enabled = id === 'local' || agents.some(a => a.id === id && a.available)
                      return <ChoiceRow key={id} selected={id === provider} label={providers[id]}
                        description={id === 'local' ? '仅在本机执行' : enabled ? '通过本机 CLI 发送参数和对话' : '未检测到可用的登录'}
                        onPick={enabled ? () => { choose(id); setMenu(false) } : undefined} />
                    })}
                  </div>
                </Popover>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </StickToBottomContext.Provider>
  )
}
