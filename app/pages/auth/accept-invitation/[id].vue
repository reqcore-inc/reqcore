<script setup lang="ts">
import { Building2, UserPlus, Loader2, AlertTriangle, Check, MailWarning, RefreshCw } from 'lucide-vue-next'

definePageMeta({
  layout: 'auth',
})

useSeoMeta({
  title: 'Accept Invitation',
  description: 'Accept an organization invitation on Reqcore',
  robots: 'noindex, nofollow',
})

const route = useRoute()
const localePath = useLocalePath()
const { fetchInviteLanding } = useContextualInvite()

const invitationId = computed(() => route.params.id as string)

// ─────────────────────────────────────────────
// State
// ─────────────────────────────────────────────
const isAccepting = ref(false)
const error = ref('')
const success = ref(false)
const joinedOrgName = ref('')

// Check authentication state.
//
// Deliberately *not* `authClient.useSession(useFetch)`: that ref is still empty
// when this page mounts, because Better Auth refetches /get-session after
// hydration rather than reading the SSR payload. A signed-in visitor therefore
// looked signed out for the first few hundred milliseconds, the auto-accept
// below skipped, and they were left on the "sign in or create an account"
// prompt — whose links then bounce off the guest middleware straight back to
// this same URL, which Vue Router discards as a redundant navigation. Both
// buttons appear dead. Ask the server once, and hold the prompt back until the
// answer is in.
const sessionUser = ref<{ email: string, emailVerified: boolean } | null>(null)
const sessionChecked = ref(false)
const isAuthenticated = computed(() => !!sessionUser.value)

async function loadSession() {
  const fresh = await authClient.getSession().catch(() => null)
  sessionUser.value = fresh?.data?.user ?? null
  sessionChecked.value = true
  return sessionUser.value
}

// ─────────────────────────────────────────────
// Email verification gate
// ─────────────────────────────────────────────
// An invitation is a claim about one mailbox, so accepting it is the one place
// this app treats an email address as an identity. Verification is otherwise
// deferred (requireBeforeSignIn is false), which means a forwarded invite link
// would let anyone sign up as the invitee and take their place — including the
// hiring-team and department access staged for that address. Better Auth
// enforces this server-side (requireEmailVerificationOnInvitation); the check
// here is only so the page can offer the way out instead of a dead error.
const VERIFICATION_ERROR_CODES = new Set([
  'EMAIL_VERIFICATION_REQUIRED_BEFORE_ACCEPTING_OR_REJECTING_INVITATION',
  'EMAIL_VERIFICATION_REQUIRED_FOR_INVITATION',
])

const needsVerification = ref(false)
const stillUnverified = ref(false)
// The session composable caches `emailVerified`, so someone who verified in
// another tab would be told to verify forever. Set once a fresh getSession()
// says otherwise.
const verifiedSinceLoad = ref(false)
const userEmail = computed(() => sessionUser.value?.email ?? '')

/** Re-check verification against the server before retrying the accept. */
async function retryAfterVerification() {
  stillUnverified.value = false
  const fresh = await loadSession()

  if (fresh && !fresh.emailVerified) {
    stillUnverified.value = true
    return
  }

  verifiedSinceLoad.value = true
  needsVerification.value = false
  await handleAccept()
}

const resendState = ref<'idle' | 'sending' | 'sent'>('idle')
const resendError = ref('')

async function resendVerification() {
  if (!userEmail.value || resendState.value !== 'idle') return

  resendState.value = 'sending'
  resendError.value = ''

  try {
    const result = await authClient.sendVerificationEmail({
      email: userEmail.value,
      callbackURL: route.fullPath,
    })
    if (result.error) throw new Error(result.error.message ?? 'Verification email could not be sent.')
    resendState.value = 'sent'
  }
  catch (err: unknown) {
    resendState.value = 'idle'
    resendError.value = err instanceof Error ? err.message : 'Verification email could not be sent.'
  }
}

