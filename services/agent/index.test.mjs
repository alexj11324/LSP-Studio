import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { discoverAgents, runAgent } from './index.mjs'

const bin = await mkdtemp(join(tmpdir(), 'lsp-cli-test-'))
const originalPath = process.env.PATH
const context = { title: '海港', fps: 24, frame: 1, frameCount: 124, capability: 'change-setting', inputs: { prompt: 'Harbor' } }
const history = [{ role: 'user', content: '先看开头' }, { role: 'assistant', content: '好的' }]
const run = (message, provider = 'codex', signal) => runAgent({ provider, message, history, context, signal })

// Exercise real process boundaries without a network request or any local account.
async function install(id, login) {
  await writeFile(join(bin, id), `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
const codex = ${id === 'codex'}
if (args.includes('status')) {
  console.error(${JSON.stringify(id === 'codex' ? login : '')})
  if (!codex) console.log(${JSON.stringify(login)})
  process.exit(0)
}
const stdin = fs.readFileSync(0, 'utf8')
const { message, history, context } = JSON.parse(stdin.split('\\n').at(-1))
if (args.includes(message) || context.frame !== 1 || history.length !== 2 ||
    process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY) process.exit(2)
if (codex) {
  if (!args.includes('--ignore-user-config') || !args.includes('shell_tool') ||
      !args.includes('read-only') || !args.includes('--no-subagents')) process.exit(3)
  JSON.parse(fs.readFileSync('response.json'))
} else if (!args.includes('--safe-mode') || !args.includes('--strict-mcp-config') ||
    args[args.indexOf('--tools') + 1] !== '' || !args.includes('--no-session-persistence')) process.exit(4)
if (message === 'wait') {
  fs.writeFileSync(__dirname + '/pid', String(process.pid))
  setInterval(() => {}, 10000)
} else if (message === 'error') {
  console.error('private diagnostic')
  process.exit(5)
} else if (message === 'bad') console.log('private diagnostic')
else console.log(codex ? message : JSON.stringify({structured_output: JSON.parse(message)}))
`, { mode: 0o700 })
}

before(() => { process.env.PATH = bin })
after(async () => {
  process.env.PATH = originalPath
  await rm(bin, { recursive: true, force: true })
})

const login = async () => {
  await install('codex', 'Logged in using ChatGPT')
  await install('claude', JSON.stringify({ loggedIn: true, apiProvider: 'firstParty', authMethod: 'claude.ai' }))
}

test('offers only authenticated subscriptions and never submits to API key sessions', async () => {
  await install('codex', 'Logged in using an API key')
  await install('claude', JSON.stringify({ loggedIn: true, apiProvider: 'firstParty', authMethod: 'api_key' }))
  assert.deepEqual(await discoverAgents(), [{ id: 'codex', available: false }, { id: 'claude', available: false }])
  for (const id of ['codex', 'claude']) await assert.rejects(run('bad', id), /订阅账号/)
  await assert.rejects(run('bad', 'other'), /不支持/)
  await login()
  assert.deepEqual(await discoverAgents(), [{ id: 'codex', available: true }, { id: 'claude', available: true }])
})

test('runs both CLIs with serialized history and returns only changed fields', async () => {
  await login()
  const seek = { reply: '跳转', action: 'seek', frame: 12 }
  assert.deepEqual(await run(JSON.stringify({ ...seek, patch: null })), seek)
  const edit = { reply: '修改提示词', action: 'edit', patch: { prompt: 'Red harbor' } }
  assert.deepEqual(await run(JSON.stringify({ ...edit, patch: { ...edit.patch, path: null } }), 'claude'), edit)
})

test('rejects unsafe or invalid responses and redacts provider diagnostics', async () => {
  await login()
  for (const payload of [
    { action: 'seek', frame: 124 }, { action: 'edit', patch: { resolution: '384x256' } },
    { action: 'edit', patch: { path: [] } }, { action: 'play', patch: { prompt: 'oops' } },
    { action: 'edit', patch: {} }, { action: 'shell' },
  ]) await assert.rejects(run(JSON.stringify({ reply: 'ok', ...payload })), /无效/)
  await assert.rejects(run('bad'), /无效/)
  await assert.rejects(run('error'), error => /调用失败/.test(error.message) && !error.message.includes('private'))
  await install('claude', 'private diagnostic')
  await assert.rejects(run('bad', 'claude'), /无法确认/)
})

test('aborting terminates the CLI before rejecting', async () => {
  await login()
  const controller = new AbortController()
  const exited = assert.rejects(run('wait', 'codex', controller.signal), { name: 'AbortError' })
  let pid
  for (let i = 0; i < 100 && !pid; i++) {
    await delay(25)
    pid = Number(await readFile(join(bin, 'pid'), 'utf8').catch(() => ''))
  }
  controller.abort()
  await exited
  assert.ok(pid)
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' })
})

test('enforces an internal timeout even without caller cancellation', async t => {
  await login()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  t.mock.method(AbortSignal, 'timeout', ms => timeout(ms === 90_000 ? 450 : ms))
  await assert.rejects(run('wait'), { name: 'TimeoutError' })
})
