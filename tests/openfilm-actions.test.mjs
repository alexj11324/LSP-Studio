import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

const source = resolve(process.env.OPENFILM_SOURCE || '.build/openfilm')
const validator = resolve(process.env.LSP_VALIDATOR || '.build/resources/sdk/lsp-validate')
const kernel = join(source, 'packages/openfilm')
const skip = (!process.env.OPENFILM_SOURCE && !existsSync(kernel)) || (!process.env.LSP_VALIDATOR && !existsSync(validator))
  ? 'Build OpenFilm and the LSP validator first' : false

test('native OpenFilm commands validate, save and undo LSP project inputs', { skip }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'lsp-actions-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const app = join(root, 'Resources/app/node_modules/openfilm')
  const project = join(root, '新项目')
  const file = join(project, 'lsp-inputs.json')
  await mkdir(join(project, '.openfilm'), { recursive: true })
  await writeFile(join(project, '.openfilm/id'), 'example-project')
  for (const name of ['package.json', 'openfilm.schema.json', 'product.json', 'SYSTEM_PROMPT.md', 'bin', 'src', 'studio/server', 'studio/client.mjs'])
    await cp(join(kernel, name), join(app, name), { recursive: true })
  await cp('plugins/lsp', join(app, 'plugins/lsp'), { recursive: true })
  await symlink(join(kernel, 'node_modules'), join(app, 'node_modules'))
  await cp(join(source, 'apps/desktop/src/file-changes.mjs'), join(app, 'file-changes.mjs'))
  await symlink(join(source, 'apps/desktop/node_modules/diff'), join(dirname(app), 'diff'))
  await mkdir(join(root, 'Resources/lsp'))
  await symlink(dirname(validator), join(root, 'Resources/lsp/sdk'))
  const env = { HOME: root, OPENFILM_HOME: join(root, 'home'), OPENFILM_NO_UPDATE_CHECK: '1', OPENFILM_NO_STATS: '1' }
  const cli = (...args) => execFileSync(process.execPath, [join(app, 'bin/openfilm.mjs'), ...args], {
    cwd: project, env, encoding: 'utf8', stdio: 'pipe', timeout: 30_000,
  })
  const { checkPlugin } = await import(join(app, 'src/plugin-check.mjs'))
  assert.deepEqual(checkPlugin(join(app, 'plugins/lsp'), { here: true }), {
    name: 'lsp', kind: 'plugin', errors: [], warnings: [],
  })
  assert.match(cli(), /openfilm\/lsp/)
  const commands = cli('actions')
  assert.match(commands, /openfilm lsp inspect.*\[read\]/)
  assert.match(commands, /openfilm lsp apply.*\[write\]/)
  assert.match(cli('skill', 'lsp'), /openfilm lsp inspect/)
  assert.throws(() => cli('lsp', 'apply'), { status: 2 })
  assert.throws(() => cli('lsp', 'inspect', 'unknown'), { status: 2 })
  const inspect = name => JSON.parse(cli('lsp', 'inspect', name))
  assert.equal(inspect('harbor').capability, 'change-setting')
  assert.equal(inspect('harbor-camera').inputs.path.length, 2)
  const original = inspect('night-mail')
  assert.equal(original.inputs.path.length, 4)
  assert.equal(original.source, 'template')
  assert.equal(existsSync(file), false)
  cli('lsp', 'apply', 'night-mail')
  assert.deepEqual(JSON.parse(await readFile(file)), original.inputs)
  assert.equal(inspect('night-mail').source, 'lsp-inputs.json')
  const apply = patch => cli('lsp', 'apply', 'night-mail', '--patch', JSON.stringify(patch))
  assert.throws(() => apply({ path: [] }), { status: 1 })
  assert.equal(JSON.parse(apply({ resolution: '384x256' })).inputs.resolution, '384x256')
  assert.equal(JSON.parse(apply({ resolution: '1344x768' })).inputs.resolution, '1344x768')
  assert.deepEqual(JSON.parse(await readFile(file)), original.inputs)
  assert.throws(
    () => cli('lsp', 'inspect', '--json', JSON.stringify({ example: 'harbor', patch: { resolution: '384x256' } })),
    { status: 1 },
  )

  // Start with a real existing file so undo restores text without using the system trash.
  const { keepTurn, undoTurn } = await import(join(app, 'studio/server/history-turns.mjs'))
  const { changes, holdDir, snapshot, turnBefore } = await import(join(app, 'file-changes.mjs'))
  const { runAction } = await import(join(app, 'src/actions.mjs'))
  const { PLUGINS } = await import(join(app, 'src/plugins.mjs'))
  const action = PLUGINS.find(p => p.id === 'lsp').actions.find(a => a.name === 'apply')
  const turn = 'local:lsp-edit'
  const hold = holdDir(project, turn)
  const before = await snapshot(project, { hold, kept: true })
  const result = await runAction(action, { example: 'night-mail', patch: { prompt: '追随纸鹤' } }, { project })
  assert.deepEqual(result.written, [file])
  assert.deepEqual(inspect('night-mail').inputs, { ...original.inputs, prompt: '追随纸鹤' })
  const diff = await changes(project, before)
  assert.deepEqual(diff.files.map(f => f.path), ['lsp-inputs.json'])
  const files = await turnBefore(before, hold, diff.files)
  assert.equal((await keepTurn(project, turn, { files })).files, 1)
  assert.equal((await undoTurn(project, turn)).restored, 1)
  assert.deepEqual(JSON.parse(await readFile(file)), original.inputs)
  assert.equal(JSON.parse(apply({ prompt: '沿着街道跟拍' })).inputs.prompt, '沿着街道跟拍')
  const cameraDraft = await readFile(file, 'utf8')
  const motionFile = join(project, 'lsp-motion.json')
  const motion = inspect('move-object')
  assert.deepEqual(motion.motion_frames, [0, 124])
  assert.equal(motion.capability, 'move-object')
  const rebound = {
    start: [0.82, 0.67], contact: [0.18, 0.2], contact_frame: 72,
    normal: [1, 0], gravity: 0.12, restitution: 0.65,
  }
  const target_region = [0.76, 0.61, 0.88, 0.73]
  const request = { example: 'move-object', rebound, patch: { target_region, resolution: '384x256' } }
  const preview = JSON.parse(cli('lsp', 'inspect', '--json', JSON.stringify(request)))
  assert.equal(preview.inputs.resolution, '384x256')
  assert.equal(preview.inputs.path.length, 124)
  assert.deepEqual(preview.inputs.path[72].slice(1), rebound.contact)
  assert.equal(existsSync(motionFile), false)
  const jsonApply = value => JSON.parse(cli('lsp', 'apply', '--json', JSON.stringify(value)))
  assert.throws(() => cli('lsp', 'apply', 'move-object'), { status: 2 })
  assert.throws(() => jsonApply({ ...request, patch: {} }), { status: 2 })
  assert.throws(() => jsonApply({ ...request, rebound: undefined }), { status: 2 })
  assert.equal(existsSync(motionFile), false)
  assert.equal(jsonApply(request).source, 'lsp-motion.json')
  assert.deepEqual(preview.inputs.target_region, target_region)
  assert.deepEqual(inspect('move-object').inputs, preview.inputs)
  assert.deepEqual(JSON.parse(await readFile(motionFile)), preview.inputs)
  assert.throws(() => jsonApply({ ...request, patch: { target_region, path: motion.inputs.path } }), { status: 2 })
  assert.throws(() => jsonApply({ ...request, rebound: { ...rebound, normal: [0, 0] } }), { status: 1 })
  assert.throws(() => jsonApply({ ...request, example: 'night-mail' }), { status: 2 })
  assert.deepEqual(JSON.parse(await readFile(motionFile)), preview.inputs)
  const path = [[0, 0.82, 0.67], [0.5, 0.4, 0.4], [1, 0.25, 0.5]]
  const edit = { example: 'move-object', patch: { target_region, path } }
  const motionTurn = 'local:move-object'
  const motionHold = holdDir(project, motionTurn)
  const prior = await snapshot(project, { hold: motionHold, kept: true })
  const moved = await runAction(action, edit, { project })
  assert.deepEqual(moved.written, [motionFile])
  assert.deepEqual(inspect('move-object').inputs.path, path)
  assert.throws(() => jsonApply({ ...edit, patch: { path } }), { status: 2 })
  assert.throws(() => jsonApply({ ...edit, patch: { target_region, path: [] } }), { status: 1 })
  assert.deepEqual(inspect('move-object').inputs.path, path)
  const edits = await changes(project, prior)
  assert.deepEqual(edits.files.map(f => f.path), ['lsp-motion.json'])
  await keepTurn(project, motionTurn, { files: await turnBefore(prior, motionHold, edits.files) })
  assert.equal((await undoTurn(project, motionTurn)).restored, 1)
  assert.deepEqual(JSON.parse(await readFile(motionFile)), preview.inputs)
  assert.equal(await readFile(file, 'utf8'), cameraDraft)

  await writeFile(file, 'broken draft')
  assert.throws(() => apply({ prompt: '不会写入' }), { status: 1 })
  assert.equal(await readFile(file, 'utf8'), 'broken draft')
  await rm(file)
  const outside = join(root, 'other-project.json')
  await writeFile(outside, JSON.stringify(original.inputs))
  await symlink(outside, file)
  assert.throws(() => inspect('night-mail'), { status: 1 })
  assert.throws(() => apply({ prompt: '不会写入' }), { status: 1 })
  assert.equal(await readFile(outside, 'utf8'), JSON.stringify(original.inputs))
})
