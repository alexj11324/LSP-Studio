import { execFile } from 'node:child_process'
import { constants, lstatSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const defaultValidator = fileURLToPath(
  new URL('../../../../../lsp/sdk/lsp-validate', import.meta.url),
)

let kernelAtomic
async function resolveAtomic(injected) {
  if (injected) return injected
  return (kernelAtomic ??= await import('openfilm/kernel/server/atomic'))
}

function assertValidatorBinary(binaryPath) {
  let info
  try {
    info = lstatSync(binaryPath)
  } catch {
    throw Error('The bundled LSP SDK validator could not run.')
  }
  if (!info.isFile() || info.isSymbolicLink()) {
    throw Error('The bundled LSP SDK validator must be a regular file.')
  }
  return binaryPath
}

function validate(validatorPath, example, inputs, signal, rebound, frames) {
  const binary = assertValidatorBinary(validatorPath)
  const message = JSON.stringify({ example, inputs, rebound, frames })
  if (Buffer.byteLength(message) > 256_000) throw Error('LSP inputs are too large.')
  return new Promise((resolve, reject) => {
    const child = execFile(
      binary,
      [],
      { signal, timeout: 15_000, maxBuffer: 512_000, env: {} },
      (error, stdout) => {
        if (error) return reject(Error('The bundled LSP SDK validator could not run.'))
        try {
          const result = JSON.parse(stdout)
          if (result.error) return reject(Error(result.error))
          if (!result.inputs || !result.digest) throw Error()
          resolve(result)
        } catch {
          reject(Error('Invalid LSP SDK response.'))
        }
      },
    )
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

async function run(
  { example, frames, patch, rebound },
  { project, signal },
  save,
  { validatorPath = defaultValidator, atomic } = {},
) {
  if (!project) return { ok: false, usage: true, lines: ['Run this in an OpenFilm project.'] }
  if (rebound && (example !== 'move-object' || patch?.path !== undefined))
    return { ok: false, usage: true, lines: ['Rebound requires move-object without a path patch.'] }
  if (save && example === 'move-object' && (!patch?.target_region || !(patch.path || rebound)))
    return {
      ok: false,
      usage: true,
      lines: ['Specify patch.target_region and either patch.path or rebound for this shot.'],
    }
  const filename = example === 'move-object' ? 'lsp-motion.json' : 'lsp-inputs.json'
  const file = join(project, filename)
  async function work(writeAtomic) {
    const draft = await readDraft(file)
    let current
    if (draft === undefined) {
      current = await validate(validatorPath, example, undefined, signal)
    } else if (!patch && !rebound) {
      current = await validate(validatorPath, example, draft, signal, undefined, frames)
    } else {
      try {
        current = await validate(validatorPath, example, draft, signal, undefined, frames)
      } catch (error) {
        if (frames === undefined) throw error
        current = await validate(validatorPath, example, draft, signal)
      }
    }
    let result = current
    if (patch || rebound || (frames !== undefined && draft === undefined)) {
      const next = { ...current.inputs, ...patch }
      if (rebound) delete next.path
      if ((patch?.path !== undefined || rebound) && patch?.goal === undefined && 'goal' in next) {
        next.goal = null
      }
      if (
        example === 'move-object' &&
        draft === undefined &&
        frames !== undefined &&
        frames !== current.frames &&
        patch?.goal === undefined &&
        'goal' in next
      ) {
        next.goal = null
      }
      result = await validate(validatorPath, example, next, signal, rebound, frames)
    }
    if (save) {
      signal?.throwIfAborted()
      await writeAtomic(file, JSON.stringify(result.inputs, null, 2) + '\n')
    }
    const data = { example, source: save || draft !== undefined ? filename : 'template', ...result }
    return { ok: true, lines: [JSON.stringify(data)], data }
  }
  try {
    if (!save) return await work()
    const { holding, writeAtomic } = await resolveAtomic(atomic)
    // Keep the read, SDK check and atomic write together across concurrent chat sessions.
    return await holding(file, () => work(writeAtomic))
  } catch (error) {
    return { ok: false, lines: [error.code ? `Could not access ${filename}.` : error.message] }
  }
}

export function createActions({ validatorPath = defaultValidator, atomic } = {}) {
  return {
    inspect: (input, context) => run(input, context, false, { validatorPath, atomic }),
    apply: (input, context) => run(input, context, true, { validatorPath, atomic }),
  }
}

export const inspect = (input, context, options) =>
  run(input, context, false, {
    validatorPath: options?.validatorPath ?? defaultValidator,
    atomic: options?.atomic,
  })

export const apply = (input, context, options) =>
  run(input, context, true, {
    validatorPath: options?.validatorPath ?? defaultValidator,
    atomic: options?.atomic,
  })
