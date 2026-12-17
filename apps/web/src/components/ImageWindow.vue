<script setup lang="ts">
import { reactive } from 'vue'
import FloatingWindow from './FloatingWindow.vue'

// The image big, in a floating window that can be moved aside to keep writing next to it. Minimizing
// drops it back into the thumbnail it was opened from.
defineProps<{ title: string; imageUrl: string; getMinimizeTargetRect: () => DOMRect | undefined }>()
const emit = defineEmits<{ close: [] }>()

const placement = reactive({
  x: 24,
  y: 160,
  width: 640 as number | null,
  height: null as number | null,
  isMaximized: false,
})
</script>

<template>
  <Teleport to="body">
    <FloatingWindow
      class="image-window"
      :title="title"
      :x="placement.x"
      :y="placement.y"
      :width="placement.width"
      :height="placement.height"
      :is-maximized="placement.isMaximized"
      is-active
      :stack-order="0"
      :get-minimize-target-rect="getMinimizeTargetRect"
      @move="(x, y) => Object.assign(placement, { x, y })"
      @resize="(x, width) => Object.assign(placement, { x, width })"
      @resize-height="(height) => (placement.height = height)"
      @toggle-maximize="placement.isMaximized = !placement.isMaximized"
      @minimize="emit('close')"
      @close="emit('close')"
    >
      <img class="image-window-picture" :src="imageUrl" alt="" />
    </FloatingWindow>
  </Teleport>
</template>
