import { and, eq, inArray, isNull } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import { normalizeTag, vaultLinkCreate, type VaultImport } from '@webs/shared'
import { db, type Transaction } from '../db/client.ts'
import { vaultFolders, vaultLinks, vaultLinkTags, vaultTags } from '../db/schema.ts'
import { type Bookmark, type BookmarkFolder, numberFolders, parseBookmarksFile } from './bookmarks-file.ts'
import { positionAfterAll, SORT_POSITION_SPACING } from './sort-positions.ts'
import { folderLinks, siblingFolders } from './vault.ts'

// Importing a browser's bookmarks happens in two steps. The preview reads the file and saves nothing;
// the user then marks what to bring in, each mark becoming a category (new, or joined into one she
// has): a folder with its whole tree, or only the links a folder holds itself (or those outside any
// folder), so a folder's subfolders can still be categories apart. The import reads the file again with
// those choices and saves them in one transaction; nothing else of the file comes in. Folders with the same name in
// the same place are joined, links already in the Vault are skipped, and folders that bring no new link
// are not created.

/** The category for the links outside any folder of the file. */
const LOOSE_LINKS_NAME = 'Loose links'
const MAX_FOLDER_NAME_LENGTH = 200
const MAX_TITLE_LENGTH = 200
const MAX_TAG_LENGTH = 40
const MAX_TAGS_PER_LINK = 30
/** Rows per insert, well below Postgres' limit of parameters per statement. */
const INSERT_BATCH_SIZE = 500

type ImportableLink = { url: string; title: string; tags: string[]; faviconUrl: string | null }
type ImportableFolder = { name: string; folders: ImportableFolder[]; links: ImportableLink[] }

/** Names that only differ in case, accents, spaces or signs are the same folder: «Design.», «design», «DESIGN*_*». */
export function folderNameKey(name: string) {
  const lettersAndDigits = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
  // A name made only of signs («***») is compared as written, so it does not join every other one.
  return lettersAndDigits || name.trim().toLowerCase()
}

const parseWebUrl = (address: string) => {
  const result = vaultLinkCreate.shape.url.safeParse(address)
  return result.success ? result.data : null
}

/** Compares addresses as the browser writes them, so «HTTPS://Site.com» and «https://site.com/» match. */
const urlKey = (url: string) => new URL(url).href

function toImportableLink(bookmark: Bookmark, url: string): ImportableLink {
  const tags = bookmark.tags.map(normalizeTag).filter((tag) => tag.length > 0 && tag.length <= MAX_TAG_LENGTH)
  return {
    url,
    title: (bookmark.title || url).slice(0, MAX_TITLE_LENGTH),
    tags: [...new Set(tags)].slice(0, MAX_TAGS_PER_LINK),
    faviconUrl: bookmark.iconUri ? parseWebUrl(bookmark.iconUri) : null,
  }
}

/** The tree of the file with only the links that can come in: web addresses not yet in the Vault, once each. */
function keepNewLinks(root: BookmarkFolder, savedUrls: string[]) {
  const seenUrlKeys = new Set(savedUrls.map(urlKey))
  let duplicateCount = 0
  let unsupportedCount = 0

  const keepFolder = (folder: BookmarkFolder): ImportableFolder => ({
    name: folder.name.slice(0, MAX_FOLDER_NAME_LENGTH) || 'Untitled folder',
    links: folder.links.flatMap((bookmark) => {
      const url = parseWebUrl(bookmark.href)
      if (!url) {
        unsupportedCount++
        return []
      }
      if (seenUrlKeys.has(urlKey(url))) {
        duplicateCount++
        return []
      }
      seenUrlKeys.add(urlKey(url))
      return [toImportableLink(bookmark, url)]
    }),
    folders: folder.folders.map(keepFolder),
  })

  const importableRoot = keepFolder(root)
  return { root: importableRoot, duplicateCount, unsupportedCount }
}

async function findSavedUrls(userId: string) {
  const savedLinks = await db.select({ url: vaultLinks.url }).from(vaultLinks).where(eq(vaultLinks.userId, userId))
  return savedLinks.map((link) => link.url)
}

const countLinks = (folder: ImportableFolder): number =>
  folder.links.length + folder.folders.reduce((total, subfolder) => total + countLinks(subfolder), 0)

