<script setup lang="ts">
/**
 * Rich-text field for job descriptions.
 *
 * Recruiters write the way they do in Word or Google Docs, so the field looks
 * and behaves like a document: a small toolbar, real headings and bullets on
 * screen, and paste that keeps the structure of whatever it came from. What it
 * stores is still markdown — the same string `MarkdownDescription.vue`, the
 * board feed, the meta tags and the AI prompts already read — so nothing
 * downstream changes and existing jobs open here as they are.
 *
 * The toolbar is deliberately tiny. Anything beyond headings, emphasis, lists
 * and links turns a job ad into a layout exercise, and none of it survives the
 * markdown round trip anyway.
 */
import { EditorContent, useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { Placeholder } from '@tiptap/extensions'
import { Bold, Heading2, Italic, Link2, Link2Off, List, ListOrdered } from 'lucide-vue-next'

const { t } = useI18n()

const props = withDefaults(defineProps<{
  id?: string
  /**
   * Id of the visible `<label>`. A `<label for>` cannot name a contenteditable
   * — only form controls are labelable — so the field's accessible name has to
   * be wired up explicitly or screen readers announce a nameless text box.
   */
  labelledby?: string
  placeholder?: string
  /** Error or warning border treatment, matching the inputs around it. */
  status?: 'invalid' | 'warning' | null
  /** Rough equivalent of a textarea's `rows`. */
  minRows?: number
  disabled?: boolean
}>(), {
  id: 'description',
  labelledby: undefined,
  placeholder: '',
  status: null,
  minRows: 8,
  disabled: false,
})

const emit = defineEmits<{ blur: [] }>()

const model = defineModel<string>({ default: '' })

const root = ref<HTMLElement | null>(null)

/**
 * Set while we push our own serialisation back into the model, so the watcher
 * below does not turn around and re-parse it — the round trip is lossy for
 * cursor position, and needless for content.
 */
let syncing = false

const editor = useEditor({
  content: model.value,
  contentType: 'markdown',
  editable: !props.disabled,
  extensions: [
    StarterKit.configure({
      // Pasted documents carry every level; the toolbar only ever makes an H2
      // so a typed heading sits under the page's own H1 on the public page.
      heading: { levels: [1, 2, 3] },
      // Neither belongs in a job ad, and a stray backtick turning into a code
      // span is a confusing surprise for a recruiter.
      code: false,
      codeBlock: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' },
      },
    }),
    Markdown,
    Placeholder.configure({ placeholder: () => props.placeholder }),
  ],
  editorProps: {
    attributes: {
      id: props.id,
      class: 'job-prose markdown-editor-content',
      role: 'textbox',
      'aria-multiline': 'true',
      ...(props.labelledby ? { 'aria-labelledby': props.labelledby } : {}),
    },
  },
  onUpdate: ({ editor }) => {
    syncing = true
    model.value = editor.isEmpty ? '' : editor.getMarkdown()
    // Released after the watcher has had its turn with this change.
    queueMicrotask(() => { syncing = false })
  },
  onBlur: () => {
    // A blur into the toolbar is not leaving the field.
    requestAnimationFrame(() => {
      if (!root.value?.contains(document.activeElement)) emit('blur')
    })
  },
})

// Drafts restored from localStorage, the sample role and "reset" all replace
// the model from outside; the editor has to follow.
watch(model, (value) => {
  if (syncing || !editor.value) return
  if ((value ?? '') === editor.value.getMarkdown()) return
  editor.value.commands.setContent(value ?? '', { contentType: 'markdown', emitUpdate: false })
})

watch(() => props.disabled, (disabled) => editor.value?.setEditable(!disabled))

// ---------------------------------------------------------------------------
// Toolbar
// ---------------------------------------------------------------------------

type Tool = {
  key: string
  label: string
  icon: typeof Bold
  shortcut?: string
  isActive: () => boolean
  run: () => void
}

const tools = computed<Tool[]>(() => {
  const e = editor.value
  if (!e) return []
  return [
    {
      key: 'heading',
      label: 'Heading',
      icon: Heading2,
      isActive: () => e.isActive('heading'),
      run: () => e.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      key: 'bold',
      label: 'Bold',
      icon: Bold,
      shortcut: 'Ctrl+B',
      isActive: () => e.isActive('bold'),
      run: () => e.chain().focus().toggleBold().run(),
    },
    {
      key: 'italic',
      label: 'Italic',
      icon: Italic,
      shortcut: 'Ctrl+I',
      isActive: () => e.isActive('italic'),
      run: () => e.chain().focus().toggleItalic().run(),
    },
    {
      key: 'bulletList',
      label: t('dashboard.markdownEditor.bulletList'),
      icon: List,
      isActive: () => e.isActive('bulletList'),
      run: () => e.chain().focus().toggleBulletList().run(),
    },
    {
      key: 'orderedList',
      label: t('dashboard.markdownEditor.numberedList'),
      icon: ListOrdered,
      isActive: () => e.isActive('orderedList'),
      run: () => e.chain().focus().toggleOrderedList().run(),
    },
  ]
})

