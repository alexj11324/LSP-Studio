import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, session } from 'electron'
import { fork } from 'node:child_process'
import { join, resolve, basename } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile, readFile } from 'node:fs/promises'
import { seedFilms } from './films.mjs'
import { validate, ask } from '../studio/desktop/bridge.mjs'
import { discoverAgents } from '../../services/agent/index.mjs'

const name = 'LSP Studio Editor'
app.setName(name)
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', join(app.getPath('appData'), name))
const data = app.getPath('userData')
const base = app.isPackaged ? process.resourcesPath : resolve(import.meta.dirname, '../../.build')
const resources = join(base, 'resources')
const runtime = join(base, 'film-runtime')
const editorDir = join(base, 'editor')
nativeTheme.themeSource = 'dark'
let service, task, editor
function start(films, home, library) {
  const port = Number(process.env.LSP_STUDIO_PORT || 49632)
  service = fork(app.isPackaged ? join(base, 'server.mjs') : join(import.meta.dirname, 'server.mjs'), [], {
    execPath: process.execPath,
    execArgv: [],
    cwd: home,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      HOME: home,
      LANG: 'en_US.UTF-8',
      TMPDIR: app.getPath('temp'),
      PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
      LSP_FILM_OFFLINE: '1',
      OPENFILM_NO_STATS: '1',
      OPENFILM_NO_UPDATE_CHECK: '1',
      OPENFILM_NO_BROWSER: '1',
      OPENFILM_HOME: home,
      OPENFILM_SHARED_HOME: home,
      OPENFILM_LIBRARY: library,
      OPENFILM_SKILLS: join(home, 'skills'),
    },
  })
  return new Promise((accept, reject) => {
    const timer = setTimeout(() => reject(Error('启动服务超时。')), 30000)
    service.once('error', () => reject(Error('无法启动内置编辑服务。')))
    service.once('exit', () => {
      clearTimeout(timer)
      reject(Error('本机编辑服务已停止。'))
      if (editor && !editor.isDestroyed()) editor.close()
    })
    service.once('message', (result) => {
      clearTimeout(timer)
      if (result.error) return reject(Error('本机编辑服务无法读取项目。' + result.error))
      accept(result)
    })
    service.send({ port, films, runtime, editorDir })
  })
}
function installIPC(origin, projects) {
  function handle(name, fn) {
    ipcMain.handle('studio:' + name, async (event, ...args) => {
      const frame = event.senderFrame
      if (!frame || frame !== editor?.webContents.mainFrame || new URL(frame.url).origin !== origin)
        return { error: '请求来源无效。' }
      try {
        return { value: await fn(...args) }
      } catch (e) {
        return {
          error:
            e.name === 'AbortError' ? '已取消请求。' : e.code ? '无法完成本地操作，请检查文件。' : e.message,
        }
      }
    })
  }
  handle('projects', () => projects)
  handle('agents', discoverAgents)
  handle('validate', (example, inputs) => validate(resources, example, inputs))
  handle('ask', async (request) => {
    if (task) throw Error('上一次请求尚未结束。')
    task = new AbortController()
    try {
      return await ask(resources, request, task.signal)
    } finally {
      task = undefined
    }
  })
  handle('cancel', () => task?.abort())
  handle('save', async (example, inputs) => {
    const validated = await validate(resources, example, inputs)
    const { filePath, canceled } = await dialog.showSaveDialog(editor, {
      defaultPath: example + '-inputs.json',
      filters: [{ name: 'SDK 输入', extensions: ['json'] }],
    })
    if (canceled || !filePath) return null
    const tmp = filePath + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(tmp, JSON.stringify(validated.inputs, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
      await rename(tmp, filePath)
      return basename(filePath)
    } finally {
      await rm(tmp, { force: true })
    }
  })
}
async function launch() {
  const home = join(data, 'studio'),
    library = join(data, 'Projects')
  await mkdir(home, { recursive: true })
  const films = await seedFilms(library, resources)
  const { origin, pagesOrigin, pluginOrigin, first, projects } = await start(films, home, library)
  const renderer = session.defaultSession
  const trusted = new Set([origin, pagesOrigin, pluginOrigin])
  // Hash the pinned theme, import map and workbench loader. Only shipped workbenches run from /s/.
  const html = await readFile(join(editorDir, 'index.html'), 'utf8')
  const hashes = Array.from(
    html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g),
    (m) => "'sha256-" + createHash('sha256').update(m[1]).digest('base64') + "'",
  )
  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "script-src 'self' blob: 'wasm-unsafe-eval' " + pluginOrigin + '/s/ ' + hashes.join(' '),
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data: blob:",
    ...['connect', 'media', 'frame', 'img'].map(
      (k) => k + "-src 'self' blob: data: " + pagesOrigin + ' ' + pluginOrigin,
    ),
  ].join('; ')
  renderer.webRequest.onHeadersReceived((details, callback) => {
    const headers = details.responseHeaders ?? {}
    if (details.resourceType === 'mainFrame' && new URL(details.url).origin === origin)
      headers['Content-Security-Policy'] = [policy]
    callback({ responseHeaders: headers })
  })
  renderer.setPermissionRequestHandler((_contents, _p, cb) => cb(false))
  renderer.setPermissionCheckHandler(() => false)
  renderer.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, cb) => {
      cb({ cancel: !trusted.has(new URL(details.url).origin.replace(/^ws:/, 'http:')) })
    },
  )
  editor = new BrowserWindow({
    title: name,
    width: 1520,
    height: 950,
    minWidth: 1050,
    minHeight: 680,
    backgroundColor: '#191919',
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../studio/desktop/preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  })
  installIPC(origin, projects)
  editor.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  editor.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  editor.webContents.on('page-title-updated', (e) => e.preventDefault())
  editor.on('closed', () => {
    editor = null
    app.quit()
  })
  editor.once('ready-to-show', () => editor.show())
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]),
  )
  await editor.loadURL(first)
}
// Wait for Studio to flush the project and release its local ports on quit.
let shuttingDown = false
app.on('before-quit', (event) => {
  task?.abort()
  if (!service || service.exitCode !== null || service.signalCode) return
  event.preventDefault()
  if (shuttingDown) return
  shuttingDown = true
  const deadline = setTimeout(() => service.kill('SIGKILL'), 6000)
  service.once('exit', () => {
    clearTimeout(deadline)
    app.quit()
  })
  if (service.connected) service.disconnect()
})
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    editor?.show()
    editor?.focus()
  })
  app
    .whenReady()
    .then(launch)
    .catch((e) => {
      const detail = e.message?.startsWith('本机编辑')
        ? e.message
        : '无法启动本机工作台，请检查应用和项目文件。'
      if (process.env.LSP_EDITOR_TEST) console.error(detail)
      else dialog.showErrorBox(name, detail)
      app.quit()
    })
}
