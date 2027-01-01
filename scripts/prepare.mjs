import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeComparison, makeStrip } from '../services/media/import.mjs'
import { shots } from '../apps/studio/desktop/catalog.mjs'

const sdk = resolve(process.env.LSP_SDK || '../LSP-SDK')
const revision = readFileSync('services/sdk/revision', 'utf8').trim()
const fingerprint = createHash('sha256')
for (const file of [
  'services/sdk/revision',
  'services/media/import.mjs',
  'services/sdk/build.sh',
  'services/sdk/validate.py',
  'scripts/prepare.mjs',
  'apps/studio/desktop/catalog.mjs',
]) {
  fingerprint.update(readFileSync(file))
}
const key = fingerprint.digest('hex')
const dest = resolve('.build/resources')
const stamp = dest + '/stamp'
if (
  existsSync(stamp) &&
  readFileSync(stamp, 'utf8') === key &&
  existsSync(dest + '/sdk/lsp-validate') &&
  shots.every((s) => existsSync(dest + '/media/' + s.id + '.mp4'))
)
  process.exit()
const temp = resolve('.build/preparing')
rmSync(temp, { recursive: true, force: true })
mkdirSync(temp + '/media', { recursive: true })
execFileSync('bash', ['services/sdk/build.sh', sdk, temp + '/sdk'], { stdio: 'inherit' })
for (const name of new Set(shots.flatMap((s) => [s.before, s.after]))) {
  const video = temp + '/' + name + '.mp4'
  writeFileSync(
    video,
    execFileSync('git', ['-C', sdk, 'show', revision + ':docs/assets/' + name + '.mp4'], {
      maxBuffer: 32 * 1024 * 1024,
    }),
  )
  await makeStrip(video, temp + '/media/' + name + '.jpg')
}
for (const s of shots)
  await makeComparison(
    temp + '/' + s.before + '.mp4',
    temp + '/' + s.after + '.mp4',
    temp + '/media/' + s.id + '.mp4',
  )
for (const name of new Set(shots.flatMap((s) => [s.before, s.after]))) rmSync(temp + '/' + name + '.mp4')
writeFileSync(temp + '/stamp', key)
rmSync(dest, { recursive: true, force: true })
renameSync(temp, dest)
