<script setup lang="ts">
// Resolved per deployment; see useLegalDocuments().
const { urls: LEGAL_DOCUMENT_URLS } = useLegalDocuments()

definePageMeta({
    layout: "auth",
    middleware: ["guest"],
});

useSeoMeta({
    title: "Sign Up",
    description: "Create your Reqcore account",
    robots: "noindex, nofollow",
});

const route = useRoute();
const name = ref("");
const email = ref("");
const password = ref("");
const confirmPassword = ref("");
const error = ref("");
const isLoading = ref(false);
const localePath = useLocalePath();
const { track } = useTrack();
const { trackConversion } = useGoogleAdsConversion();
const { data: authProviders } = await useFetch('/api/auth/providers');
const oidcEnabled = computed(() => authProviders.value?.oidc ?? false);
const oidcProviderName = computed(
    () => authProviders.value?.oidcProviderName || "SSO",
);
const socialLoading = ref<string | null>(null);
const nameInput = ref<HTMLInputElement | null>(null);

// Clickwrap. The acceptance itself is recorded server-side for every account
// however it was created (see the user.create.after hook in server/utils/auth.ts);
// this checkbox is what makes it informed. Social sign-up is blocked until it is
// ticked for the same reason — an OAuth button that skips the terms would make
// the record meaningless.
const acceptedTerms = ref(false);
const termsRow = ref<HTMLElement | null>(null);
const termsCheckbox = ref<HTMLInputElement | null>(null);
// Set while we point the user at the checkbox, so the row they need to tick is
// unmissable instead of silently explaining a greyed-out button.
const termsHighlighted = ref(false);
let termsHighlightTimer: ReturnType<typeof setTimeout> | null = null;

// A disabled button cannot say why it is disabled, so every blocked entry point
// scrolls the clickwrap into view, focuses it and flashes it.
function revealTerms() {
    termsRow.value?.scrollIntoView({ behavior: "smooth", block: "center" });
    termsCheckbox.value?.focus({ preventScroll: true });
    termsHighlighted.value = true;
    if (termsHighlightTimer) clearTimeout(termsHighlightTimer);
    termsHighlightTimer = setTimeout(() => {
        termsHighlighted.value = false;
    }, 2500);
}

onBeforeUnmount(() => {
    if (termsHighlightTimer) clearTimeout(termsHighlightTimer);
});

async function establishSignupLegalProof() {
    await $fetch('/api/legal/signup-intent', {
        method: 'POST',
        body: { accepted: true, businessUse: true },
    });
}

const socialProviders = computed(() => {
    const providers: { id: string; name: string }[] = [];
    if (authProviders.value?.google) providers.push({ id: "google", name: "Google" });
    if (authProviders.value?.github) providers.push({ id: "github", name: "GitHub" });
    if (authProviders.value?.microsoft) providers.push({ id: "microsoft", name: "Microsoft" });
    return providers;
});

onMounted(() => {
    track("signup_page_viewed");
    // Drop the cursor straight into the first field so signup starts typing-ready.
    nameInput.value?.focus();
});

// If the user arrived from an invitation link, we'll redirect back after sign-up
const pendingInvitation = computed(
    () => route.query.invitation as string | undefined,
);
// The only plan a visitor can pick is Free; paid plans are set up after a
// booked demo. `plan=free` is threaded through to the onboarding survey, which
// tags the PostHog person with it.
const hasFreePlanSelected = computed(() => hasFreePlanIntent(route.query));
const onboardingQuery = computed(() =>
    hasFreePlanSelected.value ? { plan: "free" } : undefined,
);

function onboardingCreateOrgPath() {
    return onboardingQuery.value
        ? localePath({
            path: "/onboarding/create-org",
            query: onboardingQuery.value,
        })
        : localePath("/onboarding/create-org");
}

