<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// A well to paste, drop or choose a screenshot. What was picked is shown by whoever uses it.
const selectedImage = defineModel<File | null>({ required: true })

const isDraggingOver = ref(false)

function selectFirstImage(files: FileList | null | undefined) {
  const image = [...(files ?? [])].find((file) => file.type.startsWith('image/'))
  if (image) selectedImage.value = image
  return Boolean(image)
}

// Pasting with Ctrl+V works anywhere on the page, not only over the well.
function onPaste(event: ClipboardEvent) {
  if (selectFirstImage(event.clipboardData?.files)) event.preventDefault()
}

function onDrop(event: DragEvent) {
  isDraggingOver.value = false
  selectFirstImage(event.dataTransfer?.files)
}

onMounted(() => window.addEventListener('paste', onPaste))
onBeforeUnmount(() => window.removeEventListener('paste', onPaste))
</script>

<template>
  <div
    class="image-picker"
    :class="{ dragging: isDraggingOver }"
    @dragover.prevent="isDraggingOver = true"
    @dragleave="isDraggingOver = false"
    @drop.prevent="onDrop"
  >
    <strong>Paste it (Ctrl+V)</strong> or drop it here, or
    <label class="image-picker-choose">
      choose a file
      <input type="file" accept="image/*" @change="selectFirstImage(($event.target as HTMLInputElement).files)" />
    </label>
  </div>
</template>
