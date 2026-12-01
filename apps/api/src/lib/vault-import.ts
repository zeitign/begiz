import { and, eq, inArray, isNull } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import { normalizeTag, vaultLinkCreate, type VaultImport } from '@webs/shared'
import { db, type Transaction } from '../db/client.ts'
import { vaultFolders, vaultLinks, vaultLinkTags, vaultTags } from '../db/schema.ts'
import { type Bookmark, type BookmarkFolder, numberFolders, parseBookmarksFile } from './bookmarks-file.ts'
import { positionAfterAll, SORT_POSITION_SPACING } from './sort-positions.ts'
import { folderLinks, siblingFolders } from './vault.ts'

// Importing a browser's bookmarks happens in two steps. The preview reads the file and saves nothing;
// the user then marks which folders become categories (new, or joined into one she has). The import
// reads the file again with those choices and saves everything in one transaction: each marked folder
// with its whole tree, and the rest in a category «Imported <date>». Folders with the same name in the
// same place are joined, links already in the Vault are skipped, and folders that bring no new link
// are not created.

const UNSORTED_FOLDER_NAME = 'Unsorted'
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

async function readFile(userId: string, html: string) {
  const savedLinks = await db.select({ url: vaultLinks.url }).from(vaultLinks).where(eq(vaultLinks.userId, userId))
  const file = keepNewLinks(
    parseBookmarksFile(html),
    savedLinks.map((link) => link.url),
  )
  return { ...file, numberedFolders: numberFolders(file.root) }
}

const countLinks = (folder: ImportableFolder): number =>
  folder.links.length + folder.folders.reduce((total, subfolder) => total + countLinks(subfolder), 0)

export async function previewImport(userId: string, html: string) {
  const { root, numberedFolders, duplicateCount, unsupportedCount } = await readFile(userId, html)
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
  const { root, numberedFolders, duplicateCount, unsupportedCount } = await readFile(userId, input.html)

  const markedFolders = new Set<ImportableFolder>()
  for (const { folderIndex } of input.categories) {
    const numbered = numberedFolders[folderIndex]
    if (!numbered) throw new HTTPException(400, { message: 'Folder not found in the file' })
    markedFolders.add(numbered.folder)
  }
  for (const { folderIndex } of input.categories) {
    for (let ancestorIndex = numberedFolders[folderIndex]!.parentIndex; ancestorIndex !== null; ) {
      const ancestor = numberedFolders[ancestorIndex]!
      if (markedFolders.has(ancestor.folder)) {
        throw new HTTPException(400, { message: 'A folder inside a marked folder cannot be a category too' })
      }
      ancestorIndex = ancestor.parentIndex
    }
  }
  await assertUserCategories(
    userId,
    input.categories.flatMap((category) => category.joinCategoryId ?? []),
  )

  /** Whether the folder brings a new link, leaving out what goes to a category of its own. */
  const bringsLinks = (folder: ImportableFolder): boolean =>
    folder.links.length > 0 ||
    folder.folders.some((subfolder) => !markedFolders.has(subfolder) && bringsLinks(subfolder))

  return db.transaction(async (transaction) => {
    const writer = createImportWriter(transaction, userId)

    async function importFolder(folder: ImportableFolder, parentId: string) {
      if (markedFolders.has(folder) || !bringsLinks(folder)) return
      const folderId = await writer.findOrCreateFolder(folder.name, parentId)
      await writer.insertLinks(folderId, folder.links)
      for (const subfolder of folder.folders) await importFolder(subfolder, folderId)
    }

    /** Categories only hold folders, so the links of the folder itself go to «Unsorted». */
    async function fillCategory(folder: ImportableFolder, categoryId: string) {
      if (folder.links.length > 0) {
        await writer.insertLinks(await writer.findOrCreateFolder(UNSORTED_FOLDER_NAME, categoryId), folder.links)
      }
      for (const subfolder of folder.folders) await importFolder(subfolder, categoryId)
    }

    const filledCategoryIds = new Set<string>()
    const categoriesInFileOrder = [...input.categories].sort((first, second) => first.folderIndex - second.folderIndex)
    for (const { folderIndex, joinCategoryId } of categoriesInFileOrder) {
      const folder = numberedFolders[folderIndex]!.folder
      if (!bringsLinks(folder)) continue
      const categoryId = joinCategoryId ?? (await writer.createFolder(folder.name, null))
      await fillCategory(folder, categoryId)
      filledCategoryIds.add(categoryId)
    }
    if (bringsLinks(root)) {
      const categoryId = await writer.findOrCreateFolder(`Imported ${input.localDate}`, null)
      await fillCategory(root, categoryId)
      filledCategoryIds.add(categoryId)
    }
    await writer.saveTags()

    return {
      categoryIds: [...filledCategoryIds],
      linkCount: writer.countInsertedLinks(),
      duplicateCount,
      unsupportedCount,
    }
  })
}
