import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { apply, createActions, inspect } from '../plugins/lsp/actions.mjs'

const RETIRED_DIR = ['apps', 'studio'].join('/')

async function makeMockValidator(dir) {
  const script = join(dir, 'mock-validate')
  const log = join(dir, 'calls.jsonl')
  await writeFile(
    script,
    `#!${process.execPath}
const fs = require('node:fs')
const msg = JSON.parse(fs.readFileSync(0, 'utf8'))
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(msg) + '\\n')
const frames = msg.frames ?? 124
const validFrames = Number.isInteger(frames) && frames >= 124 && frames <= 345 && (frames - 5) % 17 === 0
if (!validFrames) {
  console.log(JSON.stringify({ error: 'frames: invalid H3 frame count' }))
  process.exit(0)
}
const templates = {
  harbor: {
    capability: 'change-setting',
    inputs: {
      prompt: 'Harbor fireworks',
      resolution: '1344x768',
      target_region: [0.25, 0.01, 0.75, 1.0],
      protect: [],
      regions: [{ name: 'western sky', box: [0, 0.1, 0.4, 0.5], noise: 0.98 }],
      path: [],
    },
  },
  'night-mail': {
    capability: 'reframe',
    inputs: {
      prompt: 'Follow crane',
      resolution: '1344x768',
      target_region: [0.4, 0.1, 0.9, 1.0],
      protect: [],
      regions: [],
      path: [[0, 0.5, 0.5], [1, 0.47, 0.49]],
    },
  },
  'move-object': {
    capability: 'move-object',
    inputs: {
      prompt: 'Move subject',
      resolution: '1344x768',
      target_region: [0.79, 0.62, 0.85, 0.72],
      framing: 'strict',
      goal: {
        min_span_x: 0.5,
        direction: 'left',
        targets: [{ seconds: 3.0, xy: [0.12, 0.13], tolerance_px: 12 }],
      },
      path: [[0, 0.82, 0.67], [1, 0.44, 0.4]],
      angles: [],
      scales: [],
      camera_offsets: [],
    },
  },
}
const entry = templates[msg.example]
if (!entry) {
  console.log(JSON.stringify({ error: 'Unknown example.' }))
  process.exit(0)
}
const inputs = msg.inputs ? { ...entry.inputs, ...msg.inputs } : { ...entry.inputs }
if (msg.example === 'harbor' && inputs.resolution === '384x256') {
  console.log(JSON.stringify({ error: 'attention patch box exceeds requested resolution' }))
  process.exit(0)
}
if (msg.rebound) {
  if (msg.rebound.contact_frame >= frames - 1) {
    console.log(JSON.stringify({ error: 'Rebound: contact_frame must be strictly inside the clip' }))
    process.exit(0)
  }
  inputs.path = Array.from({ length: frames }, (_, i) => [
    i / (frames - 1),
    i === msg.rebound.contact_frame ? msg.rebound.contact[0] : msg.rebound.start[0],
    i === msg.rebound.contact_frame ? msg.rebound.contact[1] : msg.rebound.start[1],
  ])
}
if (msg.example === 'move-object' && inputs.goal && inputs.goal.direction === 'left') {
  const startX = inputs.path[0][1]
  const endX = inputs.path.at(-1)[1]
  if (endX >= startX) {
    console.log(JSON.stringify({ error: 'planned motion failed: expected left motion' }))
    process.exit(0)
  }
}
console.log(JSON.stringify({
  capability: entry.capability,
  version: '0.1.0',
  model: 'MiniMaxAI/MiniMax-H3',
  frames,
  steps: entry.capability === 'change-setting' ? 30 : 0,
  digest: '0'.repeat(64),
  inputs,
  ...(msg.example === 'move-object' ? { motion_frames: [0, frames] } : {}),
}))
`,
  )
  await chmod(script, 0o700)
  return { script, log }
}

const memoryAtomic = () => {
  const written = []
  return {
    written,
    atomic: {
      holding: async (_file, fn) => fn(),
      writeAtomic: async (file, text) => {
        written.push(file)
        await writeFile(file, text)
      },
    },
  }
}

test('plugin manifest exposes strict H3 fields, variable frames, and closed schemas', () => {
  const manifest = JSON.parse(readFileSync('plugins/lsp/plugin.json', 'utf8'))
  const { inspect: inspectAction, apply: applyAction } = manifest.extensions['dev.openfilm'].actions
  for (const action of [inspectAction, applyAction]) {
    assert.equal(action.input.additionalProperties, false)
    assert.deepEqual(action.input.properties.frames, { type: 'integer', minimum: 124, maximum: 345 })
    assert.equal(action.input.properties.rebound.additionalProperties, false)
    assert.equal(action.input.properties.rebound.properties.contact_frame.maximum, 343)
    const patch = action.input.properties.patch
    assert.equal(patch.additionalProperties, false)
    for (const field of ['goal', 'framing', 'angles', 'scales', 'camera_offsets', 'resolution', 'path', 'target_region']) {
      assert.ok(field in patch.properties, `missing patch.${field}`)
    }
    assert.equal(patch.properties.goal.additionalProperties, false)
    assert.equal(patch.properties.goal.properties.targets.items.additionalProperties, false)
  }
})

