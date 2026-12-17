<script setup lang="ts">
import { computed, ref } from 'vue'
import { useTags } from '../lib/queries'
import { useTypewriter } from '../lib/typewriter'

type Tag = { name: string; webCount: number }

const { data: tags, isPending, error } = useTags()

const searchInput = ref('')
const searchPlaceholder = useTypewriter(['THAT TAG?', 'TYPOGRAPHY?', 'THE GOOD ONE?'])

// A slight tilt per tag, repeating, so the cloud looks hand-placed without moving on every visit.
const TAG_TILTS = [-3, 2, -1, 3, -2, 1, 0, -2, 2, -1]

/** The API sends the most used first: alternating one big and two small spreads the heavy words. */
function spreadBySize(tagsByUse: Tag[]) {
  const remaining = [...tagsByUse]
  const spread: Tag[] = []
  while (remaining.length) {
    spread.push(remaining.shift()!)
    spread.push(...remaining.splice(-2).reverse())
  }
  return spread
}

const websLabel = (webCount: number) => (webCount === 1 ? '1 web' : `${webCount} webs`)

const searchedText = computed(() => searchInput.value.trim().toLowerCase())

const cloudTags = computed(() => {
  const tagsByUse = tags.value ?? []
  const mostWebs = Math.max(1, ...tagsByUse.map((tag) => tag.webCount))
  return spreadBySize(tagsByUse).map((tag, index) => {
    const matchesSearch = tag.name.toLowerCase().includes(searchedText.value)
    return {
      ...tag,
      websLabel: websLabel(tag.webCount),
      // Size and weight grow with use; the CSS turns the share into pixels and weight.
      style: { '--tag-share': tag.webCount / mostWebs, '--tag-tilt': `${TAG_TILTS[index % TAG_TILTS.length]}deg` },
      isMatch: searchedText.value !== '' && matchesSearch,
      isHidden: !matchesSearch,
    }
  })
})

const matchCount = computed(() => cloudTags.value.filter((tag) => !tag.isHidden).length)

const tagCountLabel = computed(() => {
  const tagCount = cloudTags.value.length
  const total = tagCount === 1 ? '1 tag' : `${tagCount} tags`
  return searchedText.value ? `${matchCount.value} of ${total}` : total
})
</script>

<template>
  <main class="page wide stack">
    <div class="filter-bar mosaic-filter-bar tags-filter-bar">
      <div class="search-sentence">
        <label for="tag-search" class="search-sentence-text">I'm looking for</label>
        <div class="search-box">
          <input
            id="tag-search"
            v-model="searchInput"
            type="search"
            autocomplete="off"
            :placeholder="searchPlaceholder.displayedText.value"
            @focus="searchPlaceholder.pause"
            @blur="searchPlaceholder.resume"
          />
          <span class="filter-stripes" aria-hidden="true"></span>
        </div>
        <span class="search-sentence-text">among my tags</span>
      </div>
      <p class="tags-count">{{ tagCountLabel }}</p>
    </div>

    <p v-if="error" class="error">{{ error.message }}</p>
    <p v-else-if="isPending">Loading…</p>
    <p v-else-if="!cloudTags.length" class="muted">No tags yet. They are added when saving or editing a web.</p>
    <template v-else>
      <div class="tag-cloud">
        <RouterLink
          v-for="tag in cloudTags"
          :key="tag.name"
          :to="{ name: 'home', query: { tags: tag.name } }"
          class="tag-cloud-tag"
          :class="{ 'is-match': tag.isMatch, 'is-hidden': tag.isHidden }"
          :style="tag.style"
          :tabindex="tag.isHidden ? -1 : undefined"
          :aria-label="`${tag.name}, ${tag.websLabel}`"
        >
          {{ tag.name }}<span class="tag-cloud-count" aria-hidden="true">{{ tag.webCount }}</span>
        </RouterLink>
      </div>
      <p v-if="!matchCount" class="muted">No tag called «{{ searchInput.trim() }}».</p>
    </template>
  </main>
</template>
