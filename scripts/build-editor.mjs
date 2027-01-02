// Build OpenFilm's original desktop app. Keep its renderer and native IPC together.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const revision = 'e5d80d05a806511596d98d7f727a4e4ce8b1c137'
const digest = '462a5adedb14e7f051e19e694fcef8b50a61c0e93912585fc3dd0ccb333d652f'
const run = (cmd, args, cwd = process.cwd(), env = process.env) =>
  execFileSync(cmd, args, { cwd, env, stdio: 'inherit' })

if (process.platform !== 'darwin' || process.arch !== 'arm64')
  throw Error('Build LSP Desktop on an Apple silicon Mac.')

mkdirSync('.build', { recursive: true })
const archive = resolve('.build/openfilm-source.tar.gz')
const link = resolve('.build/openfilm')
if (!existsSync(link)) {
  if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(link)
  symlinkSync(mkdtempSync(join(tmpdir(), 'lsp-openfilm-')), link)
}
const root = realpathSync(link)
const desktop = join(root, 'apps/desktop')
const pnpm = ['exec', '--yes', '--package=pnpm@9.15.9', '--', 'pnpm']
if (!existsSync(archive)) {
  const bytes = execFileSync('gh', ['api', 'repos/openfilm/openfilm/tarball/' + revision],
    { maxBuffer: 150 * 1024 * 1024 })
  if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error('Unexpected OpenFilm archive')
  writeFileSync(archive, bytes, { flag: 'wx' })
}
if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== digest)
  throw Error('Unexpected OpenFilm archive')
run('tar', ['-xzf', archive, '--strip-components=1', '-C', root])
run('npm', [...pnpm, 'install', '--frozen-lockfile', '--ignore-scripts'], root)

// Extend Cut and Screening at their preview slots, leaving the project's export untouched.
const components = join(root, 'plugins/cut/src/components')
for (const file of ['MotionGuide.tsx', 'motion-path.ts'])
  copyFileSync(join('apps/openfilm', file), join(components, file))
const view = join(components, 'ProjectView.tsx')
let project = readFileSync(view, 'utf8')
for (const [anchor, addition] of [
  ["import { SafeArea } from './SafeArea';", "import { MotionGuide, useMotionGuide } from './MotionGuide';"],
  ['const waveEpoch = React.useRef(Date.now());', "  const lspMotion = useMotionGuide(folder, mtimeOf.get('lsp-motion.json'), mtimeOf.get('lsp-review.json'), durationBlocks, selectedClips);"],
  ['{safeArea ? <SafeArea /> : null}', '                            {lspMotion.guide && !pickedMedia ? <MotionGuide key={lspMotion.guide.clip.clipId} guide={lspMotion.guide} preview={preview} clock={clock} stage={shownStage} timeMs={timeMs} /> : null}'],
  ['<ViewerZoomButton store={viewerZoom} />', '                      {lspMotion.button}'],
]) project = replaceOnce(project, anchor, anchor + '\n' + addition)
writeFileSync(view, project)
const screening = join(root, 'plugins/screening/src')
const liveFilm = join(screening, 'use-live-film.ts')
writeFileSync(liveFilm, replaceOnce(readFileSync(liveFilm, 'utf8'), 'folder: frame.folder, title: frame.title,',
  "motionStamp: rawListing?.others?.find(f => f.path === 'lsp-motion.json')?.mtime, reviewStamp: rawListing?.others?.find(f => f.path === 'lsp-review.json')?.mtime, folder: frame.folder, title: frame.title,"))
const chat = join(screening, 'index.tsx')
let player = readFileSync(chat, 'utf8')
player = replaceOnce(player, "import { VIEW_BAR_H } from './ViewBar';",
  "import { VIEW_BAR_H } from './ViewBar';\nimport { MotionGuide, useScreeningGuide } from '../../cut/src/components/MotionGuide';")
player = replaceOnce(player, 'const blocksRef = React.useRef(blocks);',
  'const blocksRef = React.useRef(blocks);\n  const motion = useScreeningGuide(folder, live.motionStamp, live.reviewStamp, blocks.picture, time);')
player = replaceOnce(player, 'picture={{ ...live.picture, alsoAt: cover.serve }}',
  'picture={{ ...live.picture, alsoAt: cover.serve, children: motion.guide && !cover.live ? <MotionGuide key={motion.guide.clip.clipId} guide={motion.guide} preview={preview} clock={motion.clock} stage={stage} timeMs={time.get()*1000} /> : null }}')
