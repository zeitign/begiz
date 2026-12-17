<script setup lang="ts">
import { ref } from 'vue'
import CollectionChecklist from './CollectionChecklist.vue'
import NotesEditor from './NotesEditor.vue'
import TagField from './TagField.vue'

// A web written like a post, shared by Save web and the edit page: the link, a big title and the text in
// a centred column, and the tags, collections and image in a sheet in the right margin. Each page fills
// in the image section, the sheet's foot and what goes beside the link.
defineProps<{ label: string; error?: string }>()
const emit = defineEmits<{ submit: [] }>()

const url = defineModel<string>('url', { required: true })
const title = defineModel<string>('title', { required: true })
const notes = defineModel<string>('notes', { required: true })
const tags = defineModel<string[]>('tags', { required: true })
const collectionIds = defineModel<string[]>('collectionIds', { required: true })

const notesEditor = ref<InstanceType<typeof NotesEditor>>()
</script>

<template>
  <form class="write-web" :aria-label="label" @submit.prevent="emit('submit')">
    <div class="write-web-link-row">
      <input
        v-model="url"
        class="write-web-link"
        aria-label="Link"
        type="url"
        placeholder="https://… the web you're saving"
        required
      />
      <slot name="beside-link" />
    </div>

    <!-- A textarea so a long title wraps; it is one line, so Enter moves on to the text. -->
    <textarea
      v-model="title"
      class="write-web-title"
      aria-label="Title"
      rows="1"
      placeholder="Name it"
      required
      maxlength="200"
      @keydown.enter.prevent="notesEditor?.focus()"
    ></textarea>

    <NotesEditor
      ref="notesEditor"
      v-model="notes"
      class="write-web-text"
      label="Text"
      placeholder="Write what caught your eye: the type, the grid, a detail you want to steal…"
    />

    <aside class="save-link-sheet write-web-sheet" aria-label="Filing">
      <div class="save-link-section">
        <span class="save-link-label">
          <span class="save-link-number">01</span><span class="save-link-name">Tags</span>
        </span>
        <TagField v-model="tags" class="save-link-indented" />
      </div>

      <div class="save-link-section">
        <span class="save-link-label">
          <span class="save-link-number">02</span>
          <span class="save-link-name">Collections<span class="write-web-optional">optional</span></span>
        </span>
        <CollectionChecklist v-model="collectionIds" class="save-link-indented" />
      </div>

      <div class="save-link-section">
        <span class="save-link-label">
          <span class="save-link-number">03</span><span class="save-link-name">Image</span>
        </span>
        <div class="save-link-indented write-web-image">
          <slot name="image" />
        </div>
      </div>

      <p v-if="error" class="write-web-error error" role="alert">{{ error }}</p>
      <div class="save-link-foot-bar write-web-foot">
        <slot name="foot" />
      </div>
    </aside>
  </form>
</template>
