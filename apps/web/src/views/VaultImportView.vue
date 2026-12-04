<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import { defaultVaultPreferences } from '@webs/shared'
import type { InferResponseType } from 'hono/client'
import { api, errorMessage, responseBody } from '../lib/api'
import { useInvalidateVault, useSaveVaultPreferences, useVaultFolders, useVaultPreferences } from '../lib/queries'
import { pluralize } from '../lib/vaultTree'

// A browser's bookmarks file comes in two steps. Choosing it asks the API for a preview, which saves
// nothing: the file's folders, how many new links each holds and which could be categories. Only what is
// marked comes in, each mark a category, new or joined to one of yours: a folder brings its whole tree,
// and the links a folder holds itself can come apart, so its subfolders can still be categories of their
// own. Importing saves it all at once and offers the list, where the categories that changed are striped.
type ImportPreview = InferResponseType<typeof api.vault.import.preview.$post, 200>
type FileFolder = ImportPreview['folders'][number]
type ImportResult = InferResponseType<typeof api.vault.import.$post, 201>
/** The destination of a mark: one of your categories, or null for a new one. */
type JoinCategoryId = string | null

/** What can be marked: a folder with its whole tree, or only the links a folder holds itself (with
 * folderIndex null, the links outside any folder). */
type MarkTarget = {
  key: string
  label: string
  /** The name of the category it becomes when it is not joined to one of yours. */
  name: string
  linkCount: number
  matchingCategoryId: string | null
} & ({ kind: 'folder'; folderIndex: number } | { kind: 'ownLinks'; folderIndex: number | null })

/** What the API takes, counted in characters as its schema does. */
const MAX_FILE_LENGTH = 5 * 1024 * 1024
/** Firefox and the browsers built on it (Zen) write each favicon into the file as an image. The import only
 * keeps the favicon's address (ICON_URI), so the images are dropped before sending: they can weigh most of
 * the file. */
const EMBEDDED_ICON = /\sICON="data:[^"]*"/gi
/** The category the API makes for the links outside any folder. */
const LOOSE_LINKS_NAME = 'Loose links'

const folderKey = (folderIndex: number) => `folder:${folderIndex}`
const ownLinksKey = (folderIndex: number | null) => `own:${folderIndex ?? 'outside'}`

const router = useRouter()
const invalidateVault = useInvalidateVault()
const { data: vaultFolders } = useVaultFolders()
const { data: preferences } = useVaultPreferences()
const saveVaultPreferences = useSaveVaultPreferences()

const categories = computed(() => (vaultFolders.value ?? []).filter((folder) => folder.parentId === null))
const categoryName = (categoryId: string) => categories.value.find((category) => category.id === categoryId)?.name

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const fileName = ref('')
const fileHtml = ref('')
const preview = ref<ImportPreview | null>(null)
const isReading = ref(false)
/** Destinations of the marked targets, by key. */
const marks = ref(new Map<string, JoinCategoryId>())
const openIndexes = ref(new Set<number>())
const menuKey = ref<string | null>(null)
const errorText = ref('')

const fileFolders = computed(() => preview.value?.folders ?? [])
const folderByIndex = computed(() => new Map(fileFolders.value.map((folder) => [folder.index, folder])))
const childrenByParent = computed(() => {
  const children = new Map<number | null, FileFolder[]>()
  for (const folder of fileFolders.value) {
    children.set(folder.parentIndex, [...(children.get(folder.parentIndex) ?? []), folder])
  }
  return children
})

/** The new links in each folder and everything inside it. Folders come parents first, so adding them up
 * from the end counts every child before its parent. */
const treeLinkCounts = computed(() => {
  const counts = new Map<number, number>()
  for (const folder of [...fileFolders.value].reverse()) {
    const count = (counts.get(folder.index) ?? 0) + folder.linkCount
    counts.set(folder.index, count)
    if (folder.parentIndex !== null) counts.set(folder.parentIndex, (counts.get(folder.parentIndex) ?? 0) + count)
  }
  return counts
})

/** Every target in the file's order: the links outside any folder, then each folder followed by its own
 * links, when it holds some besides subfolders (with no subfolders, marking the folder is the same). */
