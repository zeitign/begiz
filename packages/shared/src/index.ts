import { z } from 'zod'

/** "  Colour   Palette " → "colour palette". Avoids duplicates that differ only in case or spacing. */
export function normalizeTag(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

const tagName = z.string().transform(normalizeTag).pipe(z.string().min(1).max(40))
const tagList = z
  .array(tagName)
  .max(30)
  .transform((names) => [...new Set(names)])

const webUrl = z.url({ protocol: /^https?$/ }).max(2000)
const webTitle = z.string().trim().min(1).max(200)
// HTML with paragraphs, bold, italic and underline: the limit leaves room for the markup.
const webNotes = z.string().max(20000)
const collectionIds = z.array(z.uuid()).max(100)

export const webCreate = z.object({
  url: webUrl,
  title: webTitle,
  notes: webNotes.default(''),
  tags: tagList.default([]),
  collectionIds: collectionIds.default([]),
  /** false skips downloading the og:image, e.g. because the user is about to upload her own image. */
  usePageImage: z.boolean().default(true),
})

export const webUpdate = z.object({
  url: webUrl.optional(),
  title: webTitle.optional(),
  notes: webNotes.optional(),
  tags: tagList.optional(),
  collectionIds: collectionIds.optional(),
})

export const webSortModes = ['custom', 'date', 'title'] as const
export type WebSortMode = (typeof webSortModes)[number]

export const sortDirections = ['asc', 'desc'] as const
export type SortDirection = (typeof sortDirections)[number]

/** Direction used when none is chosen: alphabetical A→Z, newest first. The custom order is never reversed. */
export const defaultSortDirection: Record<WebSortMode, SortDirection> = {
  custom: 'asc',
  title: 'asc',
  date: 'desc',
}

export const webListQuery = z.object({
  search: z.string().trim().max(200).optional(),
  /** Comma-separated tag names. Webs that have ANY of them are returned. */
  tags: z.string().max(2000).optional(),
  collection: z.uuid().optional(),
  sort: z.enum(webSortModes).default('custom'),
  direction: z.enum(sortDirections).optional(),
})

/** Moves a web in the custom order right after another one, or to the very start when null. */
/** A page whose own image (og:image) is shown before the web is saved. */
export const pageImageQuery = z.object({ url: webUrl })

export const webPositionUpdate = z.object({
  afterWebId: z.uuid().nullable(),
})

export const collectionCreate = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional(),
})

export const collectionUpdate = collectionCreate.partial()

export const idParam = z.object({ id: z.uuid() })

// Two levels: categories are folders at the root and hold folders; the folders inside them hold the links.
const vaultFolderName = z.string().trim().min(1).max(200)
/** An icon name from the front's icon library, such as "book-open". Null shows the default icon. */
const vaultFolderIcon = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Must be an icon name such as "book-open"')
  .nullable()
/** The folder a folder goes in (a category or any folder below it), or null to make it a category. */
const vaultParentId = z.uuid().nullable()

export const vaultFolderCreate = z.object({
  name: vaultFolderName,
  parentId: vaultParentId.default(null),
  icon: vaultFolderIcon.default(null),
})

export const vaultFolderUpdate = z.object({
  name: vaultFolderName.optional(),
  parentId: vaultParentId.optional(),
  icon: vaultFolderIcon.optional(),
})

/** Moves a folder in the list's custom order right after a sibling, or first when null. */
export const vaultFolderPositionUpdate = z.object({
  afterFolderId: z.uuid().nullable(),
})

/** Moves a link in the list's custom order right after another of its folder, or first when null. */
export const vaultLinkPositionUpdate = z.object({
  afterLinkId: z.uuid().nullable(),
})

/** Places the tiles of one grid by hand (categories, or the folders of one category): each in its cell. */
export const vaultGridUpdate = z.object({
  cells: z
    .array(z.object({ folderId: z.uuid(), gridCell: z.int().min(0).max(9999) }))
    .min(1)
    .max(1000)
    .refine((cells) => new Set(cells.map((cell) => cell.folderId)).size === cells.length, 'A folder appears twice')
    .refine((cells) => new Set(cells.map((cell) => cell.gridCell)).size === cells.length, 'Two folders share a cell'),
})

