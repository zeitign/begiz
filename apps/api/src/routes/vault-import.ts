import { Hono } from 'hono'
import { vaultImport, vaultImportPreview } from '@webs/shared'
import type { AuthEnv } from '../auth.ts'
import { validate } from '../lib/validate.ts'
import { importBookmarks, previewImport } from '../lib/vault-import.ts'

// A browser's bookmarks file, in two steps: the preview saves nothing; the import saves everything or nothing.
export const vaultImportRoutes = new Hono<AuthEnv>()
  .post('/preview', validate('json', vaultImportPreview), async (context) => {
    return context.json(await previewImport(context.get('userId'), context.req.valid('json').html))
  })

  .post('/', validate('json', vaultImport), async (context) => {
    return context.json(await importBookmarks(context.get('userId'), context.req.valid('json')), 201)
  })
