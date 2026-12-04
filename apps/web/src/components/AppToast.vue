<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'

// A short notice in the bottom corner that something has happened, such as a delete. It goes by itself
// after a few seconds or when closed, and screen readers read it out.
const TOAST_DURATION_MS = 5000

defineProps<{ message: string }>()
const emit = defineEmits<{ close: [] }>()

let closeTimer: ReturnType<typeof setTimeout> | undefined
onMounted(() => (closeTimer = setTimeout(() => emit('close'), TOAST_DURATION_MS)))
onBeforeUnmount(() => clearTimeout(closeTimer))
</script>

<template>
  <div class="app-toast" role="status">
    <div class="app-toast-card">
      <span>{{ message }}</span>
      <button type="button" class="app-toast-close" aria-label="Close" @click="emit('close')">×</button>
    </div>
  </div>
</template>
