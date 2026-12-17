<script setup lang="ts">
import { ref } from 'vue'
import ImageWindow from './ImageWindow.vue'

// A thumbnail that opens the image big in a floating window.
defineProps<{
  imageUrl: string
  /** The image shown in the window, when there is a larger one than the thumbnail. */
  bigImageUrl?: string | null
  title: string
}>()

const thumbButton = ref<HTMLButtonElement>()
const isWindowOpen = ref(false)
</script>

<template>
  <button
    ref="thumbButton"
    type="button"
    class="image-thumb"
    aria-label="See the image big"
    @click="isWindowOpen = true"
  >
    <img :src="imageUrl" alt="" />
    <span class="image-thumb-enlarge" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="14" height="14">
        <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
      </svg>
    </span>
  </button>
  <ImageWindow
    v-if="isWindowOpen"
    :title="title"
    :image-url="bigImageUrl ?? imageUrl"
    :get-minimize-target-rect="() => thumbButton?.getBoundingClientRect()"
    @close="isWindowOpen = false"
  />
</template>
