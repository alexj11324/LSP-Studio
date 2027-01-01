// Run in a separate process with an isolated home and no cloud or provider credentials.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let instance
async function close() {
  await instance?.close().catch(() => {})
  process.exit()
}
process.on('disconnect', close)
process.on('SIGTERM', close)
process.on('message', async ({ runtime, editorDir, port, films }) => {
  try {
    const { startStudio } = await import(
      pathToFileURL(join(runtime, 'openfilm/studio/server/server.mjs')).href
    )
    instance = await startStudio({
      port,
      advertise: false,
      editorDir,
      stays: true,
      openBrowser: () => {},
      openPath: () => {},
    })
    const { origin, pagesOrigin, pluginOrigin, key } = instance
    const projects = []
    let first
    for (const item of films.slice().reverse()) {
      const result = await fetch(origin + '/api/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-studio-key': key },
        body: JSON.stringify({ path: item.dir, fallback: 0 }),
      })
      if (!result.ok) throw Error('Project unavailable')
      const { project, url } = await result.json()
      first = url
      projects.unshift({
        id: item.id,
        studioId: project.id,
        title: item.title,
        example: item.id,
        fps: 24,
        frameCount: 124,
      })
    }
    process.send({ origin, pagesOrigin, pluginOrigin, projects, first })
  } catch (e) {
    process.send({ error: e.code || 'START_FAILED' })
    await close()
  }
})
