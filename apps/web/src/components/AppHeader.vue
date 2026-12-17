<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { Space } from '../router'
import { session, supabase } from '../lib/supabase'
import { nextTheme, theme, toggleTheme } from '../lib/theme'

const props = defineProps<{ space: Space }>()

const router = useRouter()

// Menu links are listed from the space outwards: the first one sits next to the "+".
const spaceMenus = [
  {
    space: 'mosaic',
    label: 'Mosaic',
    homeRoute: 'home',
    links: [
      { label: 'Save web', route: 'new' },
      { label: 'Tags', route: 'tags' },
      { label: 'Collections', route: 'collections' },
    ],
  },
  {
    space: 'vault',
    label: 'Vault',
    homeRoute: 'vault',
    links: [{ label: 'Save web', route: 'vault-new' }],
  },
] as const

const isMenuOpen = ref(true)
const pressedSpace = ref<Space | null>(null)
const flashingLinkRoute = ref<string | null>(null)

// Arriving in a space shows its menu.
watch(
  () => props.space,
  () => {
    isMenuOpen.value = true
  },
)

function isOpen(space: Space) {
  return space === props.space && isMenuOpen.value
}

// Cleared first and set on the next frame, so a second press restarts the squash animation.
function press(space: Space) {
  pressedSpace.value = null
  requestAnimationFrame(() => {
    pressedSpace.value = space
  })
}

// The picked menu link blinks inverted before it settles in bold; restarted like the squash.
function flashLink(route: string) {
  flashingLinkRoute.value = null
  requestAnimationFrame(() => {
    flashingLinkRoute.value = route
  })
}

// On the current space the "+" folds or unfolds its menu; on the other one it takes you there.
function pressPlus(space: Space, homeRoute: string) {
  press(space)
  if (space === props.space) isMenuOpen.value = !isMenuOpen.value
  else router.push({ name: homeRoute })
}

function plusLabel(space: Space, label: string) {
  if (space !== props.space) return `Go to ${label}`
  return isMenuOpen.value ? `Hide ${label} menu` : `Show ${label} menu`
}

// The button shows the theme in use; its label says which one a click brings.
const themeToggleLabel = computed(() => `Theme: ${theme.value} · click for ${nextTheme.value}`)

// Under the pointer it previews the theme a click brings. After the click it shows the new theme
// until the pointer leaves, so the click is not answered with yet another icon.
const isPreviewingNextTheme = ref(false)
const shownTheme = computed(() => (isPreviewingNextTheme.value ? nextTheme.value : theme.value))

function changeTheme() {
  toggleTheme()
  isPreviewingNextTheme.value = false
}

const signOutLabel = computed(() => `Sign out · ${session.value?.user.email}`)

function signOut() {
  return supabase.auth.signOut()
}
</script>

<template>
  <header class="app-header">
    <nav class="header-bar" aria-label="Spaces">
      <template v-for="(menu, index) in spaceMenus" :key="menu.space">
        <div
          class="header-side"
          :class="[`header-side-${menu.space}`, { 'is-current': menu.space === space, 'is-open': isOpen(menu.space) }]"
        >
          <span
            class="header-pill"
            :class="{ 'is-pressed': pressedSpace === menu.space }"
            @animationend.self="pressedSpace = null"
          >
            <RouterLink
              :to="{ name: menu.homeRoute }"
              class="header-space"
              :aria-current="menu.space === space ? 'page' : undefined"
              @click="press(menu.space)"
            >
              {{ menu.label }}
            </RouterLink>
            <button
              type="button"
              class="header-plus"
              :aria-label="plusLabel(menu.space, menu.label)"
              :title="plusLabel(menu.space, menu.label)"
              :aria-expanded="menu.space === space ? isMenuOpen : undefined"
              :aria-controls="menu.space === space ? `header-menu-${menu.space}` : undefined"
              @click="pressPlus(menu.space, menu.homeRoute)"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </span>
          <div :id="`header-menu-${menu.space}`" class="header-menu" :inert="!isOpen(menu.space)">
            <div class="header-menu-links">
              <RouterLink
                v-for="link in menu.links"
                :key="link.route"
                :to="{ name: link.route }"
                class="header-menu-link"
                :class="{ 'is-flashing': flashingLinkRoute === link.route }"
                @click="flashLink(link.route)"
                @animationend="flashingLinkRoute = null"
              >
                {{ link.label }}
              </RouterLink>
            </div>
          </div>
        </div>
        <strong v-if="index === 0" class="header-wordmark" role="img" aria-label="Begiz"></strong>
      </template>
    </nav>
    <div class="header-corner">
      <button
        type="button"
        class="header-theme"
        :title="themeToggleLabel"
        :aria-label="themeToggleLabel"
        @pointerenter="isPreviewingNextTheme = true"
        @pointerleave="isPreviewingNextTheme = false"
        @click="changeTheme"
      >
        <Transition :name="isPreviewingNextTheme ? 'theme-icon-preview' : 'theme-icon-return'">
          <svg
            v-if="shownTheme === 'light'"
            key="light"
            class="theme-icon-light"
            viewBox="0 0 24 24"
            width="22"
            height="22"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="5" />
            <path d="M12 1v2.5M12 20.5V23M1 12h2.5M20.5 12H23M4.2 4.2l1.8 1.8M18 18l1.8 1.8M4.2 19.8 6 18M18 6l1.8-1.8" />
          </svg>
          <svg
            v-else-if="shownTheme === 'dark'"
            key="dark"
            class="theme-icon-dark"
            viewBox="0 0 24 24"
            width="22"
            height="22"
            aria-hidden="true"
          >
            <!-- Scaled up to match the sun and the smiley, keeping the same line width. -->
            <path
              d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"
              transform="translate(12 12) scale(1.45) translate(-12.6 -11.4)"
              vector-effect="non-scaling-stroke"
            />
          </svg>
          <svg
            v-else
            key="colour"
            class="theme-icon-colour"
            viewBox="0 0 24 24"
            width="22"
            height="22"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="11" />
            <path d="M7.5 14.5a5.5 5.5 0 0 0 9 0" />
            <path d="M8.5 8.75v1.5M15.5 8.75v1.5" />
          </svg>
        </Transition>
      </button>
      <button type="button" class="header-sign-out" :title="signOutLabel" :aria-label="signOutLabel" @click="signOut">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <path d="M16 17l5-5-5-5M21 12H9" />
        </svg>
      </button>
    </div>
  </header>
</template>
