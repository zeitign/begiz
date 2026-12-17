<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query'
import { nextTick, ref } from 'vue'
import { api, errorMessage, responseBody } from '../lib/api'
import { useCollections } from '../lib/queries'

// The collections as a list of square marks to tick, and a quiet "+ New collection" that opens a line
// to name one; the new collection comes ticked.
const selectedCollectionIds = defineModel<string[]>({ required: true })

const queryClient = useQueryClient()
const { data: collections } = useCollections()

function toggleCollection(collectionId: string) {
  selectedCollectionIds.value = selectedCollectionIds.value.includes(collectionId)
    ? selectedCollectionIds.value.filter((selectedId) => selectedId !== collectionId)
    : [...selectedCollectionIds.value, collectionId]
}

const isNaming = ref(false)
const newCollectionName = ref('')
const nameInput = ref<HTMLInputElement>()
const creating = ref(false)
const createError = ref('')

async function startNaming() {
  isNaming.value = true
  await nextTick()
  nameInput.value?.focus()
}

function stopNaming() {
  isNaming.value = false
  newCollectionName.value = ''
  createError.value = ''
}

async function createCollection() {
  if (!newCollectionName.value.trim() || creating.value) return
  creating.value = true
  createError.value = ''
  try {
    const collection = await responseBody(api.collections.$post({ json: { name: newCollectionName.value } }))
    await queryClient.invalidateQueries({ queryKey: ['collections'] })
    selectedCollectionIds.value = [...selectedCollectionIds.value, collection.id]
    stopNaming()
  } catch (error) {
    createError.value = errorMessage(error)
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <div class="collection-checklist">
    <button
      v-for="collection in collections"
      :key="collection.id"
      type="button"
      class="sheet-mark"
      :class="{ picked: selectedCollectionIds.includes(collection.id) }"
      :aria-pressed="selectedCollectionIds.includes(collection.id)"
      @click="toggleCollection(collection.id)"
    >
      <span class="sheet-mark-box" aria-hidden="true"></span>
      <span class="sheet-mark-name">{{ collection.name }}</span>
    </button>
    <input
      v-if="isNaming"
      ref="nameInput"
      v-model="newCollectionName"
      class="sheet-line-input"
      placeholder="Name it, Enter"
      aria-label="New collection"
      :disabled="creating"
      @keydown.enter.prevent="createCollection"
      @keydown.esc="stopNaming"
      @blur="!newCollectionName.trim() && stopNaming()"
    />
    <button v-else type="button" class="sheet-quiet" @click="startNaming">+ New collection</button>
    <p v-if="createError" class="error">{{ createError }}</p>
  </div>
</template>
