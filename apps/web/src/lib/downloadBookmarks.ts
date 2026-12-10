import { api } from './api'

/** Today in the user's own time zone, as 2026-12-09. */
function localDate() {
  const today = new Date()
  const twoDigits = (value: number) => String(value).padStart(2, '0')
  return `${today.getFullYear()}-${twoDigits(today.getMonth() + 1)}-${twoDigits(today.getDate())}`
}

/** Saves the export as a file, dated with the user's day: begiz-bookmarks-2026-12-09.html. The request
 * needs the session, so the file is fetched and handed to the browser rather than linked to. */
export async function downloadBookmarks() {
  const response = await api.vault.export.$get()
  const fileUrl = URL.createObjectURL(await response.blob())
  const downloadLink = document.createElement('a')
  downloadLink.href = fileUrl
  downloadLink.download = `begiz-bookmarks-${localDate()}.html`
  downloadLink.click()
  // Firefox may still be reading the file right after the click.
  setTimeout(() => URL.revokeObjectURL(fileUrl), 60_000)
}