export async function previewImport(userId: string, html: string) {
  const { root, duplicateCount, unsupportedCount } = keepNewLinks(parseBookmarksFile(html), await findSavedUrls(userId))
  const numberedFolders = numberFolders(root)
  const categories = await db
    .select({ id: vaultFolders.id, name: vaultFolders.name })
    .from(vaultFolders)
    .where(and(eq(vaultFolders.userId, userId), isNull(vaultFolders.parentId)))
    .orderBy(vaultFolders.name)
  const findMatchingCategory = (name: string) =>
    categories.find((category) => folderNameKey(category.name) === folderNameKey(name))?.id ?? null

  return {
    folders: numberedFolders.map(({ folder, index, parentIndex }) => ({
      index,
      parentIndex,
      name: folder.name,
      /** New links in the folder itself; the front adds up its subfolders. */
      linkCount: folder.links.length,
      // The top folders are the browser's own (Bookmarks bar, Other bookmarks…): the user's start below them.
      suggestedCategory: parentIndex !== null && numberedFolders[parentIndex]!.parentIndex === null,
      matchingCategoryId: findMatchingCategory(folder.name),
    })),
    /** New links outside any folder. */
    looseLinkCount: root.links.length,
    linkCount: countLinks(root),
    duplicateCount,
    unsupportedCount,
  }
}

async function assertUserCategories(userId: string, categoryIds: string[]) {
  if (categoryIds.length === 0) return
  const uniqueIds = [...new Set(categoryIds)]
  const foundCount = await db.$count(
    vaultFolders,
    and(eq(vaultFolders.userId, userId), isNull(vaultFolders.parentId), inArray(vaultFolders.id, uniqueIds)),
  )
  if (foundCount !== uniqueIds.length) throw new HTTPException(400, { message: 'Category not found' })
}

/** Saves folders and links during one import, joining folders by name and keeping the file's order. */
function createImportWriter(transaction: Transaction, userId: string) {
  /** Folder ids by name key, per parent (null for the categories). Read once per parent. */
  const childIdsByParent = new Map<string | null, Map<string, string>>()
  const nextFolderPositionByParent = new Map<string | null, number>()
  const nextLinkPositionByFolder = new Map<string, number>()
  const createdFolderIds = new Set<string>()
  const insertedLinks: { id: string; tags: string[] }[] = []

  async function findChildIds(parentId: string | null) {
    let childIds = childIdsByParent.get(parentId)
    if (!childIds) {
      const isNewParent = parentId !== null && createdFolderIds.has(parentId)
      const children = isNewParent
        ? []
        : await transaction
            .select({ id: vaultFolders.id, name: vaultFolders.name })
            .from(vaultFolders)
            .where(siblingFolders(userId, parentId).members)
            .orderBy(vaultFolders.name)
      childIds = new Map()
      for (const child of children) {
        if (!childIds.has(folderNameKey(child.name))) childIds.set(folderNameKey(child.name), child.id)
      }
      childIdsByParent.set(parentId, childIds)
    }
    return childIds
  }

  async function takePosition<Key>(
    positions: Map<Key, number>,
    key: Key,
    findFirstPosition: () => Promise<number>,
  ) {
    const position = positions.get(key) ?? (await findFirstPosition())
    positions.set(key, position + SORT_POSITION_SPACING)
    return position
  }

  async function createFolder(name: string, parentId: string | null) {
    const sortPosition = await takePosition(nextFolderPositionByParent, parentId, async () =>
      parentId !== null && createdFolderIds.has(parentId)
        ? 0
        : positionAfterAll(transaction, siblingFolders(userId, parentId)),
    )
    const [folder] = await transaction
      .insert(vaultFolders)
      .values({ userId, name, parentId, sortPosition })
      .returning({ id: vaultFolders.id })
    createdFolderIds.add(folder!.id)
    ;(await findChildIds(parentId)).set(folderNameKey(name), folder!.id)
    return folder!.id
  }

  async function findOrCreateFolder(name: string, parentId: string | null) {
    return (await findChildIds(parentId)).get(folderNameKey(name)) ?? createFolder(name, parentId)
  }

  async function insertLinks(folderId: string, links: ImportableLink[]) {
    for (let start = 0; start < links.length; start += INSERT_BATCH_SIZE) {
      const batch = links.slice(start, start + INSERT_BATCH_SIZE)
      const rows = []
      for (const link of batch) {
        const sortPosition = await takePosition(nextLinkPositionByFolder, folderId, async () =>
          createdFolderIds.has(folderId) ? 0 : positionAfterAll(transaction, folderLinks(folderId)),
        )
        rows.push({ userId, folderId, url: link.url, title: link.title, faviconUrl: link.faviconUrl, sortPosition })
      }
      const inserted = await transaction.insert(vaultLinks).values(rows).returning({ id: vaultLinks.id })
      inserted.forEach((row, position) => insertedLinks.push({ id: row.id, tags: batch[position]!.tags }))
    }
  }

  async function saveTags() {
    const tagNames = [...new Set(insertedLinks.flatMap((link) => link.tags))]
    if (tagNames.length === 0) return
    await transaction
      .insert(vaultTags)
      .values(tagNames.map((name) => ({ userId, name })))
      .onConflictDoNothing()
    const userTags = await transaction
      .select({ id: vaultTags.id, name: vaultTags.name })
      .from(vaultTags)
      .where(and(eq(vaultTags.userId, userId), inArray(vaultTags.name, tagNames)))
    const tagIdByName = new Map(userTags.map((tag) => [tag.name, tag.id]))
    const linkTagRows = insertedLinks.flatMap((link) =>
      link.tags.map((tagName) => ({ linkId: link.id, tagId: tagIdByName.get(tagName)! })),
    )
    for (let start = 0; start < linkTagRows.length; start += INSERT_BATCH_SIZE) {
      await transaction.insert(vaultLinkTags).values(linkTagRows.slice(start, start + INSERT_BATCH_SIZE))
    }
  }

  return { createFolder, findOrCreateFolder, insertLinks, saveTags, countInsertedLinks: () => insertedLinks.length }
}

