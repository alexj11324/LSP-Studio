import assert from 'node:assert/strict'
import {
  cpSync,
  globSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { findPackageJSON } from 'node:module'
import { basename, dirname, isAbsolute, join, relative } from 'node:path'

const [source, dest] = process.argv.slice(2)
assert(
  source && dest && isAbsolute(source) && isAbsolute(dest),
  'Expected absolute upstream and destination paths',
)
const root = realpathSync(source)
const film = join(root, 'packages/openfilm')
const out = join(dest, 'openfilm')
const manifest = (file) => JSON.parse(readFileSync(file, 'utf8'))
const pkg = manifest(join(film, 'package.json'))
assert.equal(pkg.name, 'openfilm')
mkdirSync(dest, { recursive: true })
assert.equal(readdirSync(dest).length, 0, 'Expected an empty destination')

const plugins = join(root, 'plugins')
const exclude = pkg.files.filter((f) => f.startsWith('!')).map((f) => f.slice(1))
function copy(from, to) {
  cpSync(from, to, {
    recursive: true,
    filter(file) {
      const name = basename(file)
      if (name === 'node_modules' || name.startsWith('.') || /\.test\.[cm]?[jt]sx?$/.test(name)) return false
      if (from === plugins && (name === 'test' || name === 'scripts' || /^tsconfig.*\.json$/.test(name)))
        return false
      if (exclude.includes(relative(film, file)) || name.endsWith('.exe')) return false
      assert(!lstatSync(file).isSymbolicLink(), 'Unexpected link: ' + file)
      return true
    },
  })
}

// Use the upstream package inventory, with the renderer built separately.
// src already covers the explicitly listed native helpers. Skip Windows binaries on macOS.
const files = pkg.files.filter(
  (f) => !f.startsWith('!') && !['plugins', 'studio/ui/dist'].includes(f) && !f.startsWith('src/'),
)
for (const file of globSync([...files, 'package.json', 'LICENSE', 'licenses'], { cwd: film, exclude })) {
  copy(join(film, file), join(out, file))
}
copy(plugins, join(out, 'plugins'))

// The pinned pnpm production graph has one version per name. Reject conflicts on upgrades.
const installed = new Map()
function install(file) {
  for (const name of Object.keys(manifest(file).dependencies ?? {})) {
    const path = realpathSync(findPackageJSON(name, file))
    assert(path.startsWith(join(root, 'node_modules') + '/'), 'External dependency: ' + name)
    if (installed.has(name)) {
      assert.equal(installed.get(name), path, 'Conflicting dependency: ' + name)
      continue
    }
    installed.set(name, path)
    copy(dirname(path), join(dest, 'node_modules', name))
    install(path)
  }
}
install(join(film, 'package.json'))
// Plugins have their own package.json and resolve the kernel by its package name.
symlinkSync('../openfilm', join(dest, 'node_modules/openfilm'))
const kernel = findPackageJSON('openfilm', join(out, 'plugins/film/package.json'))
assert.equal(realpathSync(kernel), realpathSync(join(out, 'package.json')))

// LSP_FILM_OFFLINE=1 on the dedicated Studio process disables cloud prefetch and
// service traffic, including HTTP/2. The host still restricts other traffic to loopback.
function patch(file, changes) {
  const path = join(out, 'studio/server', file)
  let text = readFileSync(path, 'utf8')
  for (const [before, after] of changes) {
    assert.equal(text.split(before).length, 2, 'Review upstream change in ' + file + ': ' + before)
    text = text.replace(before, after)
  }
  writeFileSync(path, text)
}
patch('server.mjs', [
  [
    '  void refreshCommunity();',
    `  const offline = process.env.LSP_FILM_OFFLINE === '1';
  if (offline) {
    process.env.OPENFILM_NO_STATS = '1';
    process.env.OPENFILM_NO_UPDATE_CHECK = '1';
  } else void refreshCommunity();`,
  ],
  ['  void listExamples().catch', '  if (!offline) void listExamples().catch'],
  ['  void freshProviders().catch', '  if (!offline) void freshProviders().catch'],
])
patch('service-fetch.mjs', [
  [
    '  async function serviceFetch(input, init = {}) {',
    `  async function serviceFetch(input, init = {}) {
    if (process.env.LSP_FILM_OFFLINE === '1') throw new Error('OpenFilm services are offline');`,
  ],
])
