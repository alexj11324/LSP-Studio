import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  rmSync,
  cpSync,
  renameSync,
  mkdtempSync,
  symlinkSync,
  lstatSync,
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  realpathSync,
  openSync,
  closeSync,
} from 'node:fs'
import { resolve, join } from 'node:path'

// Pin the desktop shell, chat and editor as one revision. Never modify an upstream checkout.
const revision = 'e5d80d05a806511596d98d7f727a4e4ce8b1c137'
const hash = '462a5adedb14e7f051e19e694fcef8b50a61c0e93912585fc3dd0ccb333d652f'
mkdirSync('.build', { recursive: true })
const link = resolve('.build/of-source')
if (!existsSync(link)) {
  if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(link)
  symlinkSync(mkdtempSync(join(tmpdir(), 'lsp-film-src-')), link)
}
const source = realpathSync(link)
const archive = resolve('.build/openfilm-source.tar.gz')
const installed = join(source, '.lsp-installed')
mkdirSync(source, { recursive: true })
if (!existsSync(installed) || readFileSync(installed, 'utf8') !== revision) {
  if (!existsSync(archive)) {
    const fd = openSync(archive, 'wx')
    try {
      execFileSync('gh', ['api', 'repos/openfilm/openfilm/tarball/' + revision], {
        stdio: ['ignore', fd, 'inherit'],
      })
    } finally {
      closeSync(fd)
    }
  }
  if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== hash)
    throw Error('Unexpected OpenFilm source archive')
  execFileSync('tar', ['-xzf', archive, '--strip-components=1', '-C', source])
  execFileSync(
    'npm',
    [
      'exec',
      '--yes',
      '--package=pnpm@9.15.9',
      '--',
      'pnpm',
      'install',
      '--frozen-lockfile',
      '--ignore-scripts',
    ],
    { cwd: source, stdio: 'inherit' },
  )
  writeFileSync(installed, revision)
}
const desktop = realpathSync(join(source, 'apps/desktop'))
const chat = join(desktop, 'chat/src')
const shell = join(desktop, 'shell')
const cut = join(source, 'plugins/cut/src/components')
function patch(file, pattern, replacement) {
  const text = readFileSync(file, 'utf8')
  if (text.includes(replacement)) return
  if (!text.includes(pattern)) throw Error('Upstream integration point changed in ' + file)
  writeFileSync(
    file,
    text.replace(pattern, () => replacement),
  )
}
mkdirSync(join(chat, 'lsp'), { recursive: true })
for (const name of ['types', 'logic'])
  copyFileSync('apps/studio/src/' + name + '.ts', join(chat, 'lsp', name + '.ts'))
copyFileSync('apps/openfilm/Conversation.tsx', join(chat, 'lsp/Conversation.tsx'))
copyFileSync('apps/openfilm/entry.tsx', join(shell, 'main.tsx'))
copyFileSync('apps/openfilm/transport.ts', join(cut, 'lsp-transport.ts'))
patch(
  join(chat, 'lib/developer.ts'),
  'function start() {',
  'function start() {\n  if (!app?.developer) return;',
)
patch(
  join(cut, 'ProjectView.tsx'),
  'export function ProjectView(',
  "import { useStudioTransport } from './lsp-transport';\nexport function ProjectView(",
)
patch(
  join(cut, 'ProjectView.tsx'),
  '  /** J, K or L pressed',
  '  useStudioTransport(projectId, inFront, timeMs, playing, seek, pause, toggle);\n  /** J, K or L pressed',
)
// OpenFilm publishes its code and reserves its marks. Use the app's own editable layers.
const paths = ['Base', 'Middle', 'Top'].map(
  (layer) =>
    readFileSync('apps/studio/AppIcon.icon/Assets/' + layer + '.svg', 'utf8').match(/<path [^>]+\/>/)[0],
)
const brand =
  'export function BrandLogo({size=18,className}:{size?:number;className?:string}){return <svg width={size} height={size} className={className} viewBox="160 172 704 704" role="img" aria-label="LSP Studio">' +
  paths.join('') +
  '</svg>}'
for (const file of [
  join(chat, 'components/BrandLogo.tsx'),
  join(source, 'packages/openfilm/studio/ui/src/components/BrandLogo.tsx'),
])
  writeFileSync(file, brand)
const plugin = join(source, 'plugins/cut/plugin.json')
const manifest = JSON.parse(readFileSync(plugin, 'utf8'))
const inspector = manifest.extensions['dev.openfilm'].blocks.find((b) => b.id === 'inspector')
if (inspector) {
  inspector.open = false
  writeFileSync(plugin, JSON.stringify(manifest, null, 2))
}
const html = join(shell, 'index.html')
writeFileSync(
  html,
  readFileSync(html, 'utf8')
    .replace('<title>OpenFilm</title>', '<title>LSP Studio</title>')
    .replace(/<link rel="icon"[^>]*>/, ''),
)
execFileSync(
  process.execPath,
  ['--max-old-space-size=3456', 'node_modules/vite/bin/vite.js', 'build', '--config', 'shell/vite.config.ts'],
  {
    cwd: desktop,
    stdio: 'inherit',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      LANG: 'en_US.UTF-8',
      RAYON_NUM_THREADS: '2',
      UV_THREADPOOL_SIZE: '3',
      GOMAXPROCS: '2',
    },
  },
)
// Ship only the generated renderer, notices and offline runtime. The source tree stays in the build cache.
const staged = resolve('.build/editor-next')
rmSync(staged, { recursive: true, force: true })
cpSync(join(shell, 'dist'), staged, { recursive: true })
copyFileSync(join(source, 'LICENSE'), join(staged, 'OpenFilm-LICENSE.txt'))
copyFileSync('LICENSE', join(staged, 'LSP-Studio-LICENSE.txt'))
const rt = resolve('.build/film-runtime-next')
rmSync(rt, { recursive: true, force: true })
execFileSync(process.execPath, ['scripts/stage-film.mjs', realpathSync(source), rt], { stdio: 'inherit' })
for (const [next, final] of [
  [rt, '.build/film-runtime'],
  [staged, '.build/editor'],
]) {
  rmSync(final, { recursive: true, force: true })
  renameSync(next, final)
}
