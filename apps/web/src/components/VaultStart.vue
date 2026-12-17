<script setup lang="ts">
// The Vault before its first category: one sheet, split in the two ways to start, filling the page.
defineEmits<{ newCategory: [] }>()
</script>

<template>
  <section class="vault-start-sheet" aria-label="Start your vault">
    <div class="vault-start-way">
      <div class="vault-start-way-body">
        <p class="vault-start-label">Bring your browser in.</p>
        <h2 class="vault-start-title">Import</h2>
        <ol class="vault-start-steps">
          <li><span>01</span><span>Export the bookmarks from your browser.</span></li>
          <li><span>02</span><span>Choose the file and mark its folders.</span></li>
        </ol>
      </div>
      <RouterLink :to="{ name: 'vault-import' }" class="vault-start-action primary">
        <span class="vault-start-action-label">Import bookmarks</span> <span class="vault-start-action-arrow" aria-hidden="true">→</span>
      </RouterLink>
    </div>

    <div class="vault-start-way">
      <div class="vault-start-way-body">
        <p class="vault-start-label">One category at a time.</p>
        <h2 class="vault-start-title">Start empty</h2>
        <p class="vault-start-text">Name your first category, then keep links in it with Save web.</p>
      </div>
      <button type="button" class="vault-start-action" @click="$emit('newCategory')">
        <span class="vault-start-action-label">New category</span> <span class="vault-start-action-arrow" aria-hidden="true">→</span>
      </button>
    </div>
  </section>
</template>
