import { videoResponse } from './video.mjs'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, session } from 'electron'
import { join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { shots, frameCount, fps } from './catalog.mjs'
import { ask, sample, validate } from './bridge.mjs'
import { discoverAgents } from '../../../services/agent/index.mjs'

const root = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), '.build')
const resources = join(root, 'resources')
const origin = 'lsp://studio'
protocol.registerSchemesAsPrivileged([
  { scheme: 'lsp', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } },
])
app.setName('LSP Studio')
nativeTheme.themeSource = 'dark'
const imports = join(app.getPath('userData'), 'shots')
let window
let task
const files = new Map()
const projects = []
function register(shot, folder, index) {
  const id = index?.id ?? shot.id
  const title = index?.title ?? shot.title
  const media = index
    ? ['comparison.mp4', 'before.jpg', 'after.jpg']
    : [shot.id + '.mp4', shot.before + '.jpg', shot.after + '.jpg']
  const [video, before, after] = media.map((name) => {
    const key = '/media/' + id + '/' + name
    files.set(key, join(folder, name))
    return origin + key
  })
  projects.push({ id, title, example: shot.id, video, before, after, fps, frameCount })
}
async function loadMedia() {
  for (const shot of shots) register(shot, join(resources, 'media'))
  await mkdir(imports, { recursive: true })
  for (const id of await readdir(imports)) {
    if (!/^[a-f0-9-]{36}$/.test(id)) continue
    try {
      const folder = join(imports, id)
      const meta = JSON.parse(await readFile(join(folder, 'project.json'), 'utf8'))
      if (typeof meta.title === 'string') register(sample(meta.example), folder, { id, title: meta.title })
    } catch {
      /* Incomplete imports have no project metadata. */
    }
  }
}
function serve(request) {
  const { host, pathname } = new URL(request.url)
  if (host !== 'studio') return new Response(null, { status: 403 })
  const file =
    files.get(pathname) ??
    (/^\/(index\.html|assets\/[a-zA-Z0-9_.-]+)$/.test(pathname) ? join(root, 'ui', pathname) : null)
  if (!file) return new Response(null, { status: 404 })
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  if (file.endsWith('.mp4')) return videoResponse(file, request)
  return net.fetch(pathToFileURL(file).href, { headers: request.headers, method: request.method })
}
function handle(name, fn) {
  ipcMain.handle('studio:' + name, async (event, ...args) => {
    if (
      !window ||
      event.senderFrame !== window.webContents.mainFrame ||
      event.senderFrame.url !== origin + '/index.html'
    )
      return { error: '此页面无法调用桌面服务。' }
    try {
      return { value: await fn(...args) }
    } catch (e) {
      if (e.name === 'AbortError') return { error: '操作已取消。' }
      if (e.name === 'TimeoutError') return { error: '助手响应超时，请稍后重试。' }
      return { error: e.code ? '无法完成操作，请检查文件及访问权限。' : e.message }
    }
  })
}
async function runTask(fn) {
  if (task) throw Error('请先完成或取消当前任务。')
  task = new AbortController()
  try {
    return await fn(task.signal)
  } finally {
    task = undefined
  }
}
async function saveAs(name, extension, content) {
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    defaultPath: name + '.' + extension,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  })
  if (canceled) return null
  const temp = filePath + '.' + randomUUID() + '.tmp'
  await writeFile(temp, content, { flag: 'wx', mode: 0o600 })
  try {
    await rename(temp, filePath)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
  return basename(filePath)
}
async function openCompare(example) {
  const shot = sample(example)
  const paths = []
  for (const kind of ['原片', '对应成片']) {
    const selected = await dialog.showOpenDialog(window, {
      title: '选择' + kind,
      buttonLabel: '选择' + kind,
      properties: ['openFile'],
      filters: [{ name: 'MP4', extensions: ['mp4'] }],
    })
    if (selected.canceled) return null
    paths.push(selected.filePaths[0])
  }
  if (paths[0] === paths[1]) throw Error('请选择两个不同的视频。')
  return runTask(async (signal) => {
    const { importPair } = await import('../../../services/media/import.mjs')
    const id = randomUUID(),
      directory = join(imports, id)
    const title = basename(paths[1]).replace(/\.mp4$/i, '')
    await importPair({ source: paths[0], result: paths[1], directory, signal })
    await writeFile(join(directory, 'project.json'), JSON.stringify({ example, title }), { flag: 'wx' })
    register(shot, directory, { id, title })
    return projects.at(-1)
  })
}
function installHandlers() {
  handle('projects', () => projects)
  handle('agents', discoverAgents)
  handle('validate', (example, inputs) => validate(resources, example, inputs))
  handle('ask', (request) => runTask((signal) => ask(resources, request, signal)))
  handle('cancel', () => task?.abort())
  handle('import', openCompare)
  handle('save', async (example, inputs) => {
    const checked = await validate(resources, example, inputs)
    return saveAs(example + '-inputs', 'json', JSON.stringify(checked.inputs, null, 2) + '\n')
  })
  handle('snapshot', async (frame, bytes) => {
    if (
      !(bytes instanceof Uint8Array) ||
      bytes.length > 16 * 1024 * 1024 ||
      !Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      !Number.isInteger(frame) ||
      frame < 0 ||
      frame >= frameCount
    )
      throw Error('当前帧无效。')
    return saveAs('LSP-frame-' + frame, 'png', bytes)
  })
}
function openWindow() {
  window = new BrowserWindow({
    title: 'LSP Studio',
    width: 1520,
    height: 950,
    minWidth: 1024,
    minHeight: 690,
    show: false,
    backgroundColor: '#151719',
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.webContents.on('render-process-gone', () => task?.abort())
  window.once('ready-to-show', () => window.show())
  window.on('closed', () => {
    task?.abort()
    window = null
  })
  void window.loadURL(origin + '/index.html')
}
app
  .whenReady()
  .then(async () => {
    await loadMedia()
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    session.defaultSession.protocol.handle('lsp', serve)
    installHandlers()
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        { role: 'viewMenu' },
        { role: 'windowMenu' },
      ]),
    )
    openWindow()
    app.on('activate', () => {
      if (!window) openWindow()
    })
  })
  .catch(() => {
    dialog.showErrorBox('LSP Studio', '无法载入本地工作区。请检查应用和数据目录。')
    app.quit()
  })
app.on('window-all-closed', () => app.quit())
app.on('before-quit', () => task?.abort())