export async function importBookmarks(userId: string, input: VaultImport) {
  const root = parseBookmarksFile(input.html)
  const numberedFolders = numberFolders(root)
  const findFolder = (folderIndex: number) => {
    const numbered = numberedFolders[folderIndex]
    if (!numbered) throw new HTTPException(400, { message: 'Folder not found in the file' })
    return numbered
  }

  // A marked folder already brings everything inside it, so nothing in it can be marked again.
  const markedFolders = new Set(input.categories.map(({ folderIndex }) => findFolder(folderIndex).folder))
  const isInsideMarkedFolder = (folderIndex: number | null, countsItself: boolean) => {
    for (let index = folderIndex; index !== null; ) {
      const numbered = findFolder(index)
      if ((countsItself || index !== folderIndex) && markedFolders.has(numbered.folder)) return true
      index = numbered.parentIndex
    }
    return false
  }
  const markedInsideMarked =
    input.categories.some(({ folderIndex }) => isInsideMarkedFolder(folderIndex, false)) ||
    input.ownLinks.some(({ folderIndex }) => isInsideMarkedFolder(folderIndex, true))
  if (markedInsideMarked) {
    throw new HTTPException(400, { message: 'Nothing inside a marked folder can be marked too' })
  }
  await assertUserCategories(
    userId,
    [...input.categories, ...input.ownLinks].flatMap((mark) => mark.joinCategoryId ?? []),
  )

  // Only what is marked is read, in the file's order (the outside links first), so a link that is also
  // somewhere left out still comes in, and what is counted as skipped is only what was asked for.
  const marks = [
    ...input.categories.map((mark) => ({ ...mark, folder: findFolder(mark.folderIndex).folder })),
    ...input.ownLinks.map((mark) => {
      const folder = mark.folderIndex === null ? root : findFolder(mark.folderIndex).folder
      const name = mark.folderIndex === null ? LOOSE_LINKS_NAME : folder.name
      return { ...mark, folder: { name, links: folder.links, folders: [] } }
    }),
  ].sort((first, second) => (first.folderIndex ?? -1) - (second.folderIndex ?? -1))
  const marked = keepNewLinks({ name: '', links: [], folders: marks.map((mark) => mark.folder) }, await findSavedUrls(userId))

  const bringsLinks = (folder: ImportableFolder): boolean =>
    folder.links.length > 0 || folder.folders.some(bringsLinks)

  return db.transaction(async (transaction) => {
    const writer = createImportWriter(transaction, userId)

    async function importFolder(folder: ImportableFolder, parentId: string) {
      if (!bringsLinks(folder)) return
      const folderId = await writer.findOrCreateFolder(folder.name, parentId)
      await writer.insertLinks(folderId, folder.links)
      for (const subfolder of folder.folders) await importFolder(subfolder, folderId)
    }

    const filledCategoryIds = new Set<string>()
    for (const [position, { joinCategoryId }] of marks.entries()) {
      const folder = marked.root.folders[position]!
      if (!bringsLinks(folder)) continue
      const categoryId = joinCategoryId ?? (await writer.createFolder(folder.name, null))
      await writer.insertLinks(categoryId, folder.links)
      for (const subfolder of folder.folders) await importFolder(subfolder, categoryId)
      filledCategoryIds.add(categoryId)
    }
    await writer.saveTags()

    return {
      categoryIds: [...filledCategoryIds],
      linkCount: writer.countInsertedLinks(),
      duplicateCount: marked.duplicateCount,
      unsupportedCount: marked.unsupportedCount,
    }
  })
}
