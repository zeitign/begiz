<script setup lang="ts">
import { computed } from 'vue'
import type { NestedFolder } from '../lib/vaultTree'

// Up and the trail from the Vault to the open folder, shared by the list and the desk.
const props = defineProps<{ trail: NestedFolder[] }>()
const emit = defineEmits<{ open: [folderId: string | null] }>()

const currentFolder = computed(() => props.trail.at(-1))
const parentFolderId = computed(() => props.trail.at(-2)?.id ?? null)
</script>

<template>
  <nav class="vault-list-grid vault-list-crumbs" aria-label="Where you are">
    <button
      type="button"
      class="vault-list-crumb vault-list-up"
      :disabled="!currentFolder"
      aria-label="Up one level"
      @click="emit('open', parentFolderId)"
    >
      <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
        <path d="M7 13V1.5M1.5 7 7 1.5 12.5 7" />
      </svg>
      Up
    </button>
    <ol class="vault-list-trail">
      <li>
        <button
          type="button"
          class="vault-list-crumb"
          :aria-current="currentFolder ? undefined : 'location'"
          @click="emit('open', null)"
        >
          Vault
        </button>
      </li>
      <li v-for="folder in trail" :key="folder.id">
        <span class="vault-list-separator" aria-hidden="true">›</span>
        <button
          type="button"
          class="vault-list-crumb"
          :aria-current="folder === currentFolder ? 'location' : undefined"
          @click="emit('open', folder.id)"
        >
          {{ folder.name }}
        </button>
      </li>
    </ol>
  </nav>
</template>