async function handleSignUp() {
    error.value = "";

    if (!acceptedTerms.value) {
        error.value = "Please accept the business terms and privacy policy to continue.";
        revealTerms();
        return;
    }

    if (!name.value || !email.value || !password.value) {
        error.value = "All fields are required.";
        return;
    }

    if (password.value.length < 8) {
        error.value = "Password must be at least 8 characters.";
        return;
    }

    if (password.value !== confirmPassword.value) {
        error.value = "Passwords do not match.";
        return;
    }

    isLoading.value = true;

    track("signup_submitted");

    try {
        await establishSignupLegalProof();
    } catch {
        error.value = "Could not record your acceptance. Please try again.";
        isLoading.value = false;
        return;
    }

    // Verification runs in the background; clicking its link returns the user
    // to the same destination signup is about to open.
    const verificationCallbackURL = pendingInvitation.value
        ? localePath(`/auth/accept-invitation/${pendingInvitation.value}`)
        : onboardingCreateOrgPath();

    const result = await authClient.signUp.email({
        email: email.value,
        password: password.value,
        name: name.value,
        callbackURL: verificationCallbackURL,
    });

    if (result.error) {
        if (result.error.status === 500) {
            error.value =
                result.error.message && result.error.message !== "Server Error"
                    ? result.error.message
                    : 'Sign-up failed due to a server error. If you are self-hosting, make sure the BETTER_AUTH_URL environment variable is set to your deployment domain (e.g. "https://your-app.up.railway.app") and redeploy.';
        } else {
            error.value =
                result.error.message ?? "Sign-up failed. Please try again.";
        }
        track("signup_failed", { error_type: result.error.code ?? "unknown" });
        isLoading.value = false;
        return;
    }

    track("signup_completed");
    trackConversion("signup");

    clearNuxtData();

    if (!result.data?.token) {
        error.value = "Your account was created, but sign-in could not be completed. Please sign in to continue.";
        isLoading.value = false;
        return;
    }

    // If the user was accepting an invitation, redirect back to accept it
    if (pendingInvitation.value) {
        await navigateTo(
            localePath(`/auth/accept-invitation/${pendingInvitation.value}`),
        );
    } else {
        await navigateTo(onboardingCreateOrgPath());
    }
}

async function handleSsoSignUp() {
    if (!acceptedTerms.value) {
        error.value = "Please accept the terms and privacy policy to continue.";
        revealTerms();
        return;
    }
    isLoading.value = true;
    error.value = "";
    const callbackURL = pendingInvitation.value
        ? localePath(`/auth/accept-invitation/${pendingInvitation.value}`)
        : onboardingCreateOrgPath();
    try {
        await establishSignupLegalProof();
        // better-auth 1.7 registers genericOAuth providers as social providers.
        await authClient.signIn.social({
            provider: "oidc",
            callbackURL,
        });
    } catch (e: unknown) {
        error.value =
            e instanceof Error
                ? e.message
                : "SSO sign-up failed. Please try again.";
        isLoading.value = false;
    }
}

/**
 * Social sign-up — Google, GitHub, Microsoft.
 * Uses better-auth's built-in signIn.social() which handles the full OAuth redirect flow.
 * New users are auto-registered on first social login.
 */
async function handleSocialSignUp(providerId: string) {
    if (!acceptedTerms.value) {
        error.value = "Please accept the terms and privacy policy to continue.";
        revealTerms();
        return;
    }
    socialLoading.value = providerId;
    error.value = "";
    const callbackURL = pendingInvitation.value
        ? localePath(`/auth/accept-invitation/${pendingInvitation.value}`)
        : onboardingCreateOrgPath();
    try {
        await establishSignupLegalProof();
        await authClient.signIn.social({
            provider: providerId as "google" | "github" | "microsoft",
            callbackURL,
        });
    } catch (e: unknown) {
        error.value =
            e instanceof Error
                ? e.message
                : "Social sign-up failed. Please try again.";
        socialLoading.value = null;
    }
}
</script>

