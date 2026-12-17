import { readFileSync } from 'node:fs'
import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { db } from '../src/db/client.ts'
import { createUserClient } from './api-client.ts'

const notesToHtml = readFileSync(new URL('../drizzle/0010_notes_html.sql', import.meta.url), 'utf8')

describe('the migration of plain notes to HTML', () => {
  it('escapes the text and makes each line a paragraph', async () => {
    const user = await createUserClient()
    const withNotes = await (
      await user.post('/webs', {
        url: 'https://example.com',
        title: 'With notes',
        notes: 'Fish & <chips>\r\nSecond line\n\nAfter a gap',
      })
    ).json()
    const withoutNotes = await (await user.post('/webs', { url: 'https://example.com', title: 'Without' })).json()

    await db.execute(sql.raw(notesToHtml))

    const notesOf = async (webId: string) => (await (await user.get(`/webs/${webId}`)).json()).notes
    expect(await notesOf(withNotes.id)).toBe(
      '<p>Fish &amp; &lt;chips&gt;</p><p>Second line</p><p></p><p>After a gap</p>',
    )
    expect(await notesOf(withoutNotes.id)).toBe('')
  })

  it('leaves notes already written as HTML as they are', async () => {
    const user = await createUserClient()
    const html = '<p>Already <strong>rich</strong></p>'
    const web = await (await user.post('/webs', { url: 'https://example.com', title: 'Rich', notes: html })).json()

    await db.execute(sql.raw(notesToHtml))

    expect((await (await user.get(`/webs/${web.id}`)).json()).notes).toBe(html)
  })
})
