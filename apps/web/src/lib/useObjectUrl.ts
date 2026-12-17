import { onBeforeUnmount, ref, watch, type Ref } from 'vue'

/** A temporary URL to show a local image (a chosen file or a downloaded blob), freed when it changes. */
export function useObjectUrl(image: Ref<Blob | null>) {
  const objectUrl = ref<string | null>(null)
  const free = () => {
    if (objectUrl.value) URL.revokeObjectURL(objectUrl.value)
  }
  watch(
    image,
    (newImage) => {
      free()
      objectUrl.value = newImage ? URL.createObjectURL(newImage) : null
    },
    { immediate: true },
  )
  onBeforeUnmount(free)
  return objectUrl
}
