<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import ImagePicker from '../components/ImagePicker.vue'
import ImageThumb from '../components/ImageThumb.vue'
import WebWriteForm from '../components/WebWriteForm.vue'
import { api, errorMessage, responseBody } from '../lib/api'
import { useInvalidateAll } from '../lib/queries'
import { useObjectUrl } from '../lib/useObjectUrl'

const router = useRouter()
const invalidateAll = useInvalidateAll()

const url = ref('')
const title = ref('')
const notes = ref('')
const tags = ref<string[]>([])
const collectionIds = ref<string[]>([])

// The image can be seen before saving: the page's own image, loaded on demand, or a screenshot.
const usesOwnImage = ref(false)
const ownImage = ref<File | null>(null)
const ownImageUrl = useObjectUrl(ownImage)

const pageImage = ref<Blob | null>(null)
const pageImageUrl = useObjectUrl(pageImage)
const isLoadingPageImage = ref(false)
const pageImageError = ref('')

/** The loaded image belongs to the link it was loaded from. */
watch(url, () => {
  pageImage.value = null
  pageImageError.value = ''
})

const pageHost = computed(() => {
  try {
    return new URL(url.value).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
})

async function loadPageImage() {
  isLoadingPageImage.value = true
  pageImageError.value = ''
  try {
    const response = await api.webs['page-image'].$get({ query: { url: url.value.trim() } })
    pageImage.value = await response.blob()
  } catch (error) {
    pageImageError.value = errorMessage(error)
  } finally {
    isLoadingPageImage.value = false
  }
}

const saving = ref(false)
const saveError = ref('')
const canSave = computed(() => Boolean(url.value.trim() && title.value.trim()) && !saving.value)

async function saveWeb() {
  saving.value = true
  saveError.value = ''
  const chosenImage = usesOwnImage.value ? ownImage.value : null
  try {
    const savedWeb = await responseBody(
      api.webs.$post({
        json: {
          url: url.value.trim(),
          title: title.value,
          notes: notes.value,
          tags: tags.value,
          collectionIds: collectionIds.value,
          usePageImage: !chosenImage,
        },
      }),
    )
    if (chosenImage) {
      await responseBody(api.webs[':id'].preview.$put({ param: { id: savedWeb.id }, form: { image: chosenImage } }))
    }
    await invalidateAll()
    await router.push({ name: 'web', params: { id: savedWeb.id } })
  } catch (error) {
    saveError.value = errorMessage(error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <main class="page wide">
    <WebWriteForm
      v-model:url="url"
      v-model:title="title"
      v-model:notes="notes"
      v-model:tags="tags"
      v-model:collection-ids="collectionIds"
      label="New web"
      :error="saveError"
      @submit="saveWeb"
    >
      <template #image>
        <div role="radiogroup" aria-label="Image">
          <button
            type="button"
            role="radio"
            class="sheet-mark round"
            :class="{ picked: !usesOwnImage }"
            :aria-checked="!usesOwnImage"
            @click="usesOwnImage = false"
          >
            <span class="sheet-mark-box" aria-hidden="true"></span>
            <span class="sheet-mark-name">The page's image</span>
          </button>
          <button
            type="button"
            role="radio"
            class="sheet-mark round"
            :class="{ picked: usesOwnImage }"
            :aria-checked="usesOwnImage"
            @click="usesOwnImage = true"
          >
            <span class="sheet-mark-box" aria-hidden="true"></span>
            <span class="sheet-mark-name">My own screenshot</span>
          </button>
        </div>

        <template v-if="!usesOwnImage">
          <ImageThumb v-if="pageImageUrl" :image-url="pageImageUrl" :title="title || pageHost" />
          <template v-else>
            <button
              type="button"
              class="write-web-load"
              :disabled="!url.trim() || isLoadingPageImage"
              @click="loadPageImage"
            >
              {{ isLoadingPageImage ? 'Loading…' : 'Load it' }} <span aria-hidden="true">↓</span>
            </button>
            <p v-if="pageImageError" class="write-web-image-note error" role="alert">{{ pageImageError }}</p>
          </template>
        </template>

        <template v-else-if="ownImageUrl">
          <ImageThumb :image-url="ownImageUrl" :title="title || 'Screenshot'" />
          <button type="button" class="sheet-quiet" @click="ownImage = null">Remove</button>
        </template>
        <ImagePicker v-else v-model="ownImage" />
      </template>

      <template #foot>
        <button type="submit" class="save-link-save" :disabled="!canSave">
          {{ saving ? 'Saving…' : 'Save' }} <span aria-hidden="true">→</span>
        </button>
      </template>
    </WebWriteForm>
  </main>
</template>