const targets = computed(() => {
  const allTargets: MarkTarget[] = []
  if (preview.value?.looseLinkCount) {
    allTargets.push({
      key: ownLinksKey(null),
      kind: 'ownLinks',
      folderIndex: null,
      label: 'Links outside any folder',
      name: LOOSE_LINKS_NAME,
      linkCount: preview.value.looseLinkCount,
      matchingCategoryId: null,
    })
  }
  for (const folder of fileFolders.value) {
    const target = { folderIndex: folder.index, name: folder.name, matchingCategoryId: folder.matchingCategoryId }
    allTargets.push({
      ...target,
      key: folderKey(folder.index),
      kind: 'folder',
      label: folder.name,
      linkCount: treeLinkCounts.value.get(folder.index) ?? 0,
    })
    if (folder.linkCount > 0 && childrenByParent.value.has(folder.index)) {
      allTargets.push({
        ...target,
        key: ownLinksKey(folder.index),
        kind: 'ownLinks',
        label: `Links in ${folder.name}`,
        linkCount: folder.linkCount,
      })
    }
  }
  return allTargets
})
const targetByKey = computed(() => new Map(targets.value.map((target) => [target.key, target])))

/** The folders whose mark already brings this target: those above it, and for own links, their folder. */
function coveringFolderIndexes(target: MarkTarget) {
  const indexes: number[] = []
  let index = target.kind === 'folder' ? (folderByIndex.value.get(target.folderIndex)?.parentIndex ?? null) : target.folderIndex
  while (index !== null) {
    indexes.push(index)
    index = folderByIndex.value.get(index)?.parentIndex ?? null
  }
  return indexes
}

/** Folders with something marked inside: their box shows it while they stay folded. */
const foldersWithMarksInside = computed(
  () => new Set(targets.value.filter((target) => marks.value.has(target.key)).flatMap(coveringFolderIndexes)),
)

/** A toggle's pressed state: marked, «mixed» when only something inside it is, or not at all. */
function markState(target: MarkTarget) {
  if (marks.value.has(target.key)) return 'true'
  return target.kind === 'folder' && foldersWithMarksInside.value.has(target.folderIndex) ? 'mixed' : 'false'
}

const isCovered = (target: MarkTarget) => coveringFolderIndexes(target).some((index) => marks.value.has(folderKey(index)))

function suggestedMarks() {
  return new Map(
    fileFolders.value
      .filter((folder) => folder.suggestedCategory)
      .map((folder) => [folderKey(folder.index), folder.matchingCategoryId] as const),
  )
}

const isSuggestedMarking = computed(() => {
  const suggested = suggestedMarks()
  return (
    suggested.size === marks.value.size &&
    [...suggested].every(([key, joinCategoryId]) => marks.value.get(key) === joinCategoryId)
  )
})

function markSuggested() {
  marks.value = suggestedMarks()
  menuKey.value = null
}

/** Marking a folder takes the marks off everything inside it, which it brings anyway. */
function toggleMark(target: MarkTarget) {
  const nextMarks = new Map(marks.value)
  if (nextMarks.has(target.key)) {
    nextMarks.delete(target.key)
  } else {
    if (target.kind === 'folder') {
      for (const key of nextMarks.keys()) {
        const marked = targetByKey.value.get(key)
        if (marked && coveringFolderIndexes(marked).includes(target.folderIndex)) nextMarks.delete(key)
      }
    }
    nextMarks.set(target.key, target.matchingCategoryId)
  }
  marks.value = nextMarks
  menuKey.value = null
}

function chooseDestination(target: MarkTarget, joinCategoryId: JoinCategoryId) {
  marks.value = new Map(marks.value).set(target.key, joinCategoryId)
  menuKey.value = null
}

function toggleOpen(folderIndex: number) {
  const nextOpen = new Set(openIndexes.value)
  if (!nextOpen.delete(folderIndex)) nextOpen.add(folderIndex)
  openIndexes.value = nextOpen
}

/** The tree as rows: the links outside any folder, then each folder; an open folder shows its own links
 * first and then its folders. */
const rows = computed(() => {
  /** openIndex: the folder the row's arrow opens, for a folder with something inside. */
  const shownRows: { target: MarkTarget; depth: number; openIndex: number | null }[] = []
  const pushTarget = (key: string, depth: number, openIndex: number | null = null) => {
    const target = targetByKey.value.get(key)
    if (target) shownRows.push({ target, depth, openIndex })
  }
  const addRows = (parentIndex: number | null, depth: number) => {
    for (const folder of childrenByParent.value.get(parentIndex) ?? []) {
      pushTarget(folderKey(folder.index), depth, childrenByParent.value.has(folder.index) ? folder.index : null)
      if (!openIndexes.value.has(folder.index)) continue
      pushTarget(ownLinksKey(folder.index), depth + 1)
      addRows(folder.index, depth + 1)
    }
  }
  pushTarget(ownLinksKey(null), 0)
  addRows(null, 0)
  return shownRows
})

function destinationLabel(joinCategoryId: JoinCategoryId) {
  return joinCategoryId ? `joins ${categoryName(joinCategoryId)}` : 'new category'
}

