import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seedFilms } from '../apps/openfilm/films.mjs'
import { shots } from '../apps/studio/desktop/catalog.mjs'

test('sample films use one full comparison clip and preserve later project edits', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'lsp-films-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = join(root, 'library')
  await assert.rejects(seedFilms(library, root), { code: 'ENOENT' })
  assert.deepEqual(await readdir(library), [])

  await mkdir(join(root, 'media'))
  for (const { id } of shots) await writeFile(join(root, 'media', id + '.mp4'), id)
  const projects = await seedFilms(library, root)
  assert.deepEqual(projects, shots.map(({ id, title }) => ({ id, title, dir: join(library, title) })))
  for (const { id, dir } of projects) {
    const html = await readFile(join(dir, 'film.html'), 'utf8')
    const settings = JSON.parse(await readFile(join(dir, '.openfilm', 'settings.json'), 'utf8'))
    assert.equal(settings.fps, 24)
    assert.deepEqual(settings.trackNames[0].clips, [id])
    assert.match(html, /width=2688, height=768/)
    assert.equal(html.match(/<video /g)?.length, 1)
    assert.ok(html.includes(`src="${id}.mp4"`))
    assert.doesNotMatch(html, /\bmuted\b/)
    assert.equal(await readFile(join(dir, id + '.mp4'), 'utf8'), id)
  }

  const film = join(projects[0].dir, 'film.html')
  await writeFile(film, 'my edit')
  await rm(join(projects[1].dir, 'film.html'))
  await rm(join(root, 'media'), { recursive: true })
  assert.deepEqual(await seedFilms(library, root), projects)
  assert.equal(await readFile(film, 'utf8'), 'my edit')
  await assert.rejects(readFile(join(projects[1].dir, 'film.html')), { code: 'ENOENT' })
})
