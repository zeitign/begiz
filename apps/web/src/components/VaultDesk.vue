<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { VaultPreferences } from '@webs/shared'
import { api, errorMessage, responseBody, type VaultFolder, type VaultLink } from '../lib/api'
import { askToConfirm } from '../lib/confirm'
import { useInvalidateVault } from '../lib/queries'
import { usePointerDrag, VAULT_ROOT_DROP_ID } from '../lib/usePointerDrag'
import { displayUrl } from '../lib/useVaultLinkActions'
import {
  buildNestedVault,
  deleteQuestion,
  folderSortKeys,
  folderTrail,
  linkSortKeys,
  moveRefusal,
  pluralize,
  searchNestedVault,
  sortByListOrder,
  trailLabel,
  type NestedFolder,
  type VaultPicks,
} from '../lib/vaultTree'
import AppToast from './AppToast.vue'
import VaultFolderTree from './VaultFolderTree.vue'
import VaultIcon from './VaultIcon.vue'
import VaultListCrumbs from './VaultListCrumbs.vue'

// The desk lays out the branch of the open folder (?in=, shared with the list) in rows that unfold, with
// the places to move to always beside it. Tap rows (Shift for a range), then a folder on the right; or
// drag rows onto one. The folders on the right can be dragged too, into each other or up to the top
// level. Anything can be deleted from either side. It is made for sorting many links, such as an import.
const props = defineProps<{
  folders: VaultFolder[]
  links: VaultLink[]
  query: string
  preferences: VaultPreferences
}>()
const emit = defineEmits<{ clearSearch: [] }>()

const route = useRoute()
const router = useRouter()
const invalidateVault = useInvalidateVault()

const vault = computed(() => buildNestedVault(props.folders, props.links))
const trail = computed(() => (typeof route.query.in === 'string' ? folderTrail(route.query.in, vault.value) : []))
const currentFolder = computed<NestedFolder | undefined>(() => trail.value.at(-1))

function openFolder(folderId: string | null) {
  emit('clearSearch')
  router.push({ query: folderId ? { in: folderId } : {} })
}

type DeskLine =
  | { kind: 'folder'; key: string; folder: NestedFolder; depth: number; meta: string }
  | { kind: 'link'; key: string; link: VaultLink; depth: number; meta: string }

/** Folders start folded; these have been opened. */
const unfoldedIds = ref(new Set<string>())

function toggleFold(folderId: string) {
  if (unfoldedIds.value.has(folderId)) unfoldedIds.value.delete(folderId)
  else unfoldedIds.value.add(folderId)
}

const folderLine = (folder: NestedFolder, depth: number, meta: string): DeskLine => ({
  kind: 'folder',
  key: `folder:${folder.id}`,
  folder,
  depth,
  meta,
})
const linkLine = (link: VaultLink, depth: number, meta: string): DeskLine => ({
  kind: 'link',
  key: `link:${link.id}`,
  link,
  depth,
  meta,
})

/** Every row in reading order: a folder's own links first, under its name, then its subfolders.
 * Searching lists the matches from the whole Vault instead, each with where it lives. */
const lines = computed<DeskLine[]>(() => {
  if (props.query) {
    const results = searchNestedVault(vault.value, props.query)
    return [
      ...results.folders.map(({ folder, location }) => folderLine(folder, 0, location || 'Category')),
      ...results.links.map(({ link, location }) => linkLine(link, 0, location)),
    ]
  }
  const deskLines: DeskLine[] = []
  const addContents = (links: VaultLink[], subfolders: NestedFolder[], depth: number) => {
    for (const link of sortByListOrder(links, props.preferences, linkSortKeys)) deskLines.push(linkLine(link, depth, ''))
    for (const folder of sortByListOrder(subfolders, props.preferences, folderSortKeys)) {
      deskLines.push(folderLine(folder, depth, pluralize(folder.linkTotal, 'link')))
      if (unfoldedIds.value.has(folder.id)) addContents(folder.links, folder.subfolders, depth + 1)
    }
  }
  addContents(currentFolder.value?.links ?? [], currentFolder.value?.subfolders ?? vault.value.categories, 0)
  return deskLines
})

const NO_PICKS: VaultPicks = { folderIds: [], linkIds: [] }
const countOf = (items: VaultPicks) => items.folderIds.length + items.linkIds.length
const picksOf = (line: DeskLine): VaultPicks =>
  line.kind === 'folder' ? { folderIds: [line.folder.id], linkIds: [] } : { folderIds: [], linkIds: [line.link.id] }