// ─────────────────────────────────────────────
// Auto-accept when authenticated
// ─────────────────────────────────────────────
async function handleAccept() {
  if (!isAuthenticated.value || !invitationId.value) return

  // Skip the round trip when the session already says the address is
  // unproven — the server would refuse anyway.
  if (!verifiedSinceLoad.value && sessionUser.value && !sessionUser.value.emailVerified) {
    needsVerification.value = true
    return
  }

  isAccepting.value = true
  error.value = ''
  needsVerification.value = false

  try {
    const result = await authClient.organization.acceptInvitation({
      invitationId: invitationId.value,
    })

    if (result.error) {
      if (VERIFICATION_ERROR_CODES.has(String(result.error.code ?? ''))) {
        needsVerification.value = true
      }
      else {
        error.value = result.error.message ?? 'Failed to accept invitation.'
      }
      isAccepting.value = false
      return
    }

    success.value = true
    joinedOrgName.value = result.data?.member?.organizationId ?? ''

    // Set the joined org as active and redirect to dashboard
    if (result.data?.member?.organizationId) {
      await authClient.organization.setActive({
        organizationId: result.data.member.organizationId,
      })
    }

    // An invitation sent from a job, candidate or interview page lands there
    // (shared/invite-context.ts); a plain one answers 404 and goes to the
    // dashboard as before.
    const landing = await fetchInviteLanding(invitationId.value)

    setTimeout(() => {
      window.location.href = localePath(landing?.landingPath ?? '/dashboard')
    }, 1500)
  }
  catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to accept invitation'
    error.value = message
  }
  finally {
    isAccepting.value = false
  }
}

/** Drop the current session and return here, so the invited address can sign in. */
async function signOutAndRetry() {
  await authClient.signOut().catch(() => {})
  clearNuxtData()
  window.location.href = localePath({
    path: '/auth/sign-in',
    query: { invitation: invitationId.value },
  })
}

// Auto-accept on mount if already authenticated
onMounted(async () => {
  if (await loadSession()) {
    await handleAccept()
  }
})
</script>

