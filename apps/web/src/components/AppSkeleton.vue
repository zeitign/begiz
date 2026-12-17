<script setup lang="ts">
import SkeletonCards from './SkeletonCards.vue'
</script>

<!-- Shown while the session is checked: the mosaic as it will look, with what is already known as text. -->
<template>
  <div role="status" aria-label="Loading">
    <header class="app-header skeleton" aria-hidden="true">
      <span class="header-bar">
        <span class="header-side header-side-mosaic is-current">
          <span class="header-pill">
            <span class="header-space">Mosaic</span>
            <span class="header-plus"></span>
          </span>
        </span>
        <span class="header-wordmark"></span>
        <span class="header-side header-side-vault">
          <span class="header-pill">
            <span class="header-space">Vault</span>
            <span class="header-plus"></span>
          </span>
        </span>
      </span>
      <span class="header-corner">
        <span class="header-theme"><span class="skeleton-box skeleton-round"></span></span>
        <span class="header-sign-out">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <path d="M16 17l5-5-5-5M21 12H9" />
          </svg>
        </span>
      </span>
    </header>
    <main class="page wide stack">
      <div class="filter-bar mosaic-filter-bar skeleton" aria-hidden="true">
        <span class="search-sentence">
          <span class="search-sentence-text">I'm gonna search</span>
          <span class="search-box">
            <span class="search-box-placeholder"></span>
            <span class="filter-stripes"></span>
          </span>
          <span class="search-sentence-text">in this mosaic</span>
        </span>
        <span class="filter-frame">
          <span class="filter-cells">
            <span class="filter-dropdown"><span class="filter-trigger">Tags</span></span>
            <span class="filter-dropdown"><span class="filter-trigger">Order</span></span>
          </span>
          <span class="filter-stripes"></span>
        </span>
      </div>
      <SkeletonCards />
    </main>
  </div>
</template>
