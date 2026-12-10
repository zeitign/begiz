import { beforeEach, describe, expect, it } from 'vitest'
import { parseBookmarksFile } from '../src/lib/bookmarks-file.ts'
import { createUserClient, type UserClient } from './api-client.ts'

// Shaped like Chrome's export: <DT> and <p> are never closed, and each folder's <H3> is followed by its <DL>.
const bookmarksFile = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><A HREF="https://loose.example/">Loose &amp; free</A>
    <DT><H3 ADD_DATE="1700000000" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><H3>Design.</H3>
        <DL><p>
            <DT><A HREF="https://design-news.example/" TAGS="News,Daily">Design news</A>
            <DD>A description, which is not kept
            <DT><H3>fonts</H3>
            <DL><p>
                <DT><A HREF="https://type.example/" ICON_URI="https://type.example/favicon.ico">Type   specimens</A>
                <DT><A HREF="https://serif.example/">Serifs</A>
            </DL><p>
        </DL><p>
        <DT><H3>Diseño</H3>
        <DL><p>
            <DT><A HREF="https://colour.example/">Colour</A>
        </DL><p>
        <DT><A HREF="https://bar.example/">On the bar</A>
        <DT><A HREF="javascript:alert(1)">Bookmarklet</A>
    </DL><p>
    <DT><H3 UNFILED_BOOKMARKS_FOLDER="true">Other bookmarks</H3>
    <DL><p>
        <DT><H3>Empty</H3>
        <DL><p>
        </DL><p>
        <DT><A HREF="https://type.example/">Type again</A>
    </DL><p>
