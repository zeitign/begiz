import { ref } from 'vue'

// Dragging rows onto folders, made with pointer events rather than the browser's drag and drop, which
// Firefox does not start from a button. A press becomes a drag once the pointer moves a few pixels;
// meanwhile the pointer is the grabbing hand, and the folder under it is found by its
// data-drop-folder-id. Holding still over a folder for a moment unfolds it, as in a file manager.
// A right click or Escape lets go of what is dragged: nothing moves, and the browser's menu stays shut.

/** What data-drop-folder-id holds for the Vault's top level, where folders become categories. */
export const VAULT_ROOT_DROP_ID = 'vault-root'

const DRAG_THRESHOLD_PX = 6
const HOLD_TO_UNFOLD_MS = 600
const GRABBING_CLASS = 'is-grabbing'

export function usePointerDrag(options: {
  /** Whether what is dragged can be dropped in this folder. */
  canDropIn: (dropFolderId: string) => boolean
  onDrop: (dropFolderId: string) => void
  /** The pointer has stayed over a folder: a folded one can open to show its subfolders. */
  onHold: (dropFolderId: string) => void
}) {
  const position = ref<{ x: number; y: number } | null>(null)
  /** The folder under the pointer that accepts the drop, or null. */
  const dropFolderId = ref<string | null>(null)
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  let heldFolderId: string | null = null
  // A drag ends with a pointerup that may still click where it started: that click is not a tap.
  let hasJustDragged = false

  function holdOver(folderId: string | null) {
    if (folderId === heldFolderId) return
    heldFolderId = folderId
    clearTimeout(holdTimer)
    if (folderId) holdTimer = setTimeout(() => options.onHold(folderId), HOLD_TO_UNFOLD_MS)
  }

  function stopDragging() {
    document.documentElement.classList.remove(GRABBING_CLASS)
    holdOver(null)
    position.value = null
    dropFolderId.value = null
  }

  /** Starts watching a press; `onStart` runs once it turns into a drag. */
  function press(pressEvent: PointerEvent, onStart: () => void) {
    if (pressEvent.button !== 0) return
    // Cancelled while the left button is still down: the rest of the press is ignored until it is let go.
    let isCancelled = false

    const follow = (moveEvent: PointerEvent) => {
      if (isCancelled) return
      if (!position.value) {
        const distance = Math.hypot(moveEvent.clientX - pressEvent.clientX, moveEvent.clientY - pressEvent.clientY)
        if (distance < DRAG_THRESHOLD_PX) return
        onStart()
        document.documentElement.classList.add(GRABBING_CLASS)
      }
      moveEvent.preventDefault()
      position.value = { x: moveEvent.clientX, y: moveEvent.clientY }
      const folderElement = document
        .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
        ?.closest<HTMLElement>('[data-drop-folder-id]')
      const folderId = folderElement?.dataset.dropFolderId ?? null
      holdOver(folderId)
      dropFolderId.value = folderId && options.canDropIn(folderId) ? folderId : null
    }

    const cancel = () => {
      if (!position.value) return
      isCancelled = true
      stopDragging()
    }
    const cancelOnRightButton = (mouseEvent: MouseEvent) => mouseEvent.button === 2 && cancel()
    const cancelOnEscape = (keyEvent: KeyboardEvent) => keyEvent.key === 'Escape' && cancel()
    const keepMenuShut = (menuEvent: MouseEvent) => {
      if (!position.value && !isCancelled) return
      menuEvent.preventDefault()
      cancel()
    }

    const end = () => {
      window.removeEventListener('pointermove', follow)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('mousedown', cancelOnRightButton)
      window.removeEventListener('keydown', cancelOnEscape)
      window.removeEventListener('contextmenu', keepMenuShut)
      if (!position.value && !isCancelled) return
      hasJustDragged = true
      setTimeout(() => (hasJustDragged = false))
      const droppedIn = dropFolderId.value
      stopDragging()
      if (droppedIn) options.onDrop(droppedIn)
    }

    window.addEventListener('pointermove', follow)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('mousedown', cancelOnRightButton)
    window.addEventListener('keydown', cancelOnEscape)
    window.addEventListener('contextmenu', keepMenuShut)
  }

  return { position, dropFolderId, press, wasJustDragged: () => hasJustDragged }
}