/** Random lays the tiles out anew on every visit; custom uses the cells placed by hand. */
export const vaultOrders = ['random', 'name', 'date', 'custom'] as const
export type VaultOrder = (typeof vaultOrders)[number]

/** Tiles: the grid of categories that open into frames. List: one level at a time, at any depth.
 * Desk: a whole branch at once in thin rows, to pick and move many links quickly. */
export const vaultViews = ['tiles', 'list', 'desk'] as const
export type VaultView = (typeof vaultViews)[number]

export const vaultPreferencesUpdate = z.object({
  order: z.enum(vaultOrders),
  direction: z.enum(sortDirections),
  view: z.enum(vaultViews),
})
export type VaultPreferences = z.infer<typeof vaultPreferencesUpdate>

export const defaultVaultPreferences: VaultPreferences = {
  order: 'name',
  direction: 'asc',
  view: 'tiles',
}

export const vaultLinkCreate = z.object({
  url: webUrl,
  title: webTitle,
  tags: tagList.default([]),
  folderId: z.uuid(),
})

export const vaultLinkUpdate = z.object({
  url: webUrl.optional(),
  title: webTitle.optional(),
  tags: tagList.optional(),
  folderId: z.uuid().optional(),
})

export const vaultLinkListQuery = z.object({
  /** Without it, links from the whole Vault. */
  folder: z.uuid().optional(),
  /** Matches the title or the URL. */
  search: z.string().trim().max(200).optional(),
})

/** Ids picked together in the list; one picked twice counts once. */
const vaultPickedIds = z
  .array(z.uuid())
  .max(1000)
  .default([])
  .transform((ids) => [...new Set(ids)])

/** What was picked in the list: folders and links together. */
const vaultSelection = z.object({ folderIds: vaultPickedIds, linkIds: vaultPickedIds })
const hasPicks = (selection: z.infer<typeof vaultSelection>) =>
  selection.folderIds.length + selection.linkIds.length > 0

/** Moves everything picked into one folder, or makes the picked folders categories with null. */
export const vaultMove = vaultSelection
  .extend({ folderId: vaultParentId })
  .refine(hasPicks, 'Pick at least one folder or link')

/** Deletes everything picked, folders with all they hold. */
export const vaultDelete = vaultSelection.refine(hasPicks, 'Pick at least one folder or link')

/** A browser's bookmarks file (Netscape format), read as text by the front. */
const bookmarksFileHtml = z.string().min(1).max(5 * 1024 * 1024, 'The bookmarks file can be up to 5 MB')

export const vaultImportPreview = z.object({ html: bookmarksFileHtml })

/** One folder of the file made a category, with its whole tree: a new one, or joined into an existing category. */
const vaultImportCategory = z.object({
  /** Position of the folder in the file, as the preview numbers them. */
  folderIndex: z.int().min(0),
  joinCategoryId: z.uuid().nullable(),
})

/** Only the links a folder holds itself, without its subfolders, made a category of their own. */
const vaultImportOwnLinks = z.object({
  /** Position of the folder in the file, or null for the links outside any folder. */
  folderIndex: z.int().min(0).nullable(),
  joinCategoryId: z.uuid().nullable(),
})

const hasUniqueFolders = (marks: { folderIndex: number | null }[]) =>
  new Set(marks.map((mark) => mark.folderIndex)).size === marks.length

export const vaultImport = z
  .object({
    html: bookmarksFileHtml,
    categories: z.array(vaultImportCategory).max(1000).refine(hasUniqueFolders, 'A folder is marked twice'),
    ownLinks: z.array(vaultImportOwnLinks).max(1000).refine(hasUniqueFolders, 'A folder is marked twice'),
  })
  .refine((input) => input.categories.length + input.ownLinks.length > 0, 'Mark at least one folder')

export type VaultImport = z.infer<typeof vaultImport>
export type WebCreate = z.input<typeof webCreate>
export type WebUpdate = z.input<typeof webUpdate>
