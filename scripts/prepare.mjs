import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sdk = resolve(process.env.LSP_SDK || '../LSP-SDK')
const fingerprint = createHash('sha256')
for (const file of [
  'services/sdk/revision',
  'services/sdk/build.sh',
  'services/sdk/validate.py',
  'services/sdk/test.py',
  'scripts/prepare.mjs',
]) {
  fingerprint.update(readFileSync(file))
}
const key = fingerprint.digest('hex')
const dest = resolve('.build/resources')
const stamp = dest + '/stamp'
if (
  existsSync(stamp) &&
  readFileSync(stamp, 'utf8') === key &&
  existsSync(dest + '/sdk/lsp-validate')
)
  process.exit()
const temp = resolve('.build/preparing')
rmSync(temp, { recursive: true, force: true })
mkdirSync(temp, { recursive: true })
execFileSync('bash', ['services/sdk/build.sh', sdk, temp + '/sdk'], { stdio: 'inherit' })
writeFileSync(temp + '/stamp', key)
rmSync(dest, { recursive: true, force: true })
renameSync(temp, dest)
