import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

if (process.platform !== 'darwin' || process.arch !== 'arm64')
  throw Error('Build the macOS app on Apple silicon.')
const editor = process.argv.includes('--editor')
const dir = resolve(editor ? '.build/editor-app' : '.build/app'),
  icon = resolve('.build/icon')
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
for (const target of [dir, icon]) {
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
}
execFileSync('bash', ['scripts/icon.sh', icon], { stdio: 'inherit' })
for (const file of [
  'apps/studio/desktop',
  'services/agent/index.mjs',
  'services/media/import.mjs',
  'LICENSE',
]) {
  cpSync(file, join(dir, file), { recursive: true })
}
if (editor) {
  pkg.main = 'apps/openfilm/main.mjs'
  pkg.productName = 'LSP Studio Editor'
  pkg.name = 'lsp-studio-editor'
  for (const file of ['apps/openfilm/main.mjs', 'apps/openfilm/films.mjs']) cpSync(file, join(dir, file))
}
const { name, main, version, productName, type, license } = pkg
writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, main, version, productName, type, license }))
const notices = []
const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'))
for (const [dep, meta] of Object.entries(packages)) {
  if (!dep || meta.dev || meta.link || !existsSync(dep)) continue
  const files = readdirSync(dep, { withFileTypes: true })
  notices.push(dep.split('node_modules/').at(-1) + ' ' + meta.version)
  for (const file of files.filter((f) => f.isFile() && /^(licen[cs]e|notice)(\.|$)/i.test(f.name)))
    notices.push(readFileSync(join(dep, file.name), 'utf8'))
}
const acknowledgments = resolve('.build/ThirdPartyNotices.txt')
writeFileSync(acknowledgments, notices.join('\n\n'))
const [output] = await packager({
  name: productName,
  appBundleId: editor ? 'com.alexjiang.lsp-studio.editor' : 'com.alexjiang.lsp-studio',
  dir,
  out: resolve('out'),
  platform: 'darwin',
  arch: 'arm64',
  electronVersion: pkg.devDependencies.electron,
  asar: true,
  prune: false,
  overwrite: true,
  extendInfo: {
    CFBundleIconName: 'AppIcon',
    CFBundleIconFile: 'AppIcon.icns',
    LSApplicationCategoryType: 'public.app-category.video',
  },
  extraResource: [
    editor ? resolve('apps/openfilm/server.mjs') : resolve('.build/ui'),
    resolve('.build/resources'),
    join(icon, 'Assets.car'),
    join(icon, 'AppIcon.icns'),
    acknowledgments,
  ],
})
const bundle = join(output, productName + '.app')
if (editor) {
  const resources = join(bundle, 'Contents/Resources')
  cpSync('.build/editor', join(resources, 'editor'), { recursive: true })
  cpSync('.build/film-runtime', join(resources, 'film-runtime'), { recursive: true, verbatimSymlinks: true })
}
// Local development build. Distribution requires a Developer ID and notarization.
execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
execFileSync('codesign', ['--verify', '--strict', '--deep', bundle], { stdio: 'inherit' })
console.log(bundle)