async function readFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  errorText.value = ''
  isReading.value = true
  try {
    const html = (await file.text()).replace(EMBEDDED_ICON, '')
    if (html.length > MAX_FILE_LENGTH) {
      errorText.value = 'The bookmarks file can be up to 5 MB, without its icons'
      return
    }
    const filePreview = await responseBody(api.vault.import.preview.$post({ json: { html } }))
    fileName.value = file.name
    fileHtml.value = html
    preview.value = filePreview
    openIndexes.value = new Set()
    marks.value = suggestedMarks()
    menuKey.value = null
  } catch (error) {
    errorText.value = errorMessage(error)
  } finally {
    isReading.value = false
  }
}

const markedTargets = computed(() => targets.value.filter((target) => marks.value.has(target.key)))

/** Where everything lands: a line per mark, in the file's order. */
const planLines = computed(() =>
  markedTargets.value
    .filter((target) => target.linkCount > 0)
    .map((target) => {
      const joinCategoryId = marks.value.get(target.key) ?? null
      return {
        name: (joinCategoryId && categoryName(joinCategoryId)) || target.name,
        isNew: joinCategoryId === null,
        linkCount: target.linkCount,
      }
    }),
)

const markedLinkCount = computed(() => planLines.value.reduce((total, line) => total + line.linkCount, 0))

const planSummary = computed(() => {
  if (!preview.value) return 'Choose a file to see what comes in'
  if (preview.value.linkCount === 0) return 'Nothing new in this file'
  if (planLines.value.length === 0) return 'Mark what to bring in'
  const newCount = planLines.value.filter((line) => line.isNew).length
  const joinedCount = planLines.value.length - newCount
  const leftOutCount = preview.value.linkCount - markedLinkCount.value
  return `${pluralize(newCount, 'new category', 'new categories')}, ${joinedCount} joined · ${leftOutCount} left out`
})

const isImporting = ref(false)
const result = ref<ImportResult | null>(null)
/** The plan as it was imported, for the receipt. */
const importedLines = ref<typeof planLines.value>([])

async function runImport() {
  if (!preview.value) return
  isImporting.value = true
  errorText.value = ''
  const joinCategoryOf = (target: MarkTarget) => marks.value.get(target.key) ?? null
  try {
    const lines = planLines.value
    result.value = await responseBody(
      api.vault.import.$post({
        json: {
          html: fileHtml.value,
          categories: markedTargets.value.flatMap((target) =>
            target.kind === 'folder' ? [{ folderIndex: target.folderIndex, joinCategoryId: joinCategoryOf(target) }] : [],
          ),
          ownLinks: markedTargets.value.flatMap((target) =>
            target.kind === 'ownLinks' ? [{ folderIndex: target.folderIndex, joinCategoryId: joinCategoryOf(target) }] : [],
          ),
        },
      }),
    )
    importedLines.value = lines
    await invalidateVault()
  } catch (error) {
    errorText.value = errorMessage(error)
  } finally {
    isImporting.value = false
  }
}

/** The list shows every category at once, so the ones that changed are easy to find and tidy up there. */
async function openInList() {
  if (!result.value) return
  const categoryIds = result.value.categoryIds
  // If saving the view fails, the Vault still opens, in the view it had.
  if (preferences.value?.view !== 'list') {
    await saveVaultPreferences({ ...(preferences.value ?? defaultVaultPreferences), view: 'list' }).catch(() => {})
  }
  await router.push({ name: 'vault', query: categoryIds.length ? { imported: categoryIds.join(',') } : {} })
}
</script>

