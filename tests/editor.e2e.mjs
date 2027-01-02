// Inspect the installed bytes and invoke the production toolchain without opening a window.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { desktopArchive } from '../.build/openfilm/apps/desktop/scripts/desktop-notices.mjs'

const app = resolve(process.env.LSP_APP || 'out/LSP Desktop.app')
const resources = join(app, 'Contents/Resources')
const upstream = resolve('.build/openfilm/apps/desktop')
const archive = desktopArchive(resources)

test('the package runs the original OpenFilm entry point and chat IPC with the LSP guide', async () => {
  assert.equal(JSON.parse(archive.read('package.json')).main, 'src/boot.mjs')
  for (const file of ['boot.mjs', 'main.mjs', 'preload.cjs', 'chat-ipc.mjs', 'local-agents-ipc.mjs']) {
    assert.ok(archive.read('src/' + file).equals(await readFile(join(upstream, 'src', file))), file)
  }
  const dist = join(upstream, '.release/arm64/app/shell/dist')
  const names = (await readdir(dist, { recursive: true, withFileTypes: true }))
    .filter(f => f.isFile()).map(f => join(f.parentPath, f.name).slice(dist.length + 1)).sort()
  assert.ok(names.includes('index.html') && names.includes('THIRD_PARTY_LICENSES.txt'))
  const packaged = archive.entries().filter(f => f.startsWith('shell/dist/') && !archive.stat(f).files)
  assert.deepEqual(packaged.sort(), names.map(f => 'shell/dist/' + f))
  assert.ok(packaged.some(f => f.endsWith('.js') && archive.read(f).includes('data-lsp-guide')))
  assert.ok(archive.read('node_modules/openfilm/plugins/film/server/stage.js').includes('lspFrame'))
  for (const path of names) {
    assert.ok(archive.read('shell/dist/' + path).equals(await readFile(join(dist, path))), path)
  }
  console.log(names.length + ' desktop renderer files matched')
})

test('the shipped OpenFilm CLI and SDK edit only the selected project with no developer environment', async t => {
  const home = await mkdtemp(join(tmpdir(), 'lsp-packaged-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const project = join(home, '夜班邮差')
  await mkdir(join(project, '.openfilm'), { recursive: true })
  await writeFile(join(project, '.openfilm/id'), 'sample')
  const node = join(resources, 'runtime/node/node')
  const cli = join(resources, 'app.asar.unpacked/node_modules/openfilm/bin/openfilm.mjs')
  const run = (...args) => execFileSync(node, [cli, ...args], {
    cwd: project, encoding: 'utf8', timeout: 30_000, stdio: 'pipe',
    env: { HOME: home, OPENFILM_HOME: join(home, 'studio'), OPENFILM_NO_UPDATE_CHECK: '1', OPENFILM_NO_STATS: '1' },
  })
  assert.match(run('skill', 'lsp'), /openfilm lsp inspect/)
  const result = (...args) => JSON.parse(run('lsp', ...args))
  assert.equal(result('inspect', 'harbor').capability, 'change-setting')
  assert.equal(result('inspect', 'harbor-camera').inputs.path.length, 2)
  const original = result('inspect', 'night-mail').inputs
  const file = join(project, 'lsp-inputs.json')
  assert.equal(existsSync(file), false)
  const apply = patch => result('apply', 'night-mail', '--patch', JSON.stringify(patch))
  const next = { ...original, prompt: '追随纸鹤' }
  assert.deepEqual(apply({ prompt: next.prompt }).inputs, next)
  assert.throws(() => apply({ path: [] }), { status: 1 })
  assert.deepEqual(JSON.parse(await readFile(file)), next)
  const motion = join(project, 'lsp-motion.json')
  const rebound = { start: [0.82, 0.67], contact: [0.12, 0.13], contact_frame: 72, gravity: 0.12 }
  const request = JSON.stringify({ example: 'move-object', patch: { resolution: '384x256', target_region: [0.79, 0.62, 0.85, 0.72] }, rebound })
  const preview = result('inspect', '--json', request)
  assert.equal(existsSync(motion), false)
  assert.equal(preview.inputs.path.length, 124)
  assert.equal(preview.inputs.resolution, '384x256')
  assert.deepEqual(preview.inputs.path[72].slice(1), rebound.contact)
  result('apply', '--json', request)
  assert.deepEqual(JSON.parse(await readFile(motion)), preview.inputs)
  assert.deepEqual(JSON.parse(await readFile(file)), next)
})
