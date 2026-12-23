<script setup lang="ts">
// A comment box with a small Word-style toolbar. The model is the editor's document (worker/meetings.ts), not HTML.
import { nextTick, onBeforeUnmount, ref } from 'vue';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Heading, Italic, Link, List, ListOrdered, Redo2, Underline, Undo2 } from 'lucide-vue-next';
import { safeLink, type Note } from '../../../worker/meetings';

const props = defineProps<{ label: string }>();
const model = defineModel<Note>({ required: true });

const editor = useEditor({
  content: model.value,
  extensions: [
    StarterKit.configure({
      heading: { levels: [3] },
      blockquote: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      strike: false,
      link: { openOnClick: false, isAllowedUri: (url) => safeLink(url), HTMLAttributes: { class: null } },
    }),
  ],
  editorProps: { attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': props.label, class: 'notes min-h-40 px-3 py-2.5 outline-none' } },
  onUpdate: ({ editor }) => (model.value = editor.getJSON() as Note),
});
onBeforeUnmount(() => editor.value?.destroy());

const chain = () => editor.value!.chain().focus();
const tools = [
  { name: 'Bold', icon: Bold, run: () => chain().toggleBold().run(), on: () => editor.value!.isActive('bold') },
  { name: 'Italic', icon: Italic, run: () => chain().toggleItalic().run(), on: () => editor.value!.isActive('italic') },
  { name: 'Underline', icon: Underline, run: () => chain().toggleUnderline().run(), on: () => editor.value!.isActive('underline') },
  { name: 'Heading', icon: Heading, run: () => chain().toggleHeading({ level: 3 }).run(), on: () => editor.value!.isActive('heading') },
  { name: 'Bullet list', icon: List, run: () => chain().toggleBulletList().run(), on: () => editor.value!.isActive('bulletList') },
  { name: 'Numbered list', icon: ListOrdered, run: () => chain().toggleOrderedList().run(), on: () => editor.value!.isActive('orderedList') },
  { name: 'Link', icon: Link, run: openLink, on: () => editor.value!.isActive('link') },
];

// ---------- link ----------
const link = ref<string | null>(null);
const linkBad = ref(false);
const linkBox = ref<HTMLInputElement | null>(null);
function openLink() {
  link.value = link.value == null ? String(editor.value!.getAttributes('link').href ?? '') : null;
  linkBad.value = false;
  nextTick(() => linkBox.value?.focus());
}
function setLink() {
  const text = link.value!.trim();
  if (!text) chain().extendMarkRange('link').unsetLink().run();
  else {
    const href = /^(https?:|mailto:)/i.test(text) ? text : /^[^\s@/]+@[^\s@/]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
    if (!safeLink(href)) return (linkBad.value = true);
    // With no words selected, the address itself becomes the linked text
    if (editor.value!.state.selection.empty && !editor.value!.isActive('link')) chain().insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run();
    else chain().extendMarkRange('link').setLink({ href }).run();
  }
  link.value = null;
}
</script>

<template>
  <div class="overflow-hidden rounded-lg border border-line-strong bg-white transition-colors duration-150 ease-hm focus-within:border-teal">
    <div v-if="editor" class="flex flex-wrap items-center border-b border-line bg-page/60 p-1 sm:gap-0.5" role="toolbar" :aria-label="`Formatting for ${label}`">
      <button v-for="t in tools" :key="t.name" type="button" class="tool" :class="{ on: t.on() }" :aria-pressed="t.on()" :aria-label="t.name" :title="t.name" @mousedown.prevent @click="t.run">
        <component :is="t.icon" :size="16" :stroke-width="1.5" />
      </button>
      <span class="mx-0.5 h-5 w-px bg-line-strong" aria-hidden="true" />
      <button type="button" class="tool" aria-label="Undo" title="Undo" :disabled="!editor.can().undo()" @mousedown.prevent @click="chain().undo().run()"><Undo2 :size="16" :stroke-width="1.5" /></button>
      <button type="button" class="tool" aria-label="Redo" title="Redo" :disabled="!editor.can().redo()" @mousedown.prevent @click="chain().redo().run()"><Redo2 :size="16" :stroke-width="1.5" /></button>
    </div>
    <div v-if="link != null" class="flex flex-wrap items-center gap-2 border-b border-line p-2">
      <input ref="linkBox" v-model="link" class="input h-8 min-w-0 flex-1" placeholder="Web or email address" aria-label="Web or email address" @keydown.enter.prevent="setLink" @keydown.esc.stop="link = null" />
      <button type="button" class="btn btn-sm" @click="setLink">{{ link.trim() ? 'Add link' : 'Remove link' }}</button>
      <p v-if="linkBad" class="w-full text-[13px] text-bad" role="alert">This is not a web or email address</p>
    </div>
    <EditorContent :editor="editor" class="max-h-96 overflow-y-auto" />
  </div>
</template>

<style scoped>
@reference "../../styles/main.css";
.tool {
  @apply grid h-8 w-8 place-items-center rounded-md text-ink-2 transition-colors duration-150 ease-hm hover:bg-raised hover:text-ink
    focus-visible:outline-2 focus-visible:outline-good disabled:pointer-events-none disabled:opacity-40;
}
.tool.on { @apply bg-ink text-card; }
</style>
