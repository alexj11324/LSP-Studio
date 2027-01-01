import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { runAgent } from '../../../services/agent/index.mjs'
import { shots, frameCount, fps } from './catalog.mjs'

export const sample = (id) => {
  const shot = shots.find((s) => s.id === id)
  if (!shot) throw Error('未找到对应的 SDK 示例。')
  return shot
}

export async function validate(resources, example, inputs) {
  sample(example)
  const data = JSON.stringify({ example, inputs })
  if (data.length > 64_000) throw Error('参数过长，请缩减后重试。')
  return new Promise((resolve, reject) => {
    const child = execFile(
      join(resources, 'sdk', 'lsp-validate'),
      [],
      { timeout: 15000, maxBuffer: 256_000 },
      (error, stdout) => {
        if (error) return reject(Error('无法启动内置 SDK 校验器，请检查应用是否完整。'))
        try {
          const result = JSON.parse(stdout)
          if (result.error) return reject(Error('SDK 校验未通过 · ' + result.error))
          resolve(result)
        } catch {
          reject(Error('无法读取 SDK 校验结果。'))
        }
      },
    )
    child.stdin.on('error', () => reject(Error('SDK 无法接收参数。')))
    child.stdin.end(data)
  })
}

export async function ask(resources, request, signal) {
  const { example, provider, message, history, inputs, frame } = request
  const { title } = sample(example)
  if (
    !Number.isInteger(frame) ||
    frame < 0 ||
    frame >= frameCount ||
    typeof message !== 'string' ||
    !message.trim() ||
    message.length > 3000 ||
    !Array.isArray(history) ||
    history.length > 12 ||
    history.some(
      (h) =>
        !['user', 'assistant'].includes(h?.role) || typeof h.content !== 'string' || h.content.length > 3000,
    )
  )
    throw Error('对话内容或当前帧无效。')
  const current = await validate(resources, example, inputs)
  signal.throwIfAborted()
  const context = { title, frame, fps, frameCount, capability: current.capability, inputs: current.inputs }
  const plan = await runAgent({
    provider,
    message,
    context,
    history: history.map(({ role, content }) => ({ role, content })),
    signal,
  })
  if (plan.action === 'edit') {
    const proposed = await validate(resources, example, { ...current.inputs, ...plan.patch })
    signal.throwIfAborted()
    return { action: 'edit', reply: plan.reply, inputs: proposed.inputs }
  }
  return plan
}
