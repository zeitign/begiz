import { asc, eq } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { vaultFolders, vaultLinks, webs } from '../db/schema.ts'
import { findVaultTagNamesByLinkId } from './vault.ts'
import { webOrderBy } from './web-order.ts'
import { findTagNamesByWebId } from './web-tags.ts'

// The export is a backup to load in any browser (decided on 4-dec-2026, docs/begiz-marcadores.pdf): the
// Netscape bookmarks file every browser reads, with every category as a plain folder and nothing marked
// as the bookmarks bar, so each browser files it as it likes. The mosaic goes along as one more folder,
// «Mosaic», with its webs and tags; its images and collections stay in Begiz.

export const MOSAIC_FOLDER_NAME = 'Mosaic'

type ExportLink = { url: string; title: string; tags: string[]; faviconUrl: string | null; createdAt: Date; updatedAt: Date }
type ExportFolder = { name: string; createdAt: Date; links: ExportLink[]; folders: ExportFolder[] }

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Seconds since 1970, as browsers write ADD_DATE and LAST_MODIFIED. */
const unixSeconds = (date: Date) => Math.floor(date.getTime() / 1000)

function writeLink(link: ExportLink, indent: string) {
  const attributes = [
    `HREF="${escapeHtml(link.url)}"`,
    `ADD_DATE="${unixSeconds(link.createdAt)}"`,
    `LAST_MODIFIED="${unixSeconds(link.updatedAt)}"`,
    link.faviconUrl ? `ICON_URI="${escapeHtml(link.faviconUrl)}"` : '',
    // Firefox reads tags back from here; the other browsers ignore them.
    link.tags.length ? `TAGS="${escapeHtml(link.tags.join(','))}"` : '',
  ].filter(Boolean)
  return `${indent}<DT><A ${attributes.join(' ')}>${escapeHtml(link.title)}</A>`
}

/** A folder's own links come first and then its subfolders, as the list and Desk show them. */
function writeFolder(folder: ExportFolder, indent: string): string[] {
  return [
    `${indent}<DT><H3 ADD_DATE="${unixSeconds(folder.createdAt)}">${escapeHtml(folder.name)}</H3>`,
    `${indent}<DL><p>`,
    ...folder.links.map((link) => writeLink(link, `${indent}    `)),
    ...folder.folders.flatMap((subfolder) => writeFolder(subfolder, `${indent}    `)),
    `${indent}</DL><p>`,
  ]
}

/** The file browsers export, in the same shape, so any of them can import it. */
export function writeBookmarksFile(folders: ExportFolder[]) {
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- Exported from Begiz. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    ...folders.flatMap((folder) => writeFolder(folder, '    ')),
    '</DL><p>',
    '',
  ].join('\n')
}

/** The whole Vault in the list's own order, then the mosaic in its own. */
export async function exportBookmarks(userId: string) {
  const [folderRows, linkRows, webRows] = await Promise.all([
    db
      .select()
      .from(vaultFolders)
      .where(eq(vaultFolders.userId, userId))
      .orderBy(asc(vaultFolders.sortPosition), asc(vaultFolders.createdAt)),
    db
      .select()
      .from(vaultLinks)
      .where(eq(vaultLinks.userId, userId))
      .orderBy(asc(vaultLinks.sortPosition), asc(vaultLinks.createdAt)),
    db.select().from(webs).where(eq(webs.userId, userId)).orderBy(...webOrderBy('custom')),
  ])
  const [tagNamesByLinkId, tagNamesByWebId] = await Promise.all([
    findVaultTagNamesByLinkId(linkRows.map((link) => link.id)),
    findTagNamesByWebId(webRows.map((web) => web.id)),
  ])

  const exportFolders = new Map<string, ExportFolder>(
    folderRows.map((folder) => [folder.id, { name: folder.name, createdAt: folder.createdAt, links: [], folders: [] }]),
  )
  const categories: ExportFolder[] = []
  for (const folder of folderRows) {
    const exportFolder = exportFolders.get(folder.id)!
    if (folder.parentId === null) categories.push(exportFolder)
    else exportFolders.get(folder.parentId)?.folders.push(exportFolder)
  }
  for (const link of linkRows) {
    exportFolders.get(link.folderId)?.links.push({ ...link, tags: tagNamesByLinkId.get(link.id) ?? [] })
  }

  const mosaicFolder: ExportFolder = {
    name: MOSAIC_FOLDER_NAME,
    createdAt: new Date(Math.min(...webRows.map((web) => web.createdAt.getTime()))),
    links: webRows.map((web) => ({ ...web, tags: tagNamesByWebId.get(web.id) ?? [] })),
    folders: [],
  }
  return writeBookmarksFile(webRows.length ? [...categories, mosaicFolder] : categories)
}
