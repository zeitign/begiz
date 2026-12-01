import { parse } from 'node-html-parser'

// Browsers export bookmarks in the Netscape format: an <H3> names a folder and the <DL> right after it
// holds what it contains; each <A> is a bookmark. <DT> and <p> are never closed, so an HTML parser
// nests the result wrongly. The tree is read from the order of those three tags instead.

export type Bookmark = {
  href: string
  title: string
  /** Comma-separated in the TAGS attribute (Firefox). */
  tags: string[]
  /** ICON_URI (Firefox); the ICON attribute holds an inline image, which is not kept. */
  iconUri: string | null
}

export type BookmarkFolder = {
  name: string
  folders: BookmarkFolder[]
  links: Bookmark[]
}

const attributesPattern = String.raw`(?:"[^"]*"|'[^']*'|[^'">])*`
const bookmarkTagsPattern = new RegExp(
  String.raw`<dl\b${attributesPattern}>|<\/dl\s*>|<h3\b${attributesPattern}>[\s\S]*?<\/h3\s*>|<a\b${attributesPattern}>[\s\S]*?<\/a\s*>`,
  'gi',
)

function readElement(elementHtml: string) {
  const element = parse(elementHtml).firstChild as ReturnType<typeof parse>
  return { text: element.text.replace(/\s+/g, ' ').trim(), attribute: (name: string) => element.getAttribute(name) }
}

/** The root holds the browser's own folders (Bookmarks bar, Other bookmarks…) and any loose links. */
export function parseBookmarksFile(html: string): BookmarkFolder {
  const root: BookmarkFolder = { name: '', folders: [], links: [] }
  const openFolders = [root]
  let folderAwaitingItsList: BookmarkFolder | null = null

  for (const [tagHtml] of html.matchAll(bookmarkTagsPattern)) {
    const currentFolder = openFolders.at(-1)!
    const tagName = tagHtml.slice(1, 4).toLowerCase()
    if (tagName.startsWith('dl')) {
      // A list without a heading (the outermost one) belongs to the folder already open.
      openFolders.push(folderAwaitingItsList ?? currentFolder)
      folderAwaitingItsList = null
    } else if (tagName.startsWith('/dl')) {
      if (openFolders.length > 1) openFolders.pop()
    } else if (tagName.startsWith('h3')) {
      const folder: BookmarkFolder = { name: readElement(tagHtml).text, folders: [], links: [] }
      currentFolder.folders.push(folder)
      folderAwaitingItsList = folder
    } else {
      const link = readElement(tagHtml)
      currentFolder.links.push({
        href: link.attribute('href')?.trim() ?? '',
        title: link.text,
        tags: link.attribute('tags')?.split(',') ?? [],
        iconUri: link.attribute('icon_uri') ?? null,
      })
    }
  }
  return root
}

/** Every folder below the root in file order. Its position is the number the preview and the import share. */
export function numberFolders<Folder extends { folders: Folder[] }>(root: Folder) {
  const numbered: { folder: Folder; index: number; parentIndex: number | null }[] = []
  const visit = (folder: Folder, parentIndex: number | null) => {
    for (const subfolder of folder.folders) {
      const index = numbered.length
      numbered.push({ folder: subfolder, index, parentIndex })
      visit(subfolder, index)
    }
  }
  visit(root, null)
  return numbered
}