<template>
    <form class="flex flex-col gap-4" @submit.prevent="handleSignUp">
        <div class="mb-2">
            <h2 class="bg-gradient-to-br from-surface-900 to-surface-600 bg-clip-text text-2xl font-semibold tracking-tight text-transparent dark:from-white dark:to-surface-400">
                Create your account
            </h2>
            <p class="mt-1.5 text-sm text-surface-500 dark:text-surface-400">
                Start sorting your applicant flood in minutes.
            </p>
        </div>

        <div
            v-if="error"
            class="rounded-lg border border-danger-200 dark:border-danger-800 bg-danger-50 dark:bg-danger-950 p-3 text-sm text-danger-700 dark:text-danger-400"
        >
            {{ error }}
        </div>

        <!--
            The locked social/SSO buttons cannot explain themselves, so one quiet
            line does. Tapping it — or a locked button — scrolls to the checkbox
            and flashes it (revealTerms), so the hint itself can stay short.
        -->
        <button
            v-if="!acceptedTerms && (socialProviders.length || oidcEnabled)"
            type="button"
            class="inline-flex items-center gap-1.5 self-center rounded-md px-1.5 py-0.5 text-xs text-surface-500 transition-colors hover:text-surface-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-surface-400 dark:hover:text-surface-100"
            @click="revealTerms()"
        >
            <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
            Accept the terms below to continue
        </button>

        <!-- Social sign-up providers (Google, GitHub, Microsoft) -->
        <template v-if="socialProviders.length">
            <!--
                These buttons stay locked until the clickwrap is ticked. Say so up
                front, and let the click itself jump to the checkbox: the buttons
                carry `disabled:pointer-events-none` so a click on a locked button
                reaches this wrapper instead of being swallowed.
            -->
            <div class="flex flex-col gap-2.5" @click="!acceptedTerms && revealTerms()">
                <button
                    v-for="provider in socialProviders"
                    :key="provider.id"
                    type="button"
                    :disabled="!!socialLoading || isLoading || !acceptedTerms"
                    :title="acceptedTerms ? undefined : `Accept the terms below to continue with ${provider.name}`"
                    class="relative px-4 py-2.5 rounded-lg text-sm font-medium shadow-sm transition-all flex items-center justify-center gap-3 disabled:opacity-45 disabled:shadow-none disabled:pointer-events-none border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-800 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-700 hover:border-surface-300 dark:hover:border-surface-600"
                    @click="handleSocialSignUp(provider.id)"
                >
                    <template v-if="socialLoading === provider.id">
                        <svg class="animate-spin size-4 text-surface-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" /></svg>
                        Redirecting…
                    </template>
                    <template v-else>
                        <!-- Google icon -->
                        <svg v-if="provider.id === 'google'" class="size-5" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                        </svg>
                        <!-- GitHub icon -->
                        <svg v-else-if="provider.id === 'github'" class="size-5 text-surface-900 dark:text-surface-100" viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
                            <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
                        </svg>
                        <!-- Microsoft icon -->
                        <svg v-else-if="provider.id === 'microsoft'" class="size-5" viewBox="0 0 23 23" xmlns="http://www.w3.org/2000/svg">
                            <rect x="1" y="1" width="10" height="10" fill="#F25022"/>
                            <rect x="12" y="1" width="10" height="10" fill="#7FBA00"/>
                            <rect x="1" y="12" width="10" height="10" fill="#00A4EF"/>
                            <rect x="12" y="12" width="10" height="10" fill="#FFB900"/>
                        </svg>
                        Continue with {{ provider.name }}
                    </template>
                </button>
            </div>

            <div v-if="!oidcEnabled" class="flex items-center gap-3 text-xs text-surface-400 dark:text-surface-500">
                <span class="h-px flex-1 bg-gradient-to-r from-transparent to-surface-200 dark:to-surface-700" />
                <span>or continue with email</span>
                <span class="h-px flex-1 bg-gradient-to-l from-transparent to-surface-200 dark:to-surface-700" />
            </div>
        </template>

        <!-- SSO sign-up — only shown when OIDC is configured via environment variables -->
        <template v-if="oidcEnabled">
            <div @click="!acceptedTerms && revealTerms()">
            <button
                type="button"
                :disabled="isLoading || !acceptedTerms"
                :title="acceptedTerms ? undefined : `Accept the terms below to continue with ${oidcProviderName}`"
                class="w-full px-4 py-2.5 bg-surface-800 dark:bg-surface-200 text-white dark:text-surface-900 rounded-lg text-sm font-medium hover:bg-surface-900 dark:hover:bg-surface-300 disabled:opacity-45 disabled:pointer-events-none transition-colors flex items-center justify-center gap-2"
                @click="handleSsoSignUp"
            >
                <template v-if="isLoading">Redirecting…</template>
                <template v-else>
                    Sign up with {{ oidcProviderName }}
                    <span class="inline-flex items-center rounded-full bg-amber-400/20 px-1.5 py-0.5 text-3xs font-medium text-amber-200">Beta</span>
                </template>
            </button>
            </div>

            <div class="flex items-center gap-3 text-xs text-surface-400 dark:text-surface-500">
                <span class="h-px flex-1 bg-gradient-to-r from-transparent to-surface-200 dark:to-surface-700" />
                <span>or continue with email</span>
                <span class="h-px flex-1 bg-gradient-to-l from-transparent to-surface-200 dark:to-surface-700" />
            </div>
        </template>

        <label
            class="flex flex-col gap-1.5 text-sm font-medium text-surface-700 dark:text-surface-300"
        >
            <span>Name</span>
            <input
                ref="nameInput"
                v-model="name"
                type="text"
                autocomplete="name"
                required
                class="px-3 py-2 border border-surface-200 dark:border-surface-700 rounded-lg text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800/80 shadow-xs outline-none transition-[border-color,box-shadow] hover:border-surface-300 dark:hover:border-surface-600 focus:border-brand-500 dark:focus:border-brand-500 focus:ring-[3px] focus:ring-brand-500/10"
            />
        </label>

        <label
            class="flex flex-col gap-1.5 text-sm font-medium text-surface-700 dark:text-surface-300"
        >
            <span>Email</span>
            <input
                v-model="email"
                type="email"
                autocomplete="email"
                required
                class="px-3 py-2 border border-surface-200 dark:border-surface-700 rounded-lg text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800/80 shadow-xs outline-none transition-[border-color,box-shadow] hover:border-surface-300 dark:hover:border-surface-600 focus:border-brand-500 dark:focus:border-brand-500 focus:ring-[3px] focus:ring-brand-500/10"
            />
        </label>

        <label
            class="flex flex-col gap-1.5 text-sm font-medium text-surface-700 dark:text-surface-300"
        >
            <span>Password</span>
            <input
                v-model="password"
                type="password"
                autocomplete="new-password"
                required
                minlength="8"
                class="px-3 py-2 border border-surface-200 dark:border-surface-700 rounded-lg text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800/80 shadow-xs outline-none transition-[border-color,box-shadow] hover:border-surface-300 dark:hover:border-surface-600 focus:border-brand-500 dark:focus:border-brand-500 focus:ring-[3px] focus:ring-brand-500/10"
            />
        </label>

        <label
            class="flex flex-col gap-1.5 text-sm font-medium text-surface-700 dark:text-surface-300"
        >
            <span>Confirm password</span>
            <input
                v-model="confirmPassword"
                type="password"
                autocomplete="new-password"
                required
                class="px-3 py-2 border border-surface-200 dark:border-surface-700 rounded-lg text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800/80 shadow-xs outline-none transition-[border-color,box-shadow] hover:border-surface-300 dark:hover:border-surface-600 focus:border-brand-500 dark:focus:border-brand-500 focus:ring-[3px] focus:ring-brand-500/10"
            />
        </label>

        <!--
            Styled as a step rather than fine print: it is what unlocks every
            sign-up button, and `termsHighlighted` flashes it when a locked
            button sends the visitor here.
        -->
        <label
            ref="termsRow"
            class="flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs leading-snug transition-all"
            :class="termsHighlighted
                ? 'border-warning-400 bg-warning-50 text-surface-700 ring-[3px] ring-warning-500/25 dark:border-warning-600 dark:bg-warning-950 dark:text-surface-200'
                : acceptedTerms
                    ? 'border-success-200 bg-success-50/60 text-surface-600 dark:border-success-800 dark:bg-success-950/40 dark:text-surface-400'
                    : 'border-surface-200 bg-surface-50 text-surface-600 hover:border-surface-300 dark:border-surface-700 dark:bg-surface-800/50 dark:text-surface-400 dark:hover:border-surface-600'"
        >
            <input
                ref="termsCheckbox"
                v-model="acceptedTerms"
                type="checkbox"
                required
                class="mt-0.5 size-4 shrink-0 accent-brand-600"
            />
            <span>
                <span v-if="!acceptedTerms" class="mb-0.5 block text-2xs font-semibold uppercase tracking-wide text-surface-500 dark:text-surface-400">Required to continue</span>
                I sign up in connection with a business, not mainly as a consumer, and accept the
                <a
                    :href="LEGAL_DOCUMENT_URLS.termsOfService"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-brand-600 dark:text-brand-400 hover:underline"
                >Terms</a>,
                <a
                    :href="LEGAL_DOCUMENT_URLS.privacyPolicy"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-brand-600 dark:text-brand-400 hover:underline"
                >Privacy Policy</a>
                and
                <a
                    :href="LEGAL_DOCUMENT_URLS.dataProcessingAgreement"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-brand-600 dark:text-brand-400 hover:underline"
                >Data Processing Agreement</a>. If I create an organisation or otherwise accept for it, I confirm I am authorised to bind it.
            </span>
        </label>

        <button
            type="submit"
            :disabled="isLoading || !acceptedTerms"
            class="mt-2 px-4 py-2.5 rounded-lg text-sm font-semibold text-white bg-gradient-to-b from-brand-500 to-brand-600 shadow-sm shadow-brand-600/25 ring-1 ring-inset ring-white/15 transition-all hover:from-brand-600 hover:to-brand-700 hover:shadow-md hover:shadow-brand-600/30 disabled:opacity-60 disabled:shadow-none"
        >
            {{ isLoading ? "Creating account…" : "Sign up" }}
        </button>

        <p class="text-center text-sm text-surface-500 dark:text-surface-400">
            Already have an account?
            <NuxtLink
                :to="
                    pendingInvitation
                        ? $localePath({
                              path: '/auth/sign-in',
                              query: { invitation: pendingInvitation },
                          })
                        : $localePath('/auth/sign-in')
                "
                class="text-brand-600 dark:text-brand-400 hover:underline"
                >Sign in</NuxtLink
            >
        </p>
    </form>
</template>