const withoutItems = (items: VaultPicks, removed: VaultPicks): VaultPicks => ({
  folderIds: items.folderIds.filter((folderId) => !removed.folderIds.includes(folderId)),
  linkIds: items.linkIds.filter((linkId) => !removed.linkIds.includes(linkId)),
})
const itemsLabel = (items: VaultPicks) =>
  [
    items.folderIds.length ? pluralize(items.folderIds.length, 'folder') : '',
    items.linkIds.length ? pluralize(items.linkIds.length, 'link') : '',
  ]
    .filter(Boolean)
    .join(' and ')

const picks = ref<VaultPicks>(NO_PICKS)
const pickCount = computed(() => countOf(picks.value))
const isPicked = (line: DeskLine) =>
  line.kind === 'folder' ? picks.value.folderIds.includes(line.folder.id) : picks.value.linkIds.includes(line.link.id)
/** The row tapped last, where a Shift+tap range starts. */
const lastPickedKey = ref<string | null>(null)

// Picks deleted or gone elsewhere are dropped, so nothing is sent that no longer exists.
watch(vault, (nestedVault) => {
  picks.value = {
    folderIds: picks.value.folderIds.filter((folderId) => nestedVault.foldersById.has(folderId)),
    linkIds: picks.value.linkIds.filter((linkId) => props.links.some((link) => link.id === linkId)),
  }
})

function setPicked(line: DeskLine, shouldPick: boolean) {
  const others = withoutItems(picks.value, picksOf(line))
  picks.value = shouldPick
    ? { folderIds: [...others.folderIds, ...picksOf(line).folderIds], linkIds: [...others.linkIds, ...picksOf(line).linkIds] }
    : others
}

function pickLine(line: DeskLine, event: MouseEvent) {
  if (drag.wasJustDragged()) return
  forgetLastAction()
  const rangeStart = lines.value.findIndex((candidate) => candidate.key === lastPickedKey.value)
  if (event.shiftKey && rangeStart !== -1) {
    const rangeEnd = lines.value.indexOf(line)
    const range = lines.value.slice(Math.min(rangeStart, rangeEnd), Math.max(rangeStart, rangeEnd) + 1)
    for (const lineInRange of range) setPicked(lineInRange, true)
  } else {
    setPicked(line, !isPicked(line))
  }
  lastPickedKey.value = line.key
}

const clearPicks = () => (picks.value = NO_PICKS)

// A row dragged from the left takes the other picks with it if it was picked, and goes alone if not;
// a folder dragged from the right always goes alone. Until it is dropped, the places say what it can do.
const dragged = ref<VaultPicks>(NO_PICKS)
const toFolderId = (dropFolderId: string) => (dropFolderId === VAULT_ROOT_DROP_ID ? null : dropFolderId)
const drag = usePointerDrag({
  canDropIn: (dropFolderId) => refusalOf(toFolderId(dropFolderId)) === null,
  onDrop: (dropFolderId) => moveTo(toFolderId(dropFolderId), dragged.value),
  onHold: (dropFolderId) => dropFolderId !== VAULT_ROOT_DROP_ID && placesTree.value?.unfold(dropFolderId),
})
const { position: dragPosition, dropFolderId } = drag
/** What a tap or a drop on a place would move: what is being dragged, or else the picks. */
const movingItems = computed(() => (drag.position.value ? dragged.value : picks.value))

function startDragging(items: VaultPicks) {
  dragged.value = items
  forgetLastAction()
}

/** The first of what is dragged, shown under the pointer as its row shows it. */
const draggedLead = computed(() => {
  const folder = vault.value.foldersById.get(dragged.value.folderIds[0] ?? '')
  if (folder) return { kind: 'folder' as const, folder }
  const link = props.links.find((candidate) => candidate.id === dragged.value.linkIds[0])
  return link && { kind: 'link' as const, link }
})

const pressLine = (line: DeskLine, event: PointerEvent) =>
  drag.press(event, () => startDragging(isPicked(line) ? picks.value : picksOf(line)))
const pressPlace = (folderId: string, event: PointerEvent) =>
  drag.press(event, () => startDragging({ folderIds: [folderId], linkIds: [] }))

const placesFilter = ref('')
const refusalOf = (destinationId: string | null) =>
  countOf(movingItems.value) ? moveRefusal(vault.value, props.links, movingItems.value, destinationId) : 'here'
/** While filtering, the places are a flat list of the folders whose path matches, path included. */
const filteredPlaces = computed(() => {
  const filter = placesFilter.value.trim().toLowerCase()
  if (!filter) return null
  return [...vault.value.foldersById.values()]
    .map((folder) => ({ folder, path: trailLabel(folderTrail(folder.id, vault.value)) }))
    .filter(({ path }) => path.toLowerCase().includes(filter))
    .map((place) => ({ ...place, isRefused: refusalOf(place.folder.id) !== null }))
})
const placesTree = ref<InstanceType<typeof VaultFolderTree>>()