</DL><p>`

/** Folder positions in the file above, as the preview numbers them. */
const folderIndex = { bookmarksBar: 0, design: 1, fonts: 2, diseno: 3, otherBookmarks: 4, empty: 5 }

type VaultFolder = { id: string; name: string; parentId: string | null; linkCount: number }
type VaultLink = { title: string; url: string; folderId: string; tags: string[]; faviconUrl: string | null; sortPosition: number }

let user: UserClient

async function createFolder(name: string, parentId: string | null = null): Promise<{ id: string }> {
  const response = await user.post('/vault/folders', { name, parentId })
  expect(response.status).toBe(201)
  return response.json()
}

async function listFolders(): Promise<VaultFolder[]> {
  return (await user.get('/vault/folders')).json()
}

async function listLinks(): Promise<VaultLink[]> {
  return (await user.get('/vault/links')).json()
}

/** The path of each folder by its id, as «Parent › Name», so the tree reads at a glance. */
async function readFolderPaths() {
  const folders = await listFolders()
  const folderById = new Map(folders.map((folder) => [folder.id, folder]))
  const pathOf = (folder: VaultFolder): string => {
    const parent = folder.parentId ? folderById.get(folder.parentId) : undefined
    return parent ? `${pathOf(parent)} › ${folder.name}` : folder.name
  }
  return new Map(folders.map((folder) => [folder.id, pathOf(folder)]))
}

async function listFolderPaths() {
  return [...(await readFolderPaths()).values()].sort()
}

/** Link titles by the path of their folder, in the folder's custom order. */
async function listLinkTitlesByFolder() {
  const pathByFolderId = await readFolderPaths()
  const links = (await listLinks()).sort((first, second) => first.sortPosition - second.sortPosition)
  const titlesByPath: Record<string, string[]> = {}
  for (const link of links) (titlesByPath[pathByFolderId.get(link.folderId)!] ??= []).push(link.title)
  return titlesByPath
}

type Mark<FolderIndex> = { folderIndex: FolderIndex; joinCategoryId: string | null }

function importFile(categories: Mark<number>[], ownLinks: Mark<number | null>[] = []) {
  return user.post('/vault/import', { html: bookmarksFile, categories, ownLinks })
}

beforeEach(async () => {
  user = await createUserClient()
})

describe('bookmarks file', () => {
  it('reads the tree from the order of the tags, although the HTML never closes them', () => {
    const root = parseBookmarksFile(bookmarksFile)

    expect(root.links.map((link) => link.title)).toEqual(['Loose & free'])
    expect(root.folders.map((folder) => folder.name)).toEqual(['Bookmarks bar', 'Other bookmarks'])
    const [bookmarksBar] = root.folders
    expect(bookmarksBar!.folders.map((folder) => folder.name)).toEqual(['Design.', 'Diseño'])
    expect(bookmarksBar!.links.map((link) => link.href)).toEqual(['https://bar.example/', 'javascript:alert(1)'])
    const [design] = bookmarksBar!.folders
    expect(design!.links).toEqual([
      { href: 'https://design-news.example/', title: 'Design news', tags: ['News', 'Daily'], iconUri: null },
    ])
    expect(design!.folders[0]!.links[0]).toMatchObject({
      title: 'Type specimens',
      iconUri: 'https://type.example/favicon.ico',
    })
  })
})

describe('vault import preview', () => {
  it('numbers the folders, counts what would come in and suggests those below the browser folders', async () => {
    const response = await user.post('/vault/import/preview', { html: bookmarksFile })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      folders: [
        { index: 0, parentIndex: null, name: 'Bookmarks bar', linkCount: 1, suggestedCategory: false, matchingCategoryId: null },
        { index: 1, parentIndex: 0, name: 'Design.', linkCount: 1, suggestedCategory: true, matchingCategoryId: null },
        { index: 2, parentIndex: 1, name: 'fonts', linkCount: 2, suggestedCategory: false, matchingCategoryId: null },
        { index: 3, parentIndex: 0, name: 'Diseño', linkCount: 1, suggestedCategory: true, matchingCategoryId: null },
        { index: 4, parentIndex: null, name: 'Other bookmarks', linkCount: 0, suggestedCategory: false, matchingCategoryId: null },
        { index: 5, parentIndex: 4, name: 'Empty', linkCount: 0, suggestedCategory: true, matchingCategoryId: null },
      ],
      looseLinkCount: 1,
      linkCount: 6,
      duplicateCount: 1,
      unsupportedCount: 1,
    })
    expect(await listFolders()).toEqual([])
  })

  it('matches categories whose names only differ in case, accents, spaces or signs', async () => {
    const design = await createFolder('  DESIGN*_* ')
    const diseno = await createFolder('diseno')

    const preview = await (await user.post('/vault/import/preview', { html: bookmarksFile })).json()

    expect(preview.folders[folderIndex.design].matchingCategoryId).toBe(design.id)
    expect(preview.folders[folderIndex.diseno].matchingCategoryId).toBe(diseno.id)
    expect(preview.folders[folderIndex.fonts].matchingCategoryId).toBeNull()
  })

  it('counts links already in the vault as repeated', async () => {
    const category = await createFolder('Design')
    const folder = await createFolder('Fonts', category.id)
    await user.post('/vault/links', { url: 'https://serif.example', title: 'Serifs', folderId: folder.id })

    const preview = await (await user.post('/vault/import/preview', { html: bookmarksFile })).json()

    expect(preview).toMatchObject({ linkCount: 5, duplicateCount: 2 })
    expect(preview.folders[folderIndex.fonts].linkCount).toBe(1)
  })

  it('rejects files over 5 MB', async () => {
    const response = await user.post('/vault/import/preview', { html: 'x'.repeat(5 * 1024 * 1024 + 1) })

    expect(response.status).toBe(400)
  })
})

describe('vault import', () => {
  it('brings only the marked folders, each one a category with its tree', async () => {
    const response = await importFile([
      { folderIndex: folderIndex.design, joinCategoryId: null },
      { folderIndex: folderIndex.diseno, joinCategoryId: null },
    ])

    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      categoryIds: [expect.any(String), expect.any(String)],
      linkCount: 4,
      duplicateCount: 0,
      unsupportedCount: 0,
    })
    expect(await listFolderPaths()).toEqual([
      'Design.',
      'Design. › fonts',
      'Diseño',
    ])
    expect(await listLinkTitlesByFolder()).toEqual({
      'Design.': ['Design news'],
      'Design. › fonts': ['Type specimens', 'Serifs'],
      'Diseño': ['Colour'],
    })
  })

  it('brings a link of a marked folder although a folder left out has it earlier in the file', async () => {
    const response = await importFile([{ folderIndex: folderIndex.otherBookmarks, joinCategoryId: null }])

    expect(await response.json()).toMatchObject({ linkCount: 1, duplicateCount: 0 })
    expect(await listLinkTitlesByFolder()).toEqual({ 'Other bookmarks': ['Type again'] })
  })

  it('brings only the links a folder holds itself, while its subfolders become categories apart', async () => {
    const response = await importFile(
      [{ folderIndex: folderIndex.diseno, joinCategoryId: null }],
      [{ folderIndex: folderIndex.bookmarksBar, joinCategoryId: null }],
    )

    expect(await response.json()).toMatchObject({ linkCount: 2, unsupportedCount: 1 })
    expect(await listLinkTitlesByFolder()).toEqual({
      'Bookmarks bar': ['On the bar'],
      'Diseño': ['Colour'],
    })
  })

  it('brings the links outside any folder into «Loose links»', async () => {
    const response = await importFile([], [{ folderIndex: null, joinCategoryId: null }])

    expect(response.status).toBe(201)
    expect(await listLinkTitlesByFolder()).toEqual({ 'Loose links': ['Loose & free'] })
  })

  it('never marks the own links of a marked folder or of one inside it', async () => {
    const design = { folderIndex: folderIndex.design, joinCategoryId: null }

    const itself = await importFile([design], [{ folderIndex: folderIndex.design, joinCategoryId: null }])
    const inside = await importFile([design], [{ folderIndex: folderIndex.fonts, joinCategoryId: null }])

    expect([itself.status, inside.status]).toEqual([400, 400])
    expect(await listFolders()).toEqual([])
  })

  it('needs at least one marked folder', async () => {
    const response = await importFile([])

    expect(response.status).toBe(400)
  })

  it('keeps the tags and the favicon address the file gives', async () => {
    await importFile([{ folderIndex: folderIndex.design, joinCategoryId: null }])

    const links = await listLinks()
    expect(links.find((link) => link.title === 'Design news')).toMatchObject({ tags: ['daily', 'news'], faviconUrl: null })
    expect(links.find((link) => link.title === 'Type specimens')).toMatchObject({
      tags: [],
      faviconUrl: 'https://type.example/favicon.ico',
    })
  })

  it('joins a marked folder into an existing category, joining folders with the same name inside', async () => {
    const design = await createFolder('Design')
    const fonts = await createFolder('Fonts', design.id)
    await user.post('/vault/links', { url: 'https://serif.example/', title: 'My serifs', folderId: fonts.id })

    const response = await importFile([{ folderIndex: folderIndex.design, joinCategoryId: design.id }])

    expect((await response.json()).categoryIds[0]).toBe(design.id)
    expect(await listLinkTitlesByFolder()).toMatchObject({
      'Design › Fonts': ['My serifs', 'Type specimens'],
      'Design': ['Design news'],
    })
  })

  it('creates nothing when the same file comes in again', async () => {
    await importFile([{ folderIndex: folderIndex.design, joinCategoryId: null }])
    const foldersBefore = await listFolderPaths()

    const response = await importFile([{ folderIndex: folderIndex.design, joinCategoryId: null }])

    expect(await response.json()).toEqual({ categoryIds: [], linkCount: 0, duplicateCount: 3, unsupportedCount: 0 })
    expect(await listFolderPaths()).toEqual(foldersBefore)
  })

  it('never marks a folder inside another marked folder', async () => {
    const response = await importFile([
      { folderIndex: folderIndex.design, joinCategoryId: null },
      { folderIndex: folderIndex.fonts, joinCategoryId: null },
    ])

    expect(response.status).toBe(400)
    expect(await listFolders()).toEqual([])
  })

  it('rejects unknown folders of the file and categories that are not the user’s', async () => {
    const someoneElse = await createUserClient()
    const theirCategory = await (await someoneElse.post('/vault/folders', { name: 'Theirs' })).json()
    const myFolder = await createFolder('Fonts', (await createFolder('Design')).id)

    const unknownFolder = await importFile([{ folderIndex: 99, joinCategoryId: null }])
    const unknownOwnLinks = await importFile([], [{ folderIndex: 99, joinCategoryId: null }])
    const theirs = await importFile([{ folderIndex: folderIndex.design, joinCategoryId: theirCategory.id }])
    const notACategory = await importFile([{ folderIndex: folderIndex.design, joinCategoryId: myFolder.id }])

    expect([unknownFolder.status, unknownOwnLinks.status, theirs.status, notACategory.status]).toEqual([400, 400, 400, 400])
    expect(await listLinks()).toEqual([])
  })
})
