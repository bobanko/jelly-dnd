/* The editor's translation: a page translator with the editor's dictionary (see
 * src/i18n/page-i18n.js); its language switcher goes first among the header's actions. */
import { createPageTranslator } from '../i18n/page-i18n.js';
import { editorMessages } from '../i18n/locales/editor/index.js';

export let editorI18n = null;

export function initEditorI18n() {
  return (editorI18n = createPageTranslator({
    dictionaries: editorMessages,
    place: (switcher) => {
      switcher.classList.add('editor-languages');
      document.querySelector('.actions').prepend(switcher);
    },
  }));
}
