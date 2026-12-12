<script setup lang="ts">
const { data: session } = await authClient.useSession(useFetch)

useSeoMeta({
  title: 'Pricing',
  description: 'Free on one open role with unlimited applicants, no card. Hiring for more? Book a demo and we set up a plan priced by the roles you keep open.',
  ogTitle: 'Reqcore Pricing',
  ogDescription: 'Free on one role, unlimited applicants. Plans for teams are set up on a short demo, priced by active roles.',
})

definePageMeta({ layout: false })
</script>

<template>
  <div class="min-h-screen bg-white text-surface-900 dark:bg-[#09090b] dark:text-white">
    <PublicNavBar active-page="pricing" compact />

    <main>
      <PublicPricingSection :signed-in="Boolean(session?.user)" />
    </main>
  </div>
</template>
