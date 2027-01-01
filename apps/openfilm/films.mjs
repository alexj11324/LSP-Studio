import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fps, shots } from '../studio/desktop/catalog.mjs'

export async function seedFilms(libraryDir, resourcesDir) {
  await mkdir(libraryDir, { recursive: true })
  const projects = []
  for (const { id, title } of shots) {
    const dir = join(libraryDir, title)
    projects.push({ id, title, dir })
    // A project can have its film or media deliberately removed. Never reseed an existing folder.
    if (existsSync(dir)) continue

    const temp = await mkdtemp(join(libraryDir, '.seed-'))
    try {
      const file = id + '.mp4'
      await copyFile(join(resourcesDir, 'media', file), join(temp, file))
      await writeFile(
        join(temp, 'film.html'),
        `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=2688, height=768">
<section id="comparison">
  <video id="${id}" title="${title}" src="${file}" muted style="object-fit: contain"></video>
</section>
`,
      )
      await mkdir(join(temp, '.openfilm'))
      await writeFile(
        join(temp, '.openfilm', 'settings.json'),
        JSON.stringify({ fps, trackNames: [{ name: '原片与处理结果', index: 0, clips: [id] }] }),
      )
      await rename(temp, dir)
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  return projects
}
