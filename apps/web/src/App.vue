<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query'
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppHeader from './components/AppHeader.vue'
import AppSkeleton from './components/AppSkeleton.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import ErrorPage from './components/ErrorPage.vue'
import WebInfoWindow from './components/WebInfoWindow.vue'
import { appError } from './lib/appError'
import { pendingQuestion } from './lib/confirm'
import { closeAllInfoWindows, infoWindows } from './lib/infoWindows'
import { isAuthReady, session } from './lib/supabase'

const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()

const currentSpace = computed(() => route.meta.space ?? 'mosaic')

// Signing out here, in another tab, or the API rejecting the session all end the same way.
watch(session, (newSession, oldSession) => {
  if (!oldSession || newSession) return
  closeAllInfoWindows()
  queryClient.clear()
  router.replace({ name: 'login' })
})
</script>

<template>
  <ErrorPage v-if="appError" :kind="appError" />
  <AppSkeleton v-else-if="!isAuthReady" />
  <template v-else>
    <div class="app-layout">
      <AppHeader v-if="session" :space="currentSpace" />
      <RouterView />
    </div>
    <template v-if="session">
      <template v-for="infoWindow in infoWindows" :key="infoWindow.webId">
        <WebInfoWindow v-if="!infoWindow.isMinimized" :info-window="infoWindow" />
      </template>
      <ConfirmDialog
        v-if="pendingQuestion"
        :key="pendingQuestion.id"
        :question="pendingQuestion.question"
        :detail="pendingQuestion.detail"
        :confirm-label="pendingQuestion.confirmLabel"
        @confirm="pendingQuestion.answer(true)"
        @cancel="pendingQuestion.answer(false)"
      />
    </template>
  </template>
</template>