// Tiptap's `isActive` is not reactive on its own; re-read it on every
// transaction so the toolbar highlights follow the cursor.
const activeKeys = ref<Set<string>>(new Set())
const linkActive = ref(false)
watch(editor, (e) => {
  if (!e) return
  const refresh = () => {
    activeKeys.value = new Set(tools.value.filter(t => t.isActive()).map(t => t.key))
    linkActive.value = e.isActive('link')
  }
  e.on('transaction', refresh)
  e.on('selectionUpdate', refresh)
  refresh()
}, { immediate: true })

// ---------------------------------------------------------------------------
// Links: a small inline form instead of a browser prompt, so the URL can be
// edited and removed in place.
// ---------------------------------------------------------------------------

const linkOpen = ref(false)
const linkUrl = ref('')
const linkInput = ref<HTMLInputElement | null>(null)

function openLink() {
  const e = editor.value
  if (!e) return
  linkUrl.value = (e.getAttributes('link').href as string | undefined) ?? ''
  linkOpen.value = true
  nextTick(() => linkInput.value?.focus())
}

function applyLink() {
  const e = editor.value
  if (!e) return
  const href = linkUrl.value.trim()
  if (!href) {
    removeLink()
    return
  }
  const url = /^[a-z][a-z0-9+.-]*:/i.test(href) ? href : `https://${href}`
  // With nothing selected there is nothing to link, so the URL itself becomes
  // the text — that is what a recruiter pasting a link expects to see.
  if (e.state.selection.empty && !e.isActive('link')) {
    e.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run()
  } else {
    e.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  }
  linkOpen.value = false
}

function removeLink() {
  editor.value?.chain().focus().extendMarkRange('link').unsetLink().run()
  linkOpen.value = false
}

function closeLink() {
  linkOpen.value = false
  editor.value?.commands.focus()
}

onBeforeUnmount(() => editor.value?.destroy())
</script>

<template>
  <div
    ref="root"
    class="markdown-editor w-full rounded-lg border bg-white dark:bg-surface-900 text-sm text-surface-900 dark:text-surface-100 transition-colors focus-within:ring-2 focus-within:ring-brand-500 focus-within:border-brand-500"
    :class="[
      status === 'invalid'
        ? 'border-danger-300 ring-1 ring-danger-100'
        : status === 'warning'
          ? 'border-warning-300 dark:border-warning-800'
          : 'border-surface-300 dark:border-surface-700',
      disabled && 'opacity-60 pointer-events-none',
    ]"
  >
    <!-- Toolbar -->
    <div
      class="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b border-surface-200 dark:border-surface-800"
      role="toolbar"
      :aria-label="$t('dashboard.markdownEditor.ariaFormatting')"
    >
      <button
        v-for="tool in tools"
        :key="tool.key"
        type="button"
        class="markdown-editor-tool"
        :class="activeKeys.has(tool.key) && 'is-active'"
        :aria-pressed="activeKeys.has(tool.key)"
        :aria-label="tool.label"
        :title="tool.shortcut ? `${tool.label} (${tool.shortcut})` : tool.label"
        tabindex="-1"
        @mousedown.prevent
        @click="tool.run()"
      >
        <component :is="tool.icon" class="size-4" aria-hidden="true" />
      </button>

      <span class="mx-1 h-4 w-px bg-surface-200 dark:bg-surface-700" aria-hidden="true" />

      <button
        type="button"
        class="markdown-editor-tool"
        :class="(linkActive || linkOpen) && 'is-active'"
        :aria-pressed="linkActive"
        :aria-label="$t('dashboard.markdownEditor.link')"
        :title="$t('dashboard.markdownEditor.link')"
        tabindex="-1"
        @mousedown.prevent
        @click="linkOpen ? closeLink() : openLink()"
      >
        <Link2 class="size-4" aria-hidden="true" />
      </button>
    </div>

    <!-- Link form -->
    <form
      v-if="linkOpen"
      class="flex items-center gap-2 px-2 py-1.5 border-b border-surface-200 dark:border-surface-800 bg-surface-50 dark:bg-surface-950/40"
      @submit.prevent="applyLink"
    >
      <input
        ref="linkInput"
        v-model="linkUrl"
        type="text"
        inputmode="url"
        :placeholder="$t('dashboard.markdownEditor.phLink')"
        :aria-label="$t('dashboard.markdownEditor.ariaLinkUrl')"
        class="min-w-0 flex-1 rounded-md border border-surface-300 dark:border-surface-700 bg-white dark:bg-surface-900 px-2.5 py-1.5 text-sm placeholder:text-surface-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
        @keydown.esc.prevent="closeLink"
      >
      <button
        type="submit"
        class="shrink-0 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 transition-colors"
      >
        {{ $t('dashboard.markdownEditor.apply') }}
      </button>
      <button
        v-if="linkActive"
        type="button"
        class="markdown-editor-tool shrink-0"
        :aria-label="$t('dashboard.markdownEditor.removeLink')"
        :title="$t('dashboard.markdownEditor.removeLink')"
        @click="removeLink"
      >
        <Link2Off class="size-4" aria-hidden="true" />
      </button>
    </form>

    <!-- Content. The editor only exists in the browser; the fallback keeps the
         field's height stable until then so the form does not jump. -->
    <ClientOnly>
      <EditorContent :editor="editor" :style="{ '--markdown-editor-min-rows': minRows }" />
      <template #fallback>
        <div class="markdown-editor-content" :style="{ '--markdown-editor-min-rows': minRows }" />
      </template>
    </ClientOnly>
  </div>
</template>
