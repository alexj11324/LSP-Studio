import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { holding, writeAtomic } from 'openfilm/kernel/server/atomic'

const validator = process.env.LSP_VALIDATOR ||
  fileURLToPath(new URL('../../../../../lsp/sdk/lsp-validate', import.meta.url))

function validate(example, inputs, signal, rebound) {
  const message = JSON.stringify({ example, inputs, rebound })
  if (Buffer.byteLength(message) > 64_000) throw Error('LSP inputs are too large.')
  return new Promise((resolve, reject) => {
    const child = execFile(validator, [], { signal, timeout: 15_000, maxBuffer: 256_000, env: {} }, (error, stdout) => {
      if (error) return reject(Error('The bundled LSP SDK validator could not run.'))
      try {
        const result = JSON.parse(stdout)
        if (result.error) return reject(Error(result.error))
        if (!result.inputs || !result.digest) throw Error()
        resolve(result)
      } catch {
        reject(Error('Invalid LSP SDK response.'))
      }
    })
    child.stdin.on('error', () => reject(Error('Could not send inputs to the LSP SDK.')))
    child.stdin.end(message)
  })
}

async function readDraft(file) {
  let handle
  try {
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > 256_000) throw Error()
    return JSON.parse(await handle.readFile('utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw Error('Cannot read the LSP draft as a regular JSON file.')
  } finally {
    await handle?.close()
  }
}

async function run({ example, patch, rebound }, { project, signal }, save) {
  if (!project) return { ok: false, usage: true, lines: ['Run this in an OpenFilm project.'] }
  if (patch?.resolution !== undefined && example !== 'move-object')
    return { ok: false, usage: true, lines: ['Only move-object supports changing the draft resolution.'] }
  if (rebound && (example !== 'move-object' || patch?.path !== undefined))
    return { ok: false, usage: true, lines: ['Rebound requires move-object without a path patch.'] }
  if (save && example === 'move-object' && (!patch?.target_region || !(patch.path || rebound)))
    return { ok: false, usage: true, lines: ['Specify patch.target_region and either patch.path or rebound for this shot.'] }
  const filename = example === 'move-object' ? 'lsp-motion.json' : 'lsp-inputs.json'
  const file = join(project, filename)
  async function work() {
    const draft = await readDraft(file)
    const current = await validate(example, draft, signal)
    let result = current
    if (patch || rebound) {
      const next = { ...current.inputs, ...patch }
      if (rebound) delete next.path
      result = await validate(example, next, signal, rebound)
    }
    if (save) {
      signal?.throwIfAborted()
      await writeAtomic(file, JSON.stringify(result.inputs, null, 2) + '\n')
    }
    const data = { example, source: save || draft !== undefined ? filename : 'template', ...result }
    return { ok: true, lines: [JSON.stringify(data)], data }
  }
  try {
    // Keep the read, SDK check and atomic write together across concurrent chat sessions.
    return await (save ? holding(file, work) : work())
  } catch (error) {
    return { ok: false, lines: [error.code ? `Could not access ${filename}.` : error.message] }
  }
}

export const inspect = (input, context) => run(input, context, false)
export const apply = (input, context) => run(input, context, true)
