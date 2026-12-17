<script setup lang="ts">
import { computed, h, type VNodeChild } from 'vue'

// Shows the notes' HTML without ever injecting it: it is read with DOMParser (which runs nothing) and
// rebuilt as Vue elements, keeping only paragraphs, bold, italic and underline, and no attributes.
const props = defineProps<{ notes: string }>()

const allowedTags = new Set(['p', 'strong', 'em', 'u'])
/** Elements whose text is code, not words. */
const droppedTags = new Set(['script', 'style'])

function rebuild(node: Node): VNodeChild {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (!(node instanceof Element)) return null
  const tagName = node.tagName.toLowerCase()
  if (droppedTags.has(tagName)) return null
  const children = [...node.childNodes].map(rebuild)
  return allowedTags.has(tagName) ? h(tagName, children) : children
}

const rebuiltNotes = computed(() =>
  [...new DOMParser().parseFromString(props.notes, 'text/html').body.childNodes].map(rebuild),
)

const RebuiltNotes = () => rebuiltNotes.value
</script>

<template>
  <div class="notes-text"><RebuiltNotes /></div>
</template>