<template>
  <main class="page wide save-link vault-import">
    <div class="save-link-intro">
      <h1 class="save-link-title">Import.</h1>
      <p class="save-link-lede">
        Bring in your browser’s bookmarks. Mark what to keep: each mark becomes a category, a folder with everything inside it.
      </p>
      <div class="save-link-key">
        <span class="save-link-key-heading">Get the file</span>
        <p><span class="save-link-number">01</span>Chrome or Edge: Bookmark manager › ⋮ › Export bookmarks.</p>
        <p><span class="save-link-number">02</span>Firefox: Manage bookmarks › Import and Backup › Export.</p>
        <p><span class="save-link-number">03</span>Safari: File › Export › Bookmarks.</p>
      </div>
    </div>

    <section class="save-link-sheet vault-import-sheet" aria-label="Import bookmarks">
      <template v-if="!result">
        <div class="save-link-section">
          <span class="save-link-label">
            <span class="save-link-number">01</span><span class="save-link-name">File</span>
          </span>
          <button type="button" class="vault-import-file" :disabled="isReading" @click="fileInput?.click()">
            <span :class="fileName ? 'vault-import-file-name' : 'save-link-chosen-placeholder'">
              {{ isReading ? 'Reading…' : fileName || 'Choose the bookmarks file' }}
            </span>
            <span class="vault-import-file-action">{{ fileName ? 'Change' : 'Browse' }}</span>
          </button>
          <input
            ref="fileInput"
            class="vault-import-file-input"
            type="file"
            accept=".html,.htm,text/html"
            tabindex="-1"
            aria-label="Bookmarks file"
            @change="readFile"
          />
        </div>

        <div class="save-link-section">
          <span class="save-link-label">
            <span class="save-link-number">02</span><span class="save-link-name">Categories</span>
            <button v-if="preview && !isSuggestedMarking" type="button" class="vault-import-reset" @click="markSuggested">
              Back to suggested
            </button>
          </span>
          <p v-if="!preview" class="vault-import-waiting">Its folders show here.</p>
          <p v-else-if="!targets.length" class="vault-import-waiting">This file has no bookmarks.</p>
          <ul v-else class="vault-import-tree">
            <li v-for="{ target, depth, openIndex } in rows" :key="target.key" :style="{ paddingLeft: `${depth * 32}px` }">
              <div class="vault-import-row">
                <button
                  v-if="openIndex !== null"
                  type="button"
                  class="vault-fold-toggle"
                  :aria-expanded="openIndexes.has(openIndex)"
                  :aria-label="`Show what is in ${target.name}`"
                  @click="toggleOpen(openIndex)"
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
                <span v-else class="vault-fold-toggle" aria-hidden="true"></span>
                <button
                  type="button"
                  class="vault-import-mark"
                  :aria-pressed="markState(target)"
                  :disabled="isCovered(target)"
                  :title="isCovered(target) ? 'Comes in with the marked folder above' : undefined"
                  @click="toggleMark(target)"
                >
                  <span class="vault-import-box" aria-hidden="true"></span>
                  <span class="vault-import-folder-name">{{ target.label }}</span>
                  <span class="vault-import-count">{{ target.linkCount }}</span>
                </button>
                <button
                  v-if="marks.has(target.key)"
                  type="button"
                  class="vault-import-destination"
                  :aria-expanded="menuKey === target.key"
                  @click="menuKey = menuKey === target.key ? null : target.key"
                >
                  {{ destinationLabel(marks.get(target.key) ?? null) }}
                  <svg viewBox="0 0 24 24" width="9" height="9" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                </button>
              </div>
              <div v-if="menuKey === target.key" class="vault-import-menu">
                <button
                  type="button"
                  class="vault-import-option"
                  :aria-pressed="marks.get(target.key) === null"
                  @click="chooseDestination(target, null)"
                >
                  New category
                </button>
                <button
                  v-for="category in categories"
                  :key="category.id"
                  type="button"
                  class="vault-import-option"
                  :aria-pressed="marks.get(target.key) === category.id"
                  @click="chooseDestination(target, category.id)"
                >
                  <span>Join {{ category.name }}</span>
                  <span v-if="category.id === target.matchingCategoryId" class="vault-import-option-note">same name</span>
                </button>
              </div>
            </li>
          </ul>
        </div>

        <div class="save-link-foot">
          <div class="save-link-foot-bar">
            <span class="save-link-status" :class="{ error: errorText }" role="status">{{ errorText || planSummary }}</span>
            <button
              type="button"
              class="save-link-save"
              :disabled="markedLinkCount === 0 || isImporting"
              @click="runImport"
            >
              {{ isImporting ? 'Importing…' : markedLinkCount ? `Import ${markedLinkCount}` : 'Import' }}
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="save-link-section">
          <span class="save-link-label">
            <span class="save-link-number">✓</span><span class="save-link-name">Done</span>
            <span class="vault-import-done-file">{{ fileName }}</span>
          </span>
          <h2 class="vault-import-done-title">Imported.</h2>
          <div class="vault-import-receipt">
            <span class="vault-import-receipt-line total">
              <span>Links added</span><span>{{ result.linkCount }}</span>
            </span>
            <span v-for="(line, lineNumber) in importedLines" :key="lineNumber" class="vault-import-receipt-line">
              <span>{{ line.name }}{{ line.isNew ? ' · new' : '' }}</span><span class="vault-import-count">{{ pluralize(line.linkCount, 'link') }}</span>
            </span>
          </div>
        </div>
        <div class="save-link-foot">
          <div class="save-link-foot-bar">
            <span class="save-link-status">
              Skipped {{ result.duplicateCount }} already in your Vault, {{ result.unsupportedCount }} not web pages
            </span>
            <button type="button" class="save-link-save" @click="openInList">
              Open in the list <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </template>
    </section>
  </main>
</template>
