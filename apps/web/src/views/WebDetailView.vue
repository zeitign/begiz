<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import ImagePicker from '../components/ImagePicker.vue'
import ImageThumb from '../components/ImageThumb.vue'
import WebWriteForm from '../components/WebWriteForm.vue'
import { api, errorMessage, responseBody, type WebDetail } from '../lib/api'
import { askToConfirm } from '../lib/confirm'
import { closeInfoWindow } from '../lib/infoWindows'
import { useInvalidateAll } from '../lib/queries'

// The edit page: the same writing page as Save web, with Open beside the link, the web's image in the
// sheet (Replace or Remove), and a foot split between Delete web and Save changes.
const props = defineProps<{ id: string }>()

const router = useRouter()
const queryClient = useQueryClient()
const invalidateAll = useInvalidateAll()

const queryKey = computed(() => ['web', props.id])
const { data: web, isPending, error: loadError } = useQuery({
  queryKey,
  queryFn: () => responseBody(api.webs[':id'].$get({ param: { id: props.id } })),
})

const form = reactive({
  url: '',
  title: '',
  notes: '',
  tags: [] as string[],
  collectionIds: [] as string[],
})

watch(
  web,
  (loadedWeb) => {
    if (!loadedWeb) return
    Object.assign(form, {
      url: loadedWeb.url,
      title: loadedWeb.title,
      notes: loadedWeb.notes,
      tags: [...loadedWeb.tags],
      collectionIds: [...loadedWeb.collectionIds],
    })
  },
  { immediate: true },
)

const saving = ref(false)
const actionError = ref('')
/** Save changes reads "Saved" after saving, until the next change. */
const isSaved = ref(false)
watch(form, () => (isSaved.value = false), { deep: true })

async function runWebAction(action: () => Promise<WebDetail | undefined>) {
  saving.value = true
  actionError.value = ''
  try {
    const updatedWeb = await action()
    if (updatedWeb) queryClient.setQueryData(queryKey.value, updatedWeb)
    await invalidateAll()
  } catch (error) {
    actionError.value = errorMessage(error)
  } finally {
    saving.value = false
  }
}

async function saveChanges() {
  await runWebAction(() => responseBody(api.webs[':id'].$patch({ param: { id: props.id }, json: form })))
  isSaved.value = !actionError.value
}

const isReplacingImage = ref(false)
const newImage = ref<File | null>(null)
watch(newImage, (image) => {
  if (!image) return
  runWebAction(async () => {
    const updatedWeb = await responseBody(
      api.webs[':id'].preview.$put({ param: { id: props.id }, form: { image } }),
    )
    newImage.value = null
    isReplacingImage.value = false
    return updatedWeb
  })
})

async function removeImage() {
  const isConfirmed = await askToConfirm({
    question: 'Remove the image?',
    detail: 'The web stays, without an image.',
    confirmLabel: 'Remove',
  })
  if (isConfirmed) await runWebAction(() => responseBody(api.webs[':id'].preview.$delete({ param: { id: props.id } })))
}

async function deleteWeb() {
  const isConfirmed = await askToConfirm({
    question: 'Delete this web?',
    detail: 'It cannot be undone.',
    confirmLabel: 'Delete',
  })
  if (!isConfirmed) return
  await runWebAction(async () => {
    await responseBody(api.webs[':id'].$delete({ param: { id: props.id } }))
    closeInfoWindow(props.id)
    queryClient.removeQueries({ queryKey: queryKey.value })
    await router.push({ name: 'home' })
    return undefined
  })
}
</script>

<template>
  <main class="page wide">
    <p v-if="loadError" class="error">{{ loadError.message }}</p>
    <p v-else-if="isPending">Loading…</p>

    <WebWriteForm
      v-else-if="web"
      v-model:url="form.url"
      v-model:title="form.title"
      v-model:notes="form.notes"
      v-model:tags="form.tags"
      v-model:collection-ids="form.collectionIds"
      label="Edit web"
      :error="actionError"
      @submit="saveChanges"
    >
      <template #beside-link>
        <a class="write-web-open" :href="web.url" target="_blank" rel="noopener noreferrer">Open ↗</a>
      </template>

      <template #image>
        <template v-if="web.previewUrl && !isReplacingImage">
          <ImageThumb :image-url="web.previewUrl" :big-image-url="web.fullUrl" :title="web.title" />
          <span class="write-web-image-actions">
            <button type="button" class="sheet-quiet" @click="isReplacingImage = true">Replace</button>
            <button type="button" class="sheet-quiet" :disabled="saving" @click="removeImage">Remove</button>
          </span>
        </template>
        <template v-else>
          <p v-if="!web.previewUrl" class="write-web-image-note">No image yet.</p>
          <ImagePicker v-model="newImage" />
          <button v-if="isReplacingImage" type="button" class="sheet-quiet" @click="isReplacingImage = false">
            Cancel
          </button>
        </template>
      </template>

      <template #foot>
        <button type="button" class="write-web-delete" :disabled="saving" @click="deleteWeb">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
          </svg>
          Delete web
        </button>
        <button type="submit" class="save-link-save write-web-foot-half" :disabled="saving">
          {{ saving ? 'Saving…' : isSaved ? 'Saved' : 'Save changes' }} <span aria-hidden="true">→</span>
        </button>
      </template>
    </WebWriteForm>
  </main>
</template>