test('actions ignore ambient LSP_VALIDATOR env and reject symlinked validators', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lsp-plugin-sec-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { script } = await makeMockValidator(root)
  const link = join(root, 'validator-link')
  await symlink(script, link)

  // Ambient env var must never be consulted by shipped plugin code.
  const prev = process.env.LSP_VALIDATOR
  process.env.LSP_VALIDATOR = script
  t.after(() => {
    if (prev === undefined) delete process.env.LSP_VALIDATOR
    else process.env.LSP_VALIDATOR = prev
  })
  const ambient = await inspect({ example: 'harbor' }, { project: root })
  assert.equal(ambient.ok, false)
  assert.match(ambient.lines[0], /validator could not run/i)

  // Explicit symlinked validatorPath is rejected via lstatSync.
  const symlinked = await inspect({ example: 'harbor' }, { project: root }, { validatorPath: link })
  assert.equal(symlinked.ok, false)
  assert.match(symlinked.lines[0], /regular file/i)
})

test('actions clear template goal on custom path or rebound unless patch.goal is supplied, and support variable H3 frames', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lsp-plugin-unit-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const { script, log } = await makeMockValidator(root)
  const { written, atomic } = memoryAtomic()
  const actions = createActions({ validatorPath: script, atomic })
  const fsProject = await mkdtemp(join(root, 'proj-'))

  // 1. Custom rightward path replaces move-object template trajectory and clears inherited leftward template goal.
  const customRight = {
    example: 'move-object',
    patch: {
      target_region: [0.1, 0.4, 0.2, 0.6],
      path: [[0, 0.15, 0.5], [1, 0.85, 0.5]],
      framing: 'clip',
      angles: [10],
      scales: [1.2],
    },
  }
  const applied = await actions.apply(customRight, { project: fsProject })
  assert.equal(applied.ok, true, applied.lines?.join('\n'))
  assert.equal(applied.data.inputs.goal, null)
  assert.equal(applied.data.inputs.framing, 'clip')
  assert.deepEqual(applied.data.inputs.angles, [10])
  assert.equal(written.length, 1)

  // 2. Explicit patch.goal is preserved (and validated — contradicting goal fails!).
  const badGoal = await actions.inspect(
    {
      example: 'move-object',
      patch: {
        target_region: [0.1, 0.4, 0.2, 0.6],
        path: [[0, 0.15, 0.5], [1, 0.85, 0.5]],
        goal: { direction: 'left', min_span_x: 0.5 },
      },
    },
    { project: fsProject },
  )
  assert.equal(badGoal.ok, false)
  assert.match(badGoal.lines[0], /expected left motion/)

  // 3. Rebound with 192 frames works cleanly without inheriting template goal.
  const rebound192 = await actions.apply(
    {
      example: 'move-object',
      frames: 192,
      patch: { target_region: [0.7, 0.6, 0.8, 0.7] },
      rebound: { start: [0.15, 0.5], contact: [0.85, 0.5], contact_frame: 150 },
    },
    { project: fsProject },
  )
  assert.equal(rebound192.ok, true, rebound192.lines?.join('\n'))
  assert.equal(rebound192.data.frames, 192)
  assert.equal(rebound192.data.inputs.path.length, 192)
  assert.equal(rebound192.data.inputs.goal, null)

  // 4. Resolution patch is delegated to SDK: allowed on reframe (night-mail), rejected on harbor.
  const reframe384 = await actions.apply(
    { example: 'night-mail', frames: 243, patch: { resolution: '384x256' } },
    { project: fsProject },
  )
  assert.equal(reframe384.ok, true, reframe384.lines?.join('\n'))
  assert.equal(reframe384.data.frames, 243)
  assert.equal(reframe384.data.inputs.resolution, '384x256')

  const harbor384 = await actions.inspect(
    { example: 'harbor', patch: { resolution: '384x256' } },
    { project: fsProject },
  )
  assert.equal(harbor384.ok, false)
  assert.match(harbor384.lines[0], /attention patch box/)

  // 5. Invalid H3 frame count fails closed.
  const badFrames = await actions.inspect({ example: 'night-mail', frames: 130 }, { project: fsProject })
  assert.equal(badFrames.ok, false)
  assert.match(badFrames.lines[0], /invalid H3 frame count/)

  // 6. Symlinked project draft is rejected via O_NOFOLLOW.
  const outside = join(root, 'outside.json')
  await writeFile(outside, JSON.stringify({ prompt: 'secret' }))
  const symProject = await mkdtemp(join(root, 'sym-'))
  await symlink(outside, join(symProject, 'lsp-inputs.json'))
  const symResult = await apply({ example: 'night-mail', patch: { prompt: 'x' } }, { project: symProject }, { validatorPath: script, atomic })
  assert.equal(symResult.ok, false)
  assert.match(symResult.lines[0], /regular JSON file/)
  assert.equal(JSON.parse(await readFile(outside, 'utf8')).prompt, 'secret')

  // Verify validator was actually invoked and never saw a leaked template goal on custom path.
  const calls = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  const customCall = calls.find(c => c.inputs?.framing === 'clip')
  assert.ok(customCall)
  assert.equal(customCall.inputs.goal, null)
})

test('static guard: retired studio surface is completely removed from repo code and config', () => {
  assert.equal(existsSync(RETIRED_DIR), false, `${RETIRED_DIR} must remain removed`)
  const roots = ['apps', 'scripts', 'services', 'plugins', 'tests', '.github']
  const singleFiles = ['package.json', 'tsconfig.json', '.mergify.yml']
  const violations = []

  function scanFile(filePath) {
    const text = readFileSync(filePath, 'utf8')
    if (text.includes(RETIRED_DIR)) violations.push(filePath)
  }

  function walk(dir) {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '__pycache__' || entry.name.startsWith('.DS_Store')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) scanFile(full)
    }
  }

  for (const dir of roots) walk(resolve(dir))
  for (const file of singleFiles) if (existsSync(file)) scanFile(resolve(file))
  assert.deepEqual(violations, [], `Unexpected references to retired ${RETIRED_DIR}: ${violations.join(', ')}`)
})