<template>
  <!-- Success state -->
  <div v-if="success" class="flex flex-col items-center gap-4 py-6">
    <div class="flex items-center justify-center size-12 rounded-full bg-success-100 dark:bg-success-950 text-success-600 dark:text-success-400">
      <Check class="size-6" />
    </div>
    <div class="text-center">
      <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-1">You're in!</h2>
      <p class="text-sm text-surface-500 dark:text-surface-400">
        Invitation accepted. Redirecting to dashboard…
      </p>
    </div>
  </div>

  <!-- Accepting state — covers both the session lookup and the accept call, so
       a signed-in visitor never sees the sign-in prompt flash past. -->
  <div v-else-if="isAccepting || !sessionChecked" class="flex flex-col items-center gap-3 py-8">
    <div class="size-6 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
    <p class="text-sm text-surface-500 dark:text-surface-400">Accepting invitation…</p>
  </div>

  <!-- Unverified email — the invited address has to be proven first -->
  <div v-else-if="needsVerification" class="flex flex-col items-center gap-4 py-6">
    <div class="flex items-center justify-center size-12 rounded-full bg-warning-100 dark:bg-warning-950 text-warning-600 dark:text-warning-400">
      <MailWarning class="size-6" />
    </div>
    <div class="text-center">
      <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-1">Verify your email first</h2>
      <p class="text-sm text-surface-500 dark:text-surface-400">
        An invitation is tied to one email address, so we need to know
        <span class="font-medium text-surface-900 dark:text-surface-200">{{ userEmail }}</span>
        is yours. Open the verification link we sent, then come back to this page.
      </p>
    </div>
    <p v-if="resendError" class="text-xs text-danger-700 dark:text-danger-400">{{ resendError }}</p>
    <p v-else-if="stillUnverified" class="text-xs text-danger-700 dark:text-danger-400">
      That address is still unverified. Open the link in the email, then try again.
    </p>
    <div class="flex flex-col items-center gap-3 w-full">
      <button
        type="button"
        :disabled="resendState !== 'idle'"
        class="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-warning-300 bg-warning-50 px-4 text-xs font-semibold text-warning-800 transition-colors hover:bg-warning-100 disabled:cursor-default disabled:opacity-70 dark:border-warning-800 dark:bg-warning-950 dark:text-warning-200 dark:hover:bg-warning-900"
        @click="resendVerification"
      >
        <Loader2 v-if="resendState === 'sending'" class="size-3.5 animate-spin" />
        <Check v-else-if="resendState === 'sent'" class="size-3.5" />
        <RefreshCw v-else class="size-3.5" />
        {{ resendState === 'sending' ? 'Sending…' : resendState === 'sent' ? 'Verification link sent' : 'Resend verification link' }}
      </button>
      <button
        class="text-sm text-brand-600 dark:text-brand-400 hover:underline"
        @click="retryAfterVerification"
      >
        I've verified — accept the invitation
      </button>
    </div>
  </div>

  <!-- Error state -->
  <div v-else-if="error" class="flex flex-col items-center gap-4 py-6">
    <div class="flex items-center justify-center size-12 rounded-full bg-danger-100 dark:bg-danger-950 text-danger-600 dark:text-danger-400">
      <AlertTriangle class="size-6" />
    </div>
    <div class="text-center">
      <h2 class="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-1">Invitation error</h2>
      <p class="text-sm text-surface-500 dark:text-surface-400">{{ error }}</p>
      <p v-if="userEmail" class="mt-1 text-xs text-surface-400 dark:text-surface-500">
        You're signed in as {{ userEmail }}.
      </p>
    </div>
    <div class="flex gap-3">
      <button
        class="text-sm text-brand-600 dark:text-brand-400 hover:underline"
        @click="handleAccept"
      >
        Try again
      </button>
      <!-- An invitation names one address, so the usual reason for landing here
           is being signed in as somebody else. Sending them to /auth/sign-in
           with a live session just bounces to the dashboard (guest middleware),
           so drop the session first and come back to this same link. -->
      <button
        v-if="isAuthenticated"
        class="text-sm text-surface-500 dark:text-surface-400 hover:underline"
        @click="signOutAndRetry"
      >
        Sign in as someone else
      </button>
      <NuxtLink
        v-else
        :to="localePath('/auth/sign-in')"
        class="text-sm text-surface-500 dark:text-surface-400 hover:underline no-underline"
      >
        Go to sign in
      </NuxtLink>
    </div>
  </div>

  <!-- Not authenticated — prompt sign in/up -->
  <div v-else class="flex flex-col gap-5">
    <div class="text-center">
      <div class="flex items-center justify-center size-12 rounded-full bg-brand-100 dark:bg-brand-950 text-brand-600 dark:text-brand-400 mx-auto mb-4">
        <Building2 class="size-6" />
      </div>
      <h2 class="text-xl font-semibold text-surface-900 dark:text-surface-100 mb-1">Accept invitation</h2>
      <p class="text-sm text-surface-500 dark:text-surface-400">
        You've been invited to join an organization on Reqcore.
      </p>
    </div>

    <p class="text-sm text-surface-600 dark:text-surface-400 text-center">
      Sign in or create an account to accept this invitation.
    </p>

    <div class="flex gap-3">
      <NuxtLink
        :to="localePath({ path: '/auth/sign-in', query: { invitation: invitationId } })"
        class="flex-1 text-center px-4 py-2.5 bg-brand-600 text-white rounded-md text-sm font-medium hover:bg-brand-700 transition-colors no-underline"
      >
        Sign in
      </NuxtLink>
      <NuxtLink
        :to="localePath({ path: '/auth/sign-up', query: { invitation: invitationId } })"
        class="flex-1 text-center px-4 py-2.5 border border-surface-300 dark:border-surface-700 text-surface-700 dark:text-surface-300 rounded-md text-sm font-medium hover:bg-surface-50 dark:hover:bg-surface-800 transition-colors no-underline"
      >
        Create account
      </NuxtLink>
    </div>
  </div>
</template>
