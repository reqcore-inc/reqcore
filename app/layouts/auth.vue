<script setup lang="ts">
import { Sun, Moon, Check, CalendarCheck } from "lucide-vue-next";
const { isDark, toggle: toggleColorMode } = useColorMode();

const route = useRoute();

// The auth pages carry a small note about the Free plan on sign-up. Paid plans
// are set up on a demo call, so there is nothing to pick here.
const isSignUp = computed(() => route.path.includes("/auth/sign-up"));
const isSignIn = computed(() => route.path.includes("/auth/sign-in"));
const { url: bookDemoUrl, trackClick: trackBookDemo } = useBookDemo();
</script>

<template>
    <div class="relative min-h-screen overflow-hidden bg-surface-50 dark:bg-surface-950">
        <!-- Ambient background — two soft brand-tinted glows behind the form.
             Decorative only; sits under the aside (z-20) and form (z-10). -->
        <div aria-hidden="true" class="pointer-events-none absolute inset-0">
            <div
                class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-300/60 to-transparent dark:via-brand-500/30"
            />
            <div
                class="absolute -top-56 left-1/2 h-[30rem] w-[60rem] -translate-x-1/2 rounded-full bg-brand-300/20 blur-3xl dark:bg-brand-500/[0.09]"
            />
            <div
                class="absolute -bottom-48 -left-48 size-[28rem] rounded-full bg-brand-200/25 blur-3xl dark:bg-brand-600/[0.06]"
            />
        </div>

        <!-- Top-left controls -->
        <div class="absolute left-4 top-4 z-20 flex items-center gap-2">
            <ClientOnly>
                <button
                    class="inline-flex size-8 items-center justify-center rounded-lg border-0 bg-transparent text-surface-500 transition-all duration-200 hover:bg-surface-100 hover:text-surface-700 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-200"
                    :title="
                        isDark ? 'Switch to light mode' : 'Switch to dark mode'
                    "
                    @click="toggleColorMode"
                >
                    <Sun v-if="isDark" class="size-4" />
                    <Moon v-else class="size-4" />
                </button>
                <template #fallback>
                    <div class="size-8" aria-hidden="true" />
                </template>
            </ClientOnly>
            <LanguageSwitcher align="left" />
        </div>

        <!-- ── Brand panel (large screens) — pinned to the right edge so the form
         can sit dead-center of the screen while the branding stays on the
         side. Hidden below xl, where there isn't room for both. ── -->
        <aside
            class="absolute inset-y-0 right-0 z-20 hidden w-[26rem] flex-col overflow-hidden border-l border-surface-200/80 bg-gradient-to-b from-surface-100 to-surface-50 p-12 xl:flex dark:border-white/[0.06] dark:from-[#0b0b0f] dark:to-[#09090b]"
        >
            <!-- Soft glow anchored to the panel's lower corner -->
            <div
                aria-hidden="true"
                class="pointer-events-none absolute -bottom-40 -right-40 size-[26rem] rounded-full bg-brand-300/25 blur-3xl dark:bg-brand-500/10"
            />

            <!-- Logo mark -->
            <div class="relative flex items-center gap-3">
                <img
                    src="/eagle-mascot-logo.png"
                    alt=""
                    class="size-9 object-contain"
                />
                <span
                    class="text-lg font-semibold tracking-tight text-surface-900 dark:text-white"
                    >Reqcore</span
                >
            </div>

            <!-- Free plan note (sign-up only). Paid plans are set up on a call. -->
            <div v-if="isSignUp" class="relative mt-12">
                <p
                    class="text-[12px] uppercase tracking-wide text-surface-400 dark:text-white/35"
                >
                    Your plan
                </p>
                <div
                    class="mt-2 rounded-xl border border-surface-200 bg-white px-3.5 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]"
                >
                    <div class="flex items-center justify-between gap-3">
                        <span
                            class="text-[14px] font-semibold text-surface-900 dark:text-white"
                            >Free</span
                        >
                        <span
                            class="text-[13px] font-semibold text-surface-700 dark:text-white/80"
                            >$0</span
                        >
                    </div>
                    <ul class="mt-2.5 space-y-1.5">
                        <li
                            v-for="line in [
                                'One real role, unlimited applicants',
                                'AI shortlist on your whole pile',
                                'Whole team included, no card',
                            ]"
                            :key="line"
                            class="flex items-start gap-2 text-[12px] text-surface-500 dark:text-white/50"
                        >
                            <Check
                                class="mt-0.5 size-3.5 shrink-0 text-brand-500"
                                :stroke-width="2.5"
                            />
                            <span>{{ line }}</span>
                        </li>
                    </ul>
                </div>
                <p
                    class="mt-2.5 text-[12px] text-surface-400 dark:text-white/35"
                >
                    Hiring for more than one role?
                    <a
                        :href="bookDemoUrl('sign-up')"
                        target="_blank"
                        rel="noopener"
                        class="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                        @click="trackBookDemo('sign-up')"
                        ><CalendarCheck class="size-3.5" />Book a demo</a
                    >.
                </p>
            </div>

            <p
                v-if="isSignIn || isSignUp"
                class="relative mt-auto text-sm text-surface-500 dark:text-white/40"
            >
                {{
                    isSignIn
                        ? "Need help signing in?"
                        : "Need help getting started?"
                }}
                <a
                    href="mailto:support@reqcore.com?subject=Reqcore%20account%20help"
                    class="font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                    >Contact support</a
                >.
            </p>
        </aside>

        <!-- ── Form — centered on the full viewport, independent of the panel ── -->
        <div
            class="relative z-10 flex min-h-screen items-center justify-center overflow-y-auto px-4 py-12 sm:px-8"
        >
            <div class="w-full max-w-[420px]">
                <!-- Compact brand mark — shown when the side panel is hidden -->
                <div
                    class="mb-8 flex flex-col items-center gap-3 text-center xl:hidden"
                >
                    <img
                        src="/eagle-mascot-logo.png"
                        alt="Reqcore mascot"
                        class="size-12 object-contain"
                    />
                    <span
                        class="text-lg font-semibold tracking-tight text-surface-900 dark:text-surface-100"
                        >Reqcore</span
                    >
                </div>

                <slot />
            </div>
        </div>
    </div>
</template>