player = replaceOnce(player, '<SpeedMenu rate={speed}', '{motion.button}\n              <SpeedMenu rate={speed}')
writeFileSync(chat, player)
// OpenFilm already computes object-fit and the clip transform in its isolated stage.
const stage = join(root, 'plugins/film/server/stage.js')
writeFileSync(stage, replaceOnce(readFileSync(stage, 'utf8'), 'across: [M.a, M.b], down: [M.c, M.d]',
  'across: [M.a, M.b], down: [M.c, M.d], lspFrame: [M.a*c.w, M.b*c.w, M.c*c.h, M.d*c.h, M.e, M.f]'))

const env = { ...process.env, NODE_OPTIONS: '--max-old-space-size=3456',
  RAYON_NUM_THREADS: '2', UV_THREADPOOL_SIZE: '3', GOMAXPROCS: '2' }
if (!process.argv.includes('--package')) {
  run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'shell/vite.config.ts'], desktop, env)
  console.log(join(desktop, 'shell/dist'))
  process.exit()
}

const name = 'LSP Desktop'
const bundle = 'com.alexjiang.lsp-studio.desktop'
const icon = resolve('.build/icon')
run('bash', ['scripts/icon.sh', icon])

function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw Error('Review upstream packaging change at ' + before)
  return source.replace(before, () => after)
}
let flavor = readFileSync(join(desktop, 'src/flavor.mjs'), 'utf8')
flavor = replaceOnce(flavor, "productName: 'OpenFilm Preview', bundleId: 'dev.openfilm.desktop.preview', studioPort: 4777,",
  "productName: '" + name + "', bundleId: '" + bundle + "', studioPort: 49642,")
flavor = replaceOnce(flavor, "studioHome: join(homedir(), '.openfilm-preview'), library: null, sharedHome: join(homedir(), '.openfilm'),",
  "studioHome: join(homedir(), '.lsp-studio'), library: join(homedir(), 'Movies', 'LSP Studio', 'Projects'), sharedHome: null,")
const flavorFile = resolve('.build/flavor.mjs')
writeFileSync(flavorFile, flavor)

let release = readFileSync(join(desktop, 'scripts/release.mjs'), 'utf8')
for (const [before, after] of [
  ["preview ? 'OpenFilm Preview' : 'OpenFilm'", "preview ? '" + name + "' : 'OpenFilm'"],
  ["preview ? 'dev.openfilm.desktop.preview' : 'dev.openfilm.desktop'", "preview ? '" + bundle + "' : 'dev.openfilm.desktop'"],
  ["protocols: [{ name: NAME, schemes: [preview ? 'openfilm-preview' : 'openfilm'] }]", "protocols: []"],
  ["icon: join(desktop, 'build/icon.icns')", "icon: " + JSON.stringify(join(icon, 'AppIcon.icns'))],
  ["{ mac: ['dmg', 'zip'] }", "{ mac: ['zip'] }"],
  ["mac ? ['dmg', 'zip'] : linux", "mac ? ['zip'] : linux"],
  ["const unpacked = nodeProgramFiles(stage, NODE_ENTRIES);", [
    "cpSync(" + JSON.stringify(flavorFile) + ", join(stage, 'src/flavor.mjs'));",
    "cpSync(" + JSON.stringify(resolve('plugins/lsp')) + ", join(stage, 'node_modules/openfilm/plugins/lsp'), { recursive: true });",
    "const unpacked = nodeProgramFiles(stage, NODE_ENTRIES);",
  ].join('\n')],
  ["extraResources: [{ from: runtime, to: 'runtime' }]", "extraResources: [{ from: runtime, to: 'runtime' }, " +
    JSON.stringify({ from: resolve('.build/resources/sdk'), to: 'lsp/sdk' }) + ", " +
    JSON.stringify({ from: resolve('LICENSE'), to: 'lsp/LICENSE' }) + "]"],
]) release = replaceOnce(release, before, after)

const script = join(desktop, 'scripts/lsp-release.mjs')
writeFileSync(script, release)
run('npm', [...pnpm, 'exec', 'node', script, '--preview', '--unsigned'], desktop, env)

const build = join(desktop, '.release/arm64/out')
const output = resolve('out')
const app = name + '.app'
const zip = name.replace(' ', '-') + '-' + JSON.parse(readFileSync(join(desktop, 'package.json'))).version + '-arm64-mac.zip'
mkdirSync(output, { recursive: true })
const next = join(output, app + '.next')
rmSync(next, { recursive: true, force: true })
cpSync(join(build, 'mac-arm64', app), next, { recursive: true, verbatimSymlinks: true })
run('codesign', ['--verify', '--strict', '--deep', next])
rmSync(join(output, app), { recursive: true, force: true })
renameSync(next, join(output, app))
copyFileSync(join(build, zip), join(output, 'LSP-Desktop-arm64.zip'))
console.log(join(output, app))
