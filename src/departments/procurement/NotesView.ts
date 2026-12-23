import { h, type FunctionalComponent, type VNodeChild } from 'vue';
import { safeLink, type Note } from '../../../worker/meetings';

// Shows saved meeting notes. It builds elements from the document, so no HTML from the notes ever reaches the page.
const TAG: Record<string, string> = { paragraph: 'p', heading: 'h3', bulletList: 'ul', orderedList: 'ol', listItem: 'li' };
const MARK: Record<string, string> = { bold: 'strong', italic: 'em', underline: 'u' };

function render(n: Note): VNodeChild {
  if (n.type === 'hardBreak') return h('br');
  if (n.type === 'text')
    return (n.marks ?? []).reduce<VNodeChild>((inner, m) => {
      if (m.type === 'link' && safeLink(m.attrs?.href)) return h('a', { href: m.attrs!.href, target: '_blank', rel: 'noopener noreferrer' }, [inner]);
      return MARK[m.type] ? h(MARK[m.type], [inner]) : inner;
    }, n.text ?? '');
  const inside = (n.content ?? []).map(render);
  return TAG[n.type] ? h(TAG[n.type], inside) : inside;
}

const NotesView: FunctionalComponent<{ notes: Note }> = (p) => h('div', { class: 'notes' }, [render(p.notes)]);
NotesView.props = ['notes'];
export default NotesView;
