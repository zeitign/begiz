import { Hono } from 'hono'
import type { AuthEnv } from '../auth.ts'
import { exportBookmarks } from '../lib/vault-export.ts'

// The bookmarks file to download: the front names it with the user's own date.
export const vaultExportRoutes = new Hono<AuthEnv>().get('/', async (context) => {
  return context.body(await exportBookmarks(context.get('userId')), 200, {
    'Content-Type': 'text/html; charset=utf-8',
  })
})
