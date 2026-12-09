import { beforeEach, describe, expect, it } from 'vitest'
import { parseBookmarksFile, type BookmarkFolder } from '../src/lib/bookmarks-file.ts'
import { createUserClient, type UserClient } from './api-client.ts'

let user: UserClient

async function createFolder(name: string, parentId: string | null = null): Promise<{ id: string }> {
  const response = await user.post('/vault/folders', { name, parentId })
  expect(response.status).toBe(201)
  return response.json()
}

async function createLink(folderId: string, title: string, url: string, tags: string[] = []) {
  expect((await user.post('/vault/links', { folderId, title, url, tags })).status).toBe(201)
}

async function exportFile(client = user) {
  const response = await client.get('/vault/export')
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
  return response.text()
}

/** The tree as a browser would read it back, without what only the file needs. */
const readBack = (folder: BookmarkFolder): unknown => ({
  name: folder.name,
  links: folder.links.map((link) => `${link.title} → ${link.href}${link.tags.length ? ` [${link.tags}]` : ''}`),
  folders: folder.folders.map(readBack),
})

beforeEach(async () => {
  user = await createUserClient()
})

describe('vault export', () => {
  it('writes every category as a plain folder, with its links first and then its folders', async () => {
    const design = await createFolder('Design')
    const typography = await createFolder('Typography', design.id)
    const serif = await createFolder('Serif', typography.id)
    const code = await createFolder('Code')
    await createLink(design.id, 'Dribbble', 'https://dribbble.com/', ['inspiration'])
    await createLink(typography.id, 'Klim', 'https://klim.co.nz/', ['type', 'foundry'])
    await createLink(serif.id, 'Tiempos', 'https://klim.co.nz/retail-fonts/tiempos-text/')
    await createLink(code.id, 'Drizzle', 'https://orm.drizzle.team/')

    const file = await exportFile()

    expect(file.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>')).toBe(true)
    expect(file).not.toMatch(/PERSONAL_TOOLBAR_FOLDER|UNFILED_BOOKMARKS_FOLDER/)
    expect(file).toMatch(/<H3 ADD_DATE="\d+">Design<\/H3>/)
    expect(file).toMatch(/<A HREF="https:\/\/klim\.co\.nz\/" ADD_DATE="\d+" LAST_MODIFIED="\d+" TAGS="foundry,type">Klim<\/A>/)
    expect(readBack(parseBookmarksFile(file))).toEqual({
      name: '',
      links: [],
      folders: [
        {
          name: 'Design',
          links: ['Dribbble → https://dribbble.com/ [inspiration]'],
          folders: [
            {
              name: 'Typography',
              links: ['Klim → https://klim.co.nz/ [foundry,type]'],
              folders: [{ name: 'Serif', links: ['Tiempos → https://klim.co.nz/retail-fonts/tiempos-text/'], folders: [] }],
            },
          ],
        },
        { name: 'Code', links: ['Drizzle → https://orm.drizzle.team/'], folders: [] },
      ],
    })
  })

  it('follows the custom order of the list', async () => {
    const design = await createFolder('Design')
    const code = await createFolder('Code')
    await createLink(design.id, 'First', 'https://first.example/')
    await createLink(design.id, 'Second', 'https://second.example/')
    expect((await user.put(`/vault/folders/${code.id}/position`, { afterFolderId: null })).status).toBe(204)

    const exported = parseBookmarksFile(await exportFile())

    expect(exported.folders.map((folder) => folder.name)).toEqual(['Code', 'Design'])
    expect(exported.folders[1]!.links.map((link) => link.title)).toEqual(['First', 'Second'])
  })

  it('adds the mosaic as one more folder, with its tags and without its images', async () => {
    const design = await createFolder('Design')
    await createLink(design.id, 'Klim', 'https://klim.co.nz/')
    await user.post('/webs', { url: 'https://older.example/', title: 'Older', tags: ['landing'] })
    await user.post('/webs', { url: 'https://newer.example/', title: 'Newer', tags: [] })

    const exported = parseBookmarksFile(await exportFile())

    expect(exported.folders.map((folder) => folder.name)).toEqual(['Design', 'Mosaic'])
    // New webs go first in the mosaic, as on its page.
    expect(readBack(exported.folders[1]!)).toEqual({
      name: 'Mosaic',
      links: ['Newer → https://newer.example/', 'Older → https://older.example/ [landing]'],
      folders: [],
    })
  })

  it('keeps titles and addresses whole, whatever characters they have', async () => {
    const quotes = await createFolder('Quotes & <angles>')
    await createLink(quotes.id, 'Tom & "Jerry" <3', 'https://example.com/?a=1&b="2"')

    const file = await exportFile()

    expect(file).toContain('<H3 ADD_DATE')
    expect(file).not.toContain('<angles>')
    const [folder] = parseBookmarksFile(file).folders
    expect(folder!.name).toBe('Quotes & <angles>')
    expect(folder!.links[0]).toMatchObject({ title: 'Tom & "Jerry" <3', href: 'https://example.com/?a=1&b="2"' })
  })

  it('exports only your own bookmarks, and an empty file when there are none', async () => {
    const design = await createFolder('Design')
    await createLink(design.id, 'Klim', 'https://klim.co.nz/')
    const stranger = await createUserClient()

    const strangerFile = parseBookmarksFile(await exportFile(stranger))

    expect(strangerFile.folders).toEqual([])
    expect(strangerFile.links).toEqual([])
  })

  it('comes back the same through the import', async () => {
    const design = await createFolder('Design')
    const typography = await createFolder('Typography', design.id)
    await createLink(design.id, 'Dribbble', 'https://dribbble.com/', ['inspiration'])
    await createLink(typography.id, 'Klim', 'https://klim.co.nz/')
    const html = await exportFile()
    const before = readBack(parseBookmarksFile(html))

    user = await createUserClient()
    const imported = await user.post('/vault/import', {
      html,
      categories: [{ folderIndex: 0, joinCategoryId: null }],
      ownLinks: [],
    })
    expect(imported.status).toBe(201)

    expect(readBack(parseBookmarksFile(await exportFile()))).toEqual(before)
  })
})
