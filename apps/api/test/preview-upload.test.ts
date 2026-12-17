import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { beforeEach, describe, expect, it } from 'vitest'
import { createUserClient, type UserClient } from './api-client.ts'
import { createPngImage, isStored, publishHtmlPage, publishImage, storedFilePath } from './fake-web.ts'

let user: UserClient
let webId: string

beforeEach(async () => {
  user = await createUserClient()
  const response = await user.post('/webs', { url: 'https://example.com', title: 'Example' })
  webId = (await response.json()).id
})

const uploadPng = async (width: number, height: number) =>
  user.uploadImage(`/webs/${webId}/preview`, new Blob([await createPngImage(width, height)]))

describe('uploading a preview image', () => {
  it('stores the original image and an 800px WebP thumbnail', async () => {
    const response = await uploadPng(1600, 900)

    expect(response.status).toBe(200)
    const web = await response.json()
    expect(web.previewSource).toBe('manual')
    expect(web.fullUrl).toMatch(/-full\.png$/)
    expect(isStored(web.fullUrl)).toBe(true)

    const thumbnail = await sharp(readFileSync(storedFilePath(web.previewUrl))).metadata()
    expect(thumbnail).toMatchObject({ format: 'webp', width: 800, height: 450 })
  })

  it('crops full-page screenshots to the top 1200px in the thumbnail', async () => {
    const web = await (await uploadPng(1000, 6000)).json()

    const thumbnail = await sharp(readFileSync(storedFilePath(web.previewUrl))).metadata()
    expect(thumbnail).toMatchObject({ width: 800, height: 1200 })
  })

  it('replaces the og:image and deletes the previous files', async () => {
    publishHtmlPage('https://studio.example/', '<meta property="og:image" content="/social.png">')
    await publishImage('https://studio.example/social.png')
    const withOgImage = await (
      await user.post('/webs', { url: 'https://studio.example/', title: 'Studio' })
    ).json()
    webId = withOgImage.id

    const firstUpload = await (await uploadPng(900, 900)).json()
    const secondUpload = await (await uploadPng(900, 900)).json()

    expect(isStored(withOgImage.previewUrl)).toBe(false)
    expect(isStored(firstUpload.previewUrl)).toBe(false)
    expect(isStored(firstUpload.fullUrl)).toBe(false)
    expect(isStored(secondUpload.previewUrl)).toBe(true)
  })

  it('detects the format from the content, not from the file name', async () => {
    const jpeg = await sharp(await createPngImage(400, 300)).jpeg().toBuffer()

    const response = await user.uploadImage(`/webs/${webId}/preview`, new Blob([jpeg], { type: 'image/png' }))

    expect((await response.json()).fullUrl).toMatch(/-full\.jpg$/)
  })

  it('rejects files that are not images', async () => {
    const response = await user.uploadImage(
      `/webs/${webId}/preview`,
      new Blob(['<svg onload="alert(1)">'], { type: 'image/png' }),
    )

    expect(response.status).toBe(400)
    expect((await response.json()).message).toBeTruthy()
  })
})

describe('removing the image', () => {
  it('leaves the web without an image and deletes its files', async () => {
    const uploaded = await (await uploadPng(900, 900)).json()

    const response = await user.delete(`/webs/${webId}/preview`)

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ previewUrl: null, fullUrl: null, previewSource: null })
    expect(isStored(uploaded.previewUrl)).toBe(false)
    expect(isStored(uploaded.fullUrl)).toBe(false)
  })

  it('only removes the images of the user’s own webs', async () => {
    const otherUser = await createUserClient()

    expect((await otherUser.delete(`/webs/${webId}/preview`)).status).toBe(404)
  })
})

describe('showing a page’s image before saving', () => {
  const pageImage = (url: string) => user.get(`/webs/page-image?url=${encodeURIComponent(url)}`)

  it('returns a WebP thumbnail of the page’s og:image, without storing it', async () => {
    publishHtmlPage('https://studio.example/', '<meta property="og:image" content="/social.png">')
    await publishImage('https://studio.example/social.png', 1600, 900)

    const response = await pageImage('https://studio.example/')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/webp')
    const thumbnail = await sharp(Buffer.from(await response.arrayBuffer())).metadata()
    expect(thumbnail).toMatchObject({ format: 'webp', width: 800, height: 450 })
  })

  it('says so when the page has no image of its own', async () => {
    publishHtmlPage('https://plain.example/', '<title>Plain</title>')

    const response = await pageImage('https://plain.example/')

    expect(response.status).toBe(404)
    expect((await response.json()).message).toBe('This page has no image of its own')
  })

  it('says so when the page or its image cannot be reached', async () => {
    publishHtmlPage('https://broken.example/', '<meta property="og:image" content="/missing.png">')

    expect((await (await pageImage('https://offline.example/')).json()).message).toBe('Could not read that page')
    expect((await (await pageImage('https://broken.example/')).json()).message).toBe(
      "Could not load the page's image",
    )
  })

  it('only accepts web addresses', async () => {
    expect((await pageImage('file:///etc/passwd')).status).toBe(400)
  })
})
