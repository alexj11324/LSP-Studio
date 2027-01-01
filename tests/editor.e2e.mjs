// The upstream OpenFilm shell and the real SDK run against a fresh local app profile.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'

test('OpenFilm editor seeks from chat, validates a change, exports, then reverts that turn', async (t) => {
  const profile = await mkdtemp(join(tmpdir(), 'lsp-editor-test-'))
  const packaged = process.env.STUDIO_PATH
  const app = await electron.launch({
    executablePath: packaged || resolve('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
    args: ['--user-data-dir=' + profile, ...(packaged ? [] : ['apps/openfilm/main.mjs'])],
    env: { ...process.env, LSP_EDITOR_TEST: '1', LSP_STUDIO_PORT: '0' },
    timeout: 40000,
  })
  t.after(async () => {
    await app.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  })
  const page = await app.firstWindow({ timeout: 35000 })
  const problems = []
  page.on('pageerror', (e) => problems.push(e.name))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text().split(':')[0].slice(0, 60))
  })
  page.setDefaultTimeout(15000)
  const chat = page.locator('#of-chat')
  const box = chat.locator('[contenteditable=true]').first()
  const button = (name) => chat.getByRole('button', { name, exact: true }).first()
  const send = async (text) => {
    await box.fill(text)
    await box.press('Enter')
  }
  await box.waitFor()
  await page.getByText('harbor.mp4').first().waitFor()
  await page.getByText('00:00:05:04', { exact: false }).first().waitFor()
  await button('本地指令').waitFor()
  await send('跳到第 62 帧')
  await page.getByText('00:00:02:14', { exact: false }).first().waitFor()
  await send('把西侧天空的噪声强度改为 0.82')
  await button('应用修改').waitFor()
  if (process.env.STUDIO_SCREENSHOTS)
    await page.screenshot({ path: join(process.env.STUDIO_SCREENSHOTS, 'OpenFilm-editor.png'), scale: 'css' })
  await button('应用修改').click()
  await chat.getByText('已保存草稿', { exact: false }).waitFor()
  async function save(file) {
    // Native selection alone is stubbed. Bytes are validated and written via the desktop host.
    const output = join(profile, file)
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ filePath, canceled: false })
    }, output)
    await button('导出 JSON').click()
    await chat.getByText('已导出 ' + file).waitFor()
    return JSON.parse(await readFile(output, 'utf8')).regions.map((r) => r.noise)
  }
  assert.deepEqual(await save('edited.json'), [0.82, 0.97])
  await chat.getByText('已保存草稿', { exact: false }).hover()
  await button('撤销').click()
  await button('确认撤销').click()
  await chat.getByText('已撤销', { exact: false }).first().waitFor()
  assert.deepEqual(await save('restored.json'), [0.98, 0.97])
  await button('编辑 SDK 参数').click()
  assert.equal(JSON.parse(await chat.getByLabel('SDK 参数 JSON').inputValue()).regions[0].noise, 0.98)
  await button('取消').click()
  // An unrelated project must never edit or export the first example's inputs.
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('lsp:playhead', { detail: { projectId: 'unbound', frame: 0 } }))
  })
  await chat.getByText(/当前项目尚未关联 LSP 参数/).waitFor()
  assert.equal(await button('导出 JSON').count(), 0)
  assert.deepEqual(problems, [])
})
