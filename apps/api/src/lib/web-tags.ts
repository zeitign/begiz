import { eq, inArray } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { tags, webTags } from '../db/schema.ts'

/** The tag names of each mosaic web, in alphabetical order. */
export async function findTagNamesByWebId(webIds: string[]) {
  const tagNamesByWebId = new Map<string, string[]>()
  if (webIds.length === 0) return tagNamesByWebId
  const rows = await db
    .select({ webId: webTags.webId, name: tags.name })
    .from(webTags)
    .innerJoin(tags, eq(tags.id, webTags.tagId))
    .where(inArray(webTags.webId, webIds))
    .orderBy(tags.name)
  for (const row of rows) {
    tagNamesByWebId.set(row.webId, [...(tagNamesByWebId.get(row.webId) ?? []), row.name])
  }
  return tagNamesByWebId
}
