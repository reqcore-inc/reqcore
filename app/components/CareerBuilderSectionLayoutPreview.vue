<script setup lang="ts">
import type { CareerSectionType } from '~~/shared/career-site'

defineProps<{
  type: CareerSectionType
}>()
</script>

<template>
  <svg
    viewBox="0 0 200 120"
    class="block w-full overflow-hidden rounded-lg border border-surface-200 bg-white shadow-inner dark:border-surface-700"
    aria-hidden="true"
  >
    <!-- Explicit SVG dimensions and fills keep the preview visible in every layout. -->
    <rect width="200" height="120" fill="#f8fafc" />
    <rect width="200" height="16" fill="#ffffff" />
    <path d="M0 16H200" stroke="#e2e8f0" />
    <rect x="9" y="7" width="28" height="3" rx="1.5" fill="#94a3b8" />
    <rect x="158" y="7" width="32" height="3" rx="1.5" fill="#cbd5e1" />

    <!-- Hero -->
    <g v-if="type === 'hero'">
      <rect y="17" width="200" height="103" fill="#4f46e5" />
      <circle cx="187" cy="29" r="35" fill="#ffffff" opacity=".08" />
      <rect x="40" y="49" width="120" height="10" rx="3" fill="#ffffff" opacity=".95" />
      <rect x="62" y="66" width="76" height="5" rx="2.5" fill="#ffffff" opacity=".55" />
      <rect x="79" y="82" width="42" height="16" rx="4" fill="#ffffff" />
    </g>

    <!-- About -->
    <g v-else-if="type === 'about'">
      <rect x="14" y="30" width="66" height="76" rx="6" fill="#a5b4fc" />
      <circle cx="57" cy="52" r="24" fill="#818cf8" opacity=".55" />
      <rect x="94" y="40" width="66" height="8" rx="3" fill="#334155" />
      <rect x="94" y="59" width="91" height="4" rx="2" fill="#94a3b8" />
      <rect x="94" y="69" width="82" height="4" rx="2" fill="#cbd5e1" />
      <rect x="94" y="79" width="88" height="4" rx="2" fill="#cbd5e1" />
      <rect x="94" y="89" width="58" height="4" rx="2" fill="#e2e8f0" />
    </g>

    <!-- Perks: hairline-ruled entries, no icons -->
    <g v-else-if="type === 'perks'">
      <rect x="68" y="28" width="64" height="7" rx="3" fill="#334155" />
      <g v-for="x in [12, 74, 136]" :key="x">
        <rect :x="x" y="50" width="52" height="1" fill="#cbd5e1" />
        <rect :x="x" y="60" width="33" height="5" rx="2" fill="#64748b" />
        <rect :x="x" y="72" width="44" height="3" rx="1.5" fill="#cbd5e1" />
        <rect :x="x" y="80" width="36" height="3" rx="1.5" fill="#e2e8f0" />
        <rect :x="x" y="97" width="52" height="1" fill="#cbd5e1" />
        <rect :x="x" y="106" width="30" height="5" rx="2" fill="#64748b" />
      </g>
    </g>

    <!-- Values -->
    <g v-else-if="type === 'values'">
      <rect x="68" y="28" width="64" height="7" rx="3" fill="#334155" />
      <g v-for="x in [12, 74, 136]" :key="x">
        <rect :x="x" y="47" width="52" height="58" rx="6" fill="#ffffff" stroke="#cbd5e1" />
        <circle :cx="x + 12" cy="60" r="6" fill="#c7d2fe" />
        <rect :x="x + 8" y="73" width="33" height="5" rx="2" fill="#64748b" />
        <rect :x="x + 8" y="85" width="36" height="3" rx="1.5" fill="#cbd5e1" />
        <rect :x="x + 8" y="93" width="27" height="3" rx="1.5" fill="#e2e8f0" />
      </g>
    </g>

    <!-- Stats -->
    <g v-else-if="type === 'stats'">
      <rect y="17" width="200" height="103" fill="#eef2ff" />
      <rect x="72" y="31" width="56" height="7" rx="3" fill="#334155" />
      <path d="M67 56V102M133 56V102" stroke="#c7d2fe" />
      <g v-for="x in [18, 84, 150]" :key="x">
        <rect :x="x" y="61" width="32" height="14" rx="3" fill="#4f46e5" />
        <rect :x="x + 2" y="84" width="28" height="4" rx="2" fill="#94a3b8" />
      </g>
    </g>

    <!-- Gallery -->
    <g v-else-if="type === 'gallery'">
      <rect x="10" y="26" width="108" height="84" rx="5" fill="#818cf8" />
      <circle cx="87" cy="53" r="31" fill="#a5b4fc" opacity=".7" />
      <rect x="124" y="26" width="66" height="39" rx="5" fill="#cbd5e1" />
      <rect x="124" y="71" width="66" height="39" rx="5" fill="#c7d2fe" />
    </g>

    <!-- Video -->
    <g v-else-if="type === 'video'">
      <rect x="66" y="26" width="68" height="7" rx="3" fill="#334155" />
      <rect x="22" y="42" width="156" height="68" rx="6" fill="#1e1b4b" />
      <circle cx="100" cy="76" r="13" fill="#ffffff" opacity=".92" />
      <path d="M96 69.5L107 76L96 82.5Z" fill="#4f46e5" />
      <rect x="30" y="100" width="70" height="3" rx="1.5" fill="#ffffff" opacity=".45" />
      <rect x="30" y="100" width="28" height="3" rx="1.5" fill="#a5b4fc" />
    </g>

    <!-- Testimonials -->
    <g v-else-if="type === 'testimonials'">
      <rect x="29" y="30" width="142" height="76" rx="7" fill="#ffffff" stroke="#cbd5e1" />
      <text x="43" y="55" fill="#6366f1" font-size="26" font-family="serif">“</text>
      <rect x="58" y="49" width="91" height="4" rx="2" fill="#94a3b8" />
      <rect x="43" y="62" width="106" height="4" rx="2" fill="#cbd5e1" />
      <rect x="43" y="72" width="82" height="4" rx="2" fill="#e2e8f0" />
      <circle cx="49" cy="91" r="7" fill="#c7d2fe" />
      <rect x="61" y="89" width="39" height="4" rx="2" fill="#64748b" />
    </g>

    <!-- Roles -->
    <g v-else-if="type === 'jobs'">
      <rect x="14" y="27" width="58" height="7" rx="3" fill="#334155" />
      <rect x="153" y="25" width="33" height="11" rx="3" fill="#ffffff" stroke="#cbd5e1" />
      <g v-for="y in [45, 78]" :key="y">
        <rect x="14" :y="y" width="172" height="27" rx="5" fill="#ffffff" stroke="#cbd5e1" />
        <rect x="24" :y="y + 7" width="64" height="5" rx="2" fill="#64748b" />
        <rect x="24" :y="y + 17" width="39" height="3" rx="1.5" fill="#cbd5e1" />
        <rect x="156" :y="y + 8" width="20" height="11" rx="3" fill="#e0e7ff" />
      </g>
    </g>

    <!-- Company story: pulled from the career page, so it mirrors "About us". -->
    <g v-else-if="type === 'company'">
      <rect x="14" y="30" width="96" height="8" rx="3" fill="#334155" />
      <rect x="14" y="48" width="88" height="4" rx="2" fill="#cbd5e1" />
      <rect x="14" y="58" width="92" height="4" rx="2" fill="#cbd5e1" />
      <rect x="14" y="68" width="64" height="4" rx="2" fill="#e2e8f0" />
      <rect x="122" y="30" width="64" height="60" rx="5" fill="#e0e7ff" stroke="#c7d2fe" />
      <circle cx="140" cy="50" r="6" fill="#a5b4fc" />
      <path d="M126 84l16-18 12 13 9-8 21 13z" fill="#a5b4fc" />
    </g>

    <!-- Departments: a grid of team cards, each with its role count. -->
    <g v-else-if="type === 'departments'">
      <rect x="60" y="26" width="80" height="7" rx="3" fill="#334155" />
      <g v-for="p in [[14, 42], [107, 42], [14, 78], [107, 78]]" :key="`${p[0]}-${p[1]}`">
        <rect :x="p[0]" :y="p[1]" width="79" height="26" rx="5" fill="#ffffff" stroke="#cbd5e1" />
        <rect :x="p[0] + 9" :y="p[1] + 7" width="38" height="5" rx="2" fill="#64748b" />
        <rect :x="p[0] + 9" :y="p[1] + 16" width="22" height="3" rx="1.5" fill="#cbd5e1" />
        <path :d="`M${p[0] + 60} ${p[1] + 10}l5 3-5 3`" stroke="#818cf8" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" />
      </g>
    </g>

    <!-- Open application: an outlined card, quieter than the CTA it sits near. -->
    <g v-else-if="type === 'open_application'">
      <rect x="22" y="26" width="156" height="76" rx="6" fill="#ffffff" stroke="#cbd5e1" />
      <circle cx="100" cy="44" r="8" fill="#e0e7ff" />
      <rect x="96" y="41" width="8" height="6" rx="1.5" fill="#818cf8" />
      <rect x="60" y="60" width="80" height="7" rx="3" fill="#334155" />
      <rect x="72" y="73" width="56" height="4" rx="2" fill="#cbd5e1" />
      <rect x="76" y="84" width="48" height="12" rx="4" fill="#4f46e5" />
    </g>

    <!-- Team: a row of portrait cards, each with a name line beneath. -->
    <g v-else-if="type === 'team'">
      <rect x="68" y="26" width="64" height="7" rx="3" fill="#334155" />
      <g v-for="x in [14, 60, 106, 152]" :key="x">
        <rect :x="x" y="42" width="34" height="62" rx="5" fill="#ffffff" stroke="#cbd5e1" />
        <rect :x="x + 1" y="43" width="32" height="32" rx="4" fill="#c7d2fe" />
        <circle :cx="x + 17" cy="55" r="6" fill="#818cf8" />
        <path :d="`M${x + 6} 75c2-7 20-7 22 0`" fill="#818cf8" />
        <rect :x="x + 5" y="81" width="24" height="4" rx="2" fill="#64748b" />
        <rect :x="x + 5" y="89" width="17" height="3" rx="1.5" fill="#cbd5e1" />
        <circle :cx="x + 8" cy="99" r="2" fill="#a5b4fc" />
        <circle :cx="x + 14" cy="99" r="2" fill="#a5b4fc" />
      </g>
    </g>

    <!-- CTA -->
    <g v-else>
      <rect y="17" width="200" height="103" fill="#4f46e5" />
      <rect x="46" y="48" width="108" height="9" rx="3" fill="#ffffff" opacity=".95" />
      <rect x="67" y="66" width="66" height="4" rx="2" fill="#ffffff" opacity=".5" />
      <rect x="76" y="82" width="48" height="16" rx="4" fill="#ffffff" />
    </g>
  </svg>
</template>
