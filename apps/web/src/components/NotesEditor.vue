<script setup lang="ts">
import Bold from '@tiptap/extension-bold'
import Document from '@tiptap/extension-document'
import Italic from '@tiptap/extension-italic'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import Underline from '@tiptap/extension-underline'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/vue-3'
import { BubbleMenu } from '@tiptap/vue-3/menus'
import { watch } from 'vue'

// The notes as rich text with only bold, italic and underline, saved as HTML. Selecting words shows a
// small menu above them; Ctrl+B, Ctrl+I and Ctrl+U work too.
const notes = defineModel<string>({ required: true })
const props = defineProps<{ label: string; placeholder?: string }>()

const editor = useEditor({
  content: notes.value,
  extensions: [
    Document,
    Paragraph,
    Text,
    Bold,
    Italic,
    Underline,
    UndoRedo,
    Placeholder.configure({ placeholder: props.placeholder ?? '' }),
  ],
  editorProps: {
    attributes: { class: 'notes-editor-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': props.label },
  },
  onUpdate: ({ editor }) => {
    notes.value = editor.isEmpty ? '' : editor.getHTML()
  },
})

// Notes that change from outside, such as the edit page's once loaded, replace the editor's content.
watch(notes, (newNotes) => {
  if (!editor.value) return
  const shownNotes = editor.value.isEmpty ? '' : editor.value.getHTML()
  if (newNotes !== shownNotes) editor.value.commands.setContent(newNotes, { emitUpdate: false })
})

defineExpose({ focus: () => editor.value?.commands.focus() })

const formats = [
  { mark: 'bold', label: 'Bold', letter: 'B', toggle: () => editor.value?.chain().focus().toggleBold().run() },
  { mark: 'italic', label: 'Italic', letter: 'I', toggle: () => editor.value?.chain().focus().toggleItalic().run() },
  {
    mark: 'underline',
    label: 'Underline',
    letter: 'U',
    toggle: () => editor.value?.chain().focus().toggleUnderline().run(),
  },
]
</script>

<template>
  <div class="notes-editor">
    <EditorContent :editor="editor" />
    <BubbleMenu v-if="editor" :editor="editor" :options="{ placement: 'top', offset: 12 }">
      <div class="notes-format-menu" role="toolbar" aria-label="Format">
        <!-- mousedown is prevented so the click doesn't take the selection away from the text. -->
        <button
          v-for="format in formats"
          :key="format.mark"
          type="button"
          class="notes-format-button"
          :class="[format.mark, { on: editor.isActive(format.mark) }]"
          :aria-label="format.label"
          :aria-pressed="editor.isActive(format.mark)"
          @mousedown.prevent
          @click="format.toggle"
        >
          {{ format.letter }}
        </button>
      </div>
    </BubbleMenu>
  </div>
</template>
