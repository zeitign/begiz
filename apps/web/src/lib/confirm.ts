import { readonly, ref } from 'vue'

// The app's yes-or-no questions, such as before deleting, asked in the ConfirmDialog that App.vue keeps
// ready, in place of the browser's grey confirm(). One question at a time: a new one answers the last no.

type ConfirmQuestion = { question: string; detail: string; confirmLabel: string }
type PendingQuestion = ConfirmQuestion & { id: number; answer: (isConfirmed: boolean) => void }

const pending = ref<PendingQuestion | null>(null)
let lastQuestionId = 0

export const pendingQuestion = readonly(pending)

/** Resolves true when the answer is yes, false when it is Keep, Escape or another question. */
export function askToConfirm(question: ConfirmQuestion): Promise<boolean> {
  pending.value?.answer(false)
  return new Promise((resolve) => {
    const id = ++lastQuestionId
    pending.value = {
      ...question,
      id,
      answer: (isConfirmed) => {
        if (pending.value?.id === id) pending.value = null
        resolve(isConfirmed)
      },
    }
  })
}
