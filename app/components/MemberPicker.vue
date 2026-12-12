<script setup lang="ts">
/**
 * MemberPicker — pick an organisation member by name or email, or type an
 * email that is not a member yet. Emits `select` for a member and `invite`
 * for an unknown email, so the parent can decide whether inviting is allowed.
 */
interface MemberOption {
  userId: string
  name: string | null
  email: string
  image: string | null
  role: string
}

const props = withDefaults(defineProps<{
  /** User ids already granted, hidden from the list. */
  excludeUserIds?: string[]
  /** Whether typing an unknown email offers to invite them. */
  allowInvite?: boolean
  placeholder?: string
  disabled?: boolean
}>(), {
  excludeUserIds: () => [],
  allowInvite: true,
  placeholder: '',
  disabled: false,
})

const emit = defineEmits<{
  select: [member: MemberOption]
  invite: [email: string]
}>()

const { data } = useFetch('/api/members', { key: 'org-members', default: () => ({ members: [] as MemberOption[] }) })

const query = ref('')
const open = ref(false)
const activeIndex = ref(0)

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const options = computed(() => {
  const q = query.value.trim().toLowerCase()
  const excluded = new Set(props.excludeUserIds)
  return (data.value?.members ?? [])
    .filter(m => !excluded.has(m.userId))
    .filter(m => !q || (m.name ?? '').toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
    .slice(0, 8)
})

const inviteEmail = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!props.allowInvite || !emailPattern.test(q)) return null
  const exact = (data.value?.members ?? []).some(m => m.email.toLowerCase() === q)
  return exact ? null : q
})

function choose(member: MemberOption) {
  emit('select', member)
  query.value = ''
  open.value = false
}

function invite() {
  if (!inviteEmail.value) return
  emit('invite', inviteEmail.value)
  query.value = ''
  open.value = false
}

/** Let a click on an option land before the list closes. */
function onBlur() {
  setTimeout(() => { open.value = false }, 120)
}

function onKeydown(e: KeyboardEvent) {
  const total = options.value.length + (inviteEmail.value ? 1 : 0)
  if (e.key === 'ArrowDown') { e.preventDefault(); activeIndex.value = Math.min(activeIndex.value + 1, total - 1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); activeIndex.value = Math.max(activeIndex.value - 1, 0) }
  else if (e.key === 'Enter') {
    e.preventDefault()
    if (activeIndex.value < options.value.length) choose(options.value[activeIndex.value]!)
    else invite()
  }
  else if (e.key === 'Escape') { open.value = false }
}

watch(query, () => { activeIndex.value = 0; open.value = true })

function initials(m: MemberOption) {
  const source = m.name?.trim() || m.email
  return source.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join('')
}
</script>

<template>
  <div class="relative">
    <input
      v-model="query"
      type="text"
      :placeholder="placeholder"
      :disabled="disabled"
      class="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:outline-none focus:ring-1 focus:ring-gray-900 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-100 dark:focus:ring-gray-100"
      autocomplete="off"
      @focus="open = true"
      @blur="onBlur"
      @keydown="onKeydown"
    >
    <ul
      v-if="open && (options.length || inviteEmail)"
      class="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-700 dark:bg-gray-900"
    >
      <li
        v-for="(m, i) in options"
        :key="m.userId"
        class="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm"
        :class="i === activeIndex ? 'bg-gray-100 dark:bg-gray-800' : ''"
        @mousedown.prevent="choose(m)"
        @mouseenter="activeIndex = i"
      >
        <img v-if="m.image" :src="m.image" alt="" class="size-7 rounded-full object-cover">
        <span v-else class="flex size-7 items-center justify-center rounded-full bg-gray-200 text-xs font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200">{{ initials(m) }}</span>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium text-gray-900 dark:text-gray-100">{{ m.name || m.email }}</span>
          <span v-if="m.name" class="block truncate text-xs text-gray-500">{{ m.email }}</span>
        </span>
      </li>
      <li
        v-if="inviteEmail"
        class="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm"
        :class="activeIndex === options.length ? 'bg-gray-100 dark:bg-gray-800' : ''"
        @mousedown.prevent="invite"
        @mouseenter="activeIndex = options.length"
      >
        <span class="flex size-7 items-center justify-center rounded-full bg-gray-900 text-xs font-medium text-white dark:bg-gray-100 dark:text-gray-900">+</span>
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium text-gray-900 dark:text-gray-100">{{ $t('dashboard.memberPicker.invite', { email: inviteEmail }) }}</span>
          <span class="block truncate text-xs text-gray-500">{{ $t('dashboard.memberPicker.inviteHint') }}</span>
        </span>
      </li>
    </ul>
  </div>
</template>
