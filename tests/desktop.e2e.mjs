// Run against Electron IPC in an isolated profile. No external agent is invoked.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'

const executablePath =
  process.env.STUDIO_PATH || resolve('node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
const sdk = resolve(process.env.LSP_SDK || '../LSP-SDK')
const profile = await mkdtemp(join(tmpdir(), 'lsp-test-'))
const launch = async (run) => {
  const app = await electron.launch({
    executablePath,
    args: ['--user-data-dir=' + profile, ...(process.env.STUDIO_PATH ? [] : ['.'])],
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('Unexpected external request')
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const field = (name) => page.getByLabel(name, { exact: true })
    const ready = async (frame) =>
      page.waitForFunction((n) => {
        const v = document.querySelector('video')
        return v?.readyState >= 2 && !v.seeking && Math.round(v.currentTime * 24) === n
      }, frame)
    const screen = async (name) => {
      if (process.env.STUDIO_SCREENSHOTS)
        await page.screenshot({ path: join(process.env.STUDIO_SCREENSHOTS, name + '.png'), scale: 'css' })
    }
    try {
      await ready(62)
      assert.equal(await page.title(), 'LSP Studio')
      assert.equal(page.url(), 'lsp://studio/index.html')
      assert.equal(await page.locator('video').evaluate((v) => v.videoWidth), 2688)
      assert.equal(await page.locator('[data-clip=true]').count(), 2)
      await run({ page, app, button, field, ready, screen })
      assert.deepEqual(errors, [])
    } catch (e) {
      console.error(errors)
      await screen('failure')
      throw e
    }
  } finally {
    await app.close()
  }
}

test('desktop review, editing, export, persistence and local import', async (t) => {
  t.after(() => rm(profile, { recursive: true, force: true }))
  await launch(async ({ page, app, button, field, ready, screen }) => {
    await field('选择助手').selectOption('local')
    await screen('start')
    await button('下一帧').click()
    await ready(63)
    await button('上一帧').click()
    await ready(62)
    const major = page.locator('[data-timeline-grid-cell="major"]')
    const tick = async (text) => major.filter({ hasText: text }).first().boundingBox()
    const zero = await tick('00:00'),
      one = await tick('00:01')
    await page.mouse.click(Math.round(one.x + 3), zero.y + 10)
    await ready(24)
    const strip = page.locator('[data-clip=true]').first()
    const box = await strip.boundingBox()
    await page.mouse.move(box.x + box.width * 0.2, box.y + 12)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.45, box.y + 12, { steps: 5 })
    await page.mouse.up()
    await ready(55)
    await button('Hide track 1').click()
    await page.locator('.picture.after').waitFor()
    await button('Show track 1').click()
    await page.locator('.picture.compare').waitFor()
    await button('放大时间线').click()
    await page.waitForFunction(
      (width) => document.querySelector('[data-clip=true]').getBoundingClientRect().width > width * 1.5,
      box.width,
    )
    await button('适应时间线').click()
    await button('播放').click()
    await page.waitForFunction(() => document.querySelector('video').currentTime > 2.7)
    await button('暂停').click()
    assert(await page.locator('video').evaluate((v) => v.paused))
    for (const [name, mode] of [
      ['原片', 'before'],
      ['成片', 'after'],
      ['对比', 'compare'],
    ]) {
      await button(name).click()
      await page.locator('.picture.' + mode).waitFor()
    }
    await button('显示参考区域').click()
    await page.locator('.overlay').waitFor()
    await button('显示参考区域').click()
    await button('专注模式').click()
    assert(!(await page.locator('.inspector').isVisible()))
    await page.keyboard.press('Escape')
    await button('跳到第 62 帧').click()
    await ready(62)
    const send = async (message) => {
      const textbox = field('描述修改')
      await textbox.fill(message)
      await textbox.press('Enter')
    }
    await send('把西侧天空的噪声强度改为 0.82')
    await button('应用').waitFor()
    await screen('proposal')
    await button('放弃').click()
    assert(await button('撤销').isDisabled())
    await send('把西侧天空的噪声强度改为 0.82')
    await button('应用').click()
    await button('撤销').click()
    await button('参数').click()
    assert.equal(await field('西侧天空强度').inputValue(), '0.98')
    await button('重做').click()
    assert.equal(await field('西侧天空强度').inputValue(), '0.82')
    await field('东侧天空强度').fill('0.68')
    await button('校验并应用').click()
    await page.getByText('已更新参数草稿，', { exact: false }).waitFor()
    await screen('params')
    // Stand in only for native file selection. Exercise the real IPC, SDK, file and media operations.
    await app.evaluate(({ dialog }, folder) => {
      dialog.showSaveDialog = async (_, opts) => ({
        filePath: folder + '/' + opts.defaultPath,
        canceled: false,
      })
    }, profile)
    await button('导出参数').click()
    await page.getByText('已导出 harbor-inputs.json').waitFor()
    const saved = JSON.parse(await readFile(join(profile, 'harbor-inputs.json'), 'utf8'))
    assert.deepEqual(
      saved.regions.map((r) => r.noise),
      [0.82, 0.68],
    )
    await button('保存当前帧').click()
    await page.getByText('已保存 LSP-frame-62.png').waitFor()
    const png = await readFile(join(profile, 'LSP-frame-62.png'))
    assert.equal(png.readUInt32BE(16), 2688)
    await button('对话').click()
    await button('撤销这次修改').click()
    await page.getByText('已撤销该轮修改。', { exact: false }).waitFor()
    await button('参数').click()
    assert.equal(await field('西侧天空强度').inputValue(), '0.98')
    assert.equal(await field('东侧天空强度').inputValue(), '0.68')
    await button('撤销').click()
    assert.equal(await field('西侧天空强度').inputValue(), '0.82')
    await button('对话').click()
    await button('新建对话').click()
    await button('历史对话').click()
    await page.locator('.history button').first().click()
    await page.getByText('已定位到第 62 帧。').waitFor()
    await button('切换项目').click()
    await page.getByRole('menuitem', { name: /夜班邮差/ }).click()
    await page.getByText('夜班邮差 · 运镜').first().waitFor()
    await ready(62)
    await button('参数').click()
    await page.getByText('运镜关键点').waitFor()
    await screen('camera')
    await button('切换项目').click()
    await page.getByRole('menuitem', { name: '港口烟花' }).click()
    await ready(62)
  })
  await launch(async ({ page, app, button, field, ready, screen }) => {
    await button('参数').click()
    assert.equal(await field('西侧天空强度').inputValue(), '0.82')
    assert.equal(await field('东侧天空强度').inputValue(), '0.68')
    await button('对话').click()
    await app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
      [1040, 690],
    )
    await page.waitForTimeout(250)
    assert(await page.evaluate(() => document.documentElement.scrollWidth === window.innerWidth))
    await screen('compact')
    await app.evaluate(
      ({ dialog }, paths) => {
        dialog.showOpenDialog = async () => ({ filePaths: [paths.shift()], canceled: false })
      },
      ['harbor', 'harbor-fireworks'].map((name) => join(sdk, 'docs', 'assets', name + '.mp4')),
    )
    await button('切换项目').click()
    await page.getByRole('menuitem', { name: /导入原片/ }).click()
    await page.locator('.picker>button span', { hasText: 'harbor-fireworks' }).waitFor({ timeout: 30000 })
    await ready(62)
    await screen('import')
  })
})
