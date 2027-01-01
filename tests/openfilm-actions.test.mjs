import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'

const source = resolve(process.env.OPENFILM_SOURCE || '.build/of-source')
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
  assert.throws(() => apply({ resolution: '384x256' }), { status: 2 })
  assert.deepEqual(JSON.parse(await readFile(file)), original.inputs)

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
