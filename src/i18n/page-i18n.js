/* Translate a page's presentation: its text is English, and every phrase of the
 * dictionaries is looked for in it, also in what scripts add later (a MutationObserver).
 * Map data and editable input values stay untouched. Used by the editor and the dev pages. */
import { i18n as JellyI18n, createTextTranslator, phrasesOf, initI18n } from './i18n.js';
import { messages } from './locales/index.js';

// place(switcher): puts the EN / RU switcher on the page.
export function createPageTranslator({ dictionaries, place }) {
  const translate = createTextTranslator((key) => JellyI18n.t(key), {
    ...phrasesOf(messages.ru, messages.en),
    ...phrasesOf(dictionaries.ru, dictionaries.en),
  });
  const textRecords = new WeakMap(),
    attributeRecords = new WeakMap();
  function localizeValue(node, attribute) {
    const value = attribute ? node.getAttribute(attribute) : node.textContent;
    if (value === null) return;
    let records = attribute ? attributeRecords.get(node) : textRecords.get(node);
    if (!records) {
      records = {};
      (attribute ? attributeRecords : textRecords).set(node, records);
    }
    const key = attribute || 'text',
      previous = records[key];
    const source = previous && value === previous.result ? previous.source : value,
      result = translate(source);
    records[key] = { source, result };
    if (value !== result) {
      if (attribute) node.setAttribute(attribute, result);
      else node.textContent = result;
    }
  }
  function apply(root = document.documentElement) {
    if (!JellyI18n) return;
    if (root.nodeType === Node.TEXT_NODE) {
      if (!root.parentElement?.closest('script,style,textarea,[data-level-name]'))
        localizeValue(root);
      return;
    }
    if (
      root.nodeType !== Node.ELEMENT_NODE ||
      root.closest('script,style,textarea,[data-level-name]')
    )
      return;
    for (const attr of ['title', 'aria-label', 'placeholder', 'label']) localizeValue(root, attr);
    for (const child of root.childNodes) apply(child);
  }
  const switcher = document.createElement('div');
  switcher.className = 'page-languages';
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', 'Language');
  for (const [code, name] of [
    ['en', 'English'],
    ['ru', 'Русский'],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.language = code;
    button.textContent = code.toUpperCase();
    button.setAttribute('aria-label', name);
    switcher.append(button);
  }
  place(switcher);
  addEventListener('languagechange', () => apply());
  const observer = new MutationObserver((changes) => {
    observer.disconnect();
    for (const change of changes) {
      if (change.type === 'childList') change.addedNodes.forEach((node) => apply(node));
      else apply(change.target);
    }
    observe();
  });
  function observe() {
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title', 'aria-label', 'placeholder', 'label'],
    });
  }
  observe();
  document.addEventListener('DOMContentLoaded', () => apply(), { once: true });
  return {
    apply,
    translate,
    source: (node, attribute) =>
      attributeRecords.get(node)?.[attribute]?.source ?? node.getAttribute(attribute),
  };
}

// A page of its own (the dev pages): its translator, then the dictionaries.
export function initPageI18n({ dictionaries, place }) {
  const page = createPageTranslator({ dictionaries, place });
  initI18n({ additionalMessages: dictionaries });
  page.apply();
  return page;
}