/** A new category is named in the tree, so the filter makes way for it. */
async function startCategory() {
  placesFilter.value = ''
  await nextTick()
  placesTree.value?.startCategory()
}

const isSaving = ref(false)
const actionError = ref('')
const message = ref('')
/** Rows just moved, marked in their new place until the next tap. */
const arrivedKeys = ref(new Set<string>())
/** Where the last moved rows came from, grouped by place, so Undo can send each group back. */
const undoMoves = ref<(VaultPicks & { folderId: string | null })[]>([])
/** The notice in the corner after a delete; a new id starts it afresh. */
const toast = ref<{ id: number; message: string } | null>(null)

function forgetLastAction() {
  arrivedKeys.value = new Set()
  message.value = ''
}

const placeName = (folderId: string | null) =>
  folderId ? (vault.value.foldersById.get(folderId)?.name ?? 'that folder') : 'the categories'

function originsOf(movedItems: VaultPicks) {
  const groups = new Map<string | null, VaultPicks>()
  const groupFor = (parentId: string | null) => {
    if (!groups.has(parentId)) groups.set(parentId, { folderIds: [], linkIds: [] })
    return groups.get(parentId)!
  }
  for (const folderId of movedItems.folderIds) {
    groupFor(vault.value.foldersById.get(folderId)?.parentId ?? null).folderIds.push(folderId)
  }
  for (const linkId of movedItems.linkIds) {
    const link = props.links.find((candidate) => candidate.id === linkId)
    if (link) groupFor(link.folderId).linkIds.push(linkId)
  }
  return [...groups].map(([folderId, groupItems]) => ({ ...groupItems, folderId }))
}

async function runAction(request: () => Promise<unknown>) {
  isSaving.value = true
  actionError.value = ''
  try {
    await request()
    await invalidateVault()
  } catch (error) {
    actionError.value = errorMessage(error)
  } finally {
    isSaving.value = false
  }
}

const moveItems = (movedItems: VaultPicks, folderId: string | null) =>
  responseBody(api.vault.move.$post({ json: { ...movedItems, folderId } }))

/** Moves the items, then marks them in their new place, unfolding the way to it on the left. */
function moveTo(destinationId: string | null, movedItems: VaultPicks) {
  const origins = originsOf(movedItems)
  return runAction(async () => {
    await moveItems(movedItems, destinationId)
    undoMoves.value = origins
    arrivedKeys.value = new Set([
      ...movedItems.folderIds.map((folderId) => `folder:${folderId}`),
      ...movedItems.linkIds.map((linkId) => `link:${linkId}`),
    ])
    message.value = `${pluralize(countOf(movedItems), 'item')} moved to ${placeName(destinationId)}.`
    picks.value = withoutItems(picks.value, movedItems)
    if (destinationId) for (const folder of folderTrail(destinationId, vault.value)) unfoldedIds.value.add(folder.id)
  })
}

/** A tap on a place moves the picks there; the click that ends a drag does nothing more. */
function choosePlace(folderId: string | null) {
  if (drag.wasJustDragged() || !pickCount.value) return
  moveTo(folderId, picks.value)
}

const undo = () =>
  runAction(async () => {
    for (const { folderId, ...groupItems } of undoMoves.value) await moveItems(groupItems, folderId)
    undoMoves.value = []
    arrivedKeys.value = new Set()
    message.value = 'Moved back.'
  })

/** From a row's Delete, a folder's on the right or the picks: asks first, then deletes. */
async function askDelete(items: VaultPicks) {
  forgetLastAction()
  const isConfirmed = await askToConfirm({
    question: deleteQuestion(vault.value, items),
    detail: `Deleting ${namesOf(items)} cannot be undone.`,
    confirmLabel: 'Delete',
  })
  if (isConfirmed) deleteItems(items)
}

const NAMES_SHOWN = 3
/** The names of what is about to go, the first few of them, so it is plain what is being deleted. */
function namesOf(items: VaultPicks) {
  const names = [
    ...items.folderIds.map((folderId) => vault.value.foldersById.get(folderId)?.name),
    ...items.linkIds.map((linkId) => props.links.find((link) => link.id === linkId)?.title),
  ].flatMap((name) => (name ? [`“${name}”`] : []))
  const shown = names.slice(0, NAMES_SHOWN)
  const hiddenCount = names.length - shown.length
  return hiddenCount ? `${shown.join(', ')} and ${hiddenCount} more` : shown.join(' and ')
}

