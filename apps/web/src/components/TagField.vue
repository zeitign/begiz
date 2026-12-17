<script setup lang="ts">
import { normalizeTag } from '@webs/shared'
import { ref } from 'vue'

// Tags as plain words: the picked ones (click to remove) and a line to type a new one.
const selectedTags = defineModel<string[]>({ required: true })

const tagDraft = ref('')

function addDraftTag() {
  const name = normalizeTag(tagDraft.value.replace(/,/g, ''))
  if (name && !selectedTags.value.includes(name)) selectedTags.value = [...selectedTags.value, name]
  tagDraft.value = ''
}

function removeTag(name: string) {
  selectedTags.value = selectedTags.value.filter((tag) => tag !== name)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault()
    addDraftTag()
  } else if (event.key === 'Backspace' && !tagDraft.value && selectedTags.value.length) {
    selectedTags.value = selectedTags.value.slice(0, -1)
  }
}
</script>

<template>
  <div class="tag-field">
    <div v-if="selectedTags.length" class="tag-field-words">
      <button
        v-for="tag in selectedTags"
        :key="tag"
        type="button"
        class="tag-field-word"
        :aria-label="`Remove ${tag}`"
        @click="removeTag(tag)"
      >
        {{ tag }} ×
      </button>
    </div>
    <input
      v-model="tagDraft"
      class="sheet-line-input"
      placeholder="Type a tag, Enter"
      aria-label="New tag"
      @keydown="onKeydown"
    />
  </div>
</template>
