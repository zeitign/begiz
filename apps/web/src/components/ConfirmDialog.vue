<script setup lang="ts">
import { onMounted, ref, useId } from 'vue'

// A question to answer before going on, such as before deleting (lib/confirm.ts). It opens as a modal
// <dialog> in the contrast colour, so it stands out from the page: the page behind waits, Escape answers
// no, and the safe answer has the focus.
defineProps<{ question: string; detail: string; confirmLabel: string }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()

const dialog = ref<HTMLDialogElement>()
const questionId = useId()

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog ref="dialog" class="confirm-dialog" :aria-labelledby="questionId" @cancel.prevent="emit('cancel')">
    <div class="confirm-dialog-card">
      <div class="confirm-dialog-text">
        <h2 :id="questionId" class="confirm-dialog-question">{{ question }}</h2>
        <p class="confirm-dialog-detail">{{ detail }}</p>
      </div>
      <div class="vault-tray-actions">
        <button type="button" class="vault-tray-action" @click="emit('confirm')">{{ confirmLabel }}</button>
        <button type="button" class="vault-tray-action" autofocus @click="emit('cancel')">Keep</button>
      </div>
    </div>
  </dialog>
</template>