const deleteItems = (items: VaultPicks) => {
  const deletedLabel = countOf(items) === 1 ? namesOf(items) : itemsLabel(items)
  return runAction(async () => {
    await responseBody(api.vault.delete.$post({ json: items }))
    undoMoves.value = []
    picks.value = withoutItems(picks.value, items)
    toast.value = { id: Date.now(), message: `${deletedLabel} deleted.` }
  })
}

const headingMeta = computed(() => {
  const place = currentFolder.value ?? { folderTotal: vault.value.foldersById.size, linkTotal: props.links.length }
  const counts = `${pluralize(place.folderTotal, 'folder')} · ${pluralize(place.linkTotal, 'link')}`
  return `${counts} · Tap to pick, Shift+tap for a range, then a folder on the right, or drag them there.`
})

const failedFaviconIds = ref(new Set<string>())
</script>

<template>
  <section class="vault-list vault-desk" aria-label="Vault desk">
    <div class="vault-list-grid vault-desk-top">
      <VaultListCrumbs v-if="!query" class="vault-desk-crumbs" :trail="trail" @open="openFolder" />
      <div class="vault-list-adds">
        <button type="button" class="vault-list-button" @click="startCategory">+ New category</button>
      </div>
    </div>

    <!-- The heading goes with the rows, so the places card beside them starts as high as the title. -->
    <div class="vault-list-grid vault-desk-body">
      <div class="vault-desk-main">
        <header class="vault-list-header vault-desk-header">
          <div class="vault-list-heading">
            <h1 class="vault-list-title">
              {{ query ? pluralize(lines.length, 'result') : (currentFolder?.name ?? 'Every link, in its vault.') }}
            </h1>
            <span class="vault-list-meta">{{ query ? 'In the whole vault. Each one says where it lives.' : headingMeta }}</span>
          </div>
        </header>

        <ul class="vault-desk-lines" :aria-label="`Everything in ${currentFolder?.name ?? 'the vault'}`">
          <li
            v-for="line in lines"
            :key="line.key"
            class="vault-desk-line"
            :class="{ picked: isPicked(line), 'is-folder': line.kind === 'folder' }"
            :style="{ paddingLeft: `${line.depth * 24}px` }"
          >
            <button
              v-if="line.kind === 'folder' && !query"
              type="button"
              class="vault-fold-toggle"
              :aria-expanded="unfoldedIds.has(line.folder.id)"
              :aria-label="`Show what is in ${line.folder.name}`"
              @click="toggleFold(line.folder.id)"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
            <span v-else class="vault-fold-toggle" aria-hidden="true"></span>
            <button
              type="button"
              class="vault-desk-pick"
              :aria-pressed="isPicked(line)"
              @pointerdown="pressLine(line, $event)"
              @click="pickLine(line, $event)"
            >
              <span class="vault-desk-check" aria-hidden="true"></span>
              <span v-if="line.kind === 'folder'" class="vault-desk-folder-name">{{ line.folder.name }}</span>
              <template v-else>
                <img
                  v-if="line.link.faviconUrl && !failedFaviconIds.has(line.link.id)"
                  :src="line.link.faviconUrl"
                  alt=""
                  class="vault-favicon vault-desk-favicon"
                  width="24"
                  height="24"
                  referrerpolicy="no-referrer"
                  @error="failedFaviconIds.add(line.link.id)"
                />
                <span v-else class="vault-desk-initial" aria-hidden="true">{{ line.link.title.charAt(0).toUpperCase() }}</span>
                <span class="vault-desk-link-text">
                  <span class="vault-desk-title">{{ line.link.title }}</span>
                  <span class="vault-desk-url">{{ displayUrl(line.link.url) }}</span>
                </span>
              </template>
              <span v-if="arrivedKeys.has(line.key)" class="vault-desk-arrived">← Moved here</span>
              <span v-else class="vault-desk-meta">{{ line.meta }}</span>
            </button>
            <a
              v-if="line.kind === 'link'"
              :href="line.link.url"
              target="_blank"
              rel="noopener noreferrer"
              class="vault-desk-open"
              :aria-label="`Open ${line.link.title}`"
            >
              ↗
            </a>
            <button
              type="button"
              class="vault-desk-delete"
              :aria-label="`Delete ${line.kind === 'folder' ? line.folder.name : line.link.title}`"
              @click="askDelete(picksOf(line))"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d="M4 7h16" />
                <path d="M9 7V4h6v3" />
                <path d="M6 7l1 13h10l1-13" />
              </svg>
            </button>
          </li>
          <li v-if="!lines.length" class="vault-list-empty">{{ query ? 'Nothing matches.' : 'Nothing here yet.' }}</li>
        </ul>
      </div>

      <aside class="vault-desk-places" aria-label="Move to">
        <div class="vault-desk-card">
          <div class="vault-tray-head vault-desk-places-head">
            <h2 class="vault-tray-title">{{ pickCount ? `Move ${itemsLabel(picks)} to` : 'Move to' }}</h2>
            <span class="vault-list-meta">
              {{ pickCount ? 'Tap a folder and they go.' : 'Pick rows on the left, or drag a folder into another.' }}
            </span>
          </div>
          <div class="search-box vault-desk-filter">
            <input v-model="placesFilter" type="search" placeholder="Find a folder" aria-label="Find a folder" />
            <span class="filter-stripes" aria-hidden="true"></span>
          </div>
          <ul v-if="filteredPlaces" class="vault-tree vault-desk-tree">
            <li
              v-for="place in filteredPlaces"
              :key="place.folder.id"
              class="vault-tree-row"
              :data-drop-folder-id="place.folder.id"
            >
              <button
                type="button"
                class="vault-tree-target"
                :class="{ refused: place.isRefused, 'drop-target': dropFolderId === place.folder.id }"
                :aria-disabled="place.isRefused || isSaving"
                @pointerdown="pressPlace(place.folder.id, $event)"
                @click="!place.isRefused && choosePlace(place.folder.id)"
              >
                {{ place.path }}
              </button>
            </li>
            <li v-if="!filteredPlaces.length" class="vault-list-empty">No folder by that name.</li>
          </ul>
          <VaultFolderTree
            v-else
            ref="placesTree"
            class="vault-desk-tree"
            :vault="vault"
            root-label="Vault · as categories"
            :refusal-of="refusalOf"
            :open-ids="[]"
            :hides-notes="!countOf(movingItems)"
            :drop-target-id="dropFolderId"
            can-create-folders
            can-drag-folders
            can-delete-folders
            @choose="choosePlace"
            @press="pressPlace"
            @delete="(folderId) => askDelete({ folderIds: [folderId], linkIds: [] })"
          />
          <p v-if="message" class="vault-desk-message">
            <span>{{ message }}</span>
            <button v-if="undoMoves.length" type="button" class="vault-tray-text-button" :disabled="isSaving" @click="undo">
              Undo
            </button>
          </p>
          <p v-if="actionError" class="error vault-tray-error">{{ actionError }}</p>
          <div class="vault-tray-actions">
            <button type="button" class="vault-tray-action" :disabled="!pickCount || isSaving" @click="askDelete(picks)">
              {{ pickCount ? `Delete ${pickCount}` : 'Delete' }}
            </button>
            <button type="button" class="vault-tray-action" :disabled="!pickCount" @click="clearPicks">Clear</button>
          </div>
        </div>
      </aside>
    </div>
    <AppToast v-if="toast" :key="toast.id" :message="toast.message" @close="toast = null" />
    <div
      v-if="dragPosition"
      class="vault-desk-ghost"
      :style="{ left: `${dragPosition.x}px`, top: `${dragPosition.y}px` }"
      aria-hidden="true"
    >
      <span class="vault-desk-ghost-card">
        <template v-if="draggedLead?.kind === 'link'">
          <img
            v-if="draggedLead.link.faviconUrl && !failedFaviconIds.has(draggedLead.link.id)"
            :src="draggedLead.link.faviconUrl"
            alt=""
            class="vault-favicon vault-desk-favicon"
            width="24"
            height="24"
            referrerpolicy="no-referrer"
          />
          <span v-else class="vault-desk-initial">{{ draggedLead.link.title.charAt(0).toUpperCase() }}</span>
          <span class="vault-desk-link-text">
            <span class="vault-desk-title">{{ draggedLead.link.title }}</span>
            <span class="vault-desk-url">{{ displayUrl(draggedLead.link.url) }}</span>
          </span>
        </template>
        <template v-else-if="draggedLead">
          <VaultIcon class="vault-desk-ghost-icon" :name="draggedLead.folder.icon" />
          <span class="vault-desk-folder-name vault-desk-title">{{ draggedLead.folder.name }}</span>
        </template>
        <span v-if="countOf(dragged) > 1" class="vault-desk-ghost-count">{{ countOf(dragged) }}</span>
      </span>
      <span v-if="dropFolderId" class="vault-desk-ghost-drop">Drop in {{ placeName(toFolderId(dropFolderId)) }}</span>
    </div>
  </section>
</template>
