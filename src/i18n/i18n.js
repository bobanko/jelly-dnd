import { messages } from './locales/index.js';

// Text in the code is English. A dictionary holds two kinds of key:
// - ids (camelCase, e.g. levelComplete): every language defines them, English included;
// - phrases: the English text itself (e.g. 'Atmosphere'). English needs no entry for them;
//   other languages map the English to theirs. Static page text and composed messages
//   (createTextTranslator) are translated through phrases.
// The phrases of a dictionary: its keys that English does not define.
export const phrasesOf = (dictionary, english) =>
  Object.fromEntries(Object.entries(dictionary).filter(([key]) => !Object.hasOwn(english, key)));

export let i18n = null;

export function initI18n({ additionalMessages = {} } = {}) {
  const dictionaries = Object.fromEntries(
    Object.entries(messages).map(([code, values]) => [
      code,
      { ...values, ...additionalMessages[code] },
    ]),
  );
  let language = 'en';
  try {
    const saved = localStorage.getItem('jelly-dnd.language');
    if (Object.hasOwn(messages, saved)) language = saved;
  } catch {}
  const t = (key) => dictionaries[language]?.[key] ?? dictionaries.en[key] ?? key;
  const known = (key) => Object.values(dictionaries).some((values) => Object.hasOwn(values, key));
  const records = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode,
      key = node.textContent.trim();
    if (known(key))
      records.push({
        node,
        key,
        prefix: node.textContent.match(/^\s*/)[0],
        suffix: node.textContent.match(/\s*$/)[0],
      });
  }
  document.querySelectorAll('[aria-label],[title]').forEach((node) => {
    for (const attr of ['aria-label', 'title']) {
      const key = node.getAttribute(attr);
      if (known(key)) records.push({ node, attr, key });
    }
  });
  function apply() {
    document.documentElement.lang = language;
    records.forEach((r) => {
      const value = t(r.key);
      if (r.attr) r.node.setAttribute(r.attr, value);
      else r.node.textContent = r.prefix + value + r.suffix;
    });
    document.querySelectorAll('[data-t]').forEach((n) => (n.textContent = t(n.dataset.t)));
    document
      .querySelectorAll('[data-language]')
      .forEach((n) => n.setAttribute('aria-pressed', String(n.dataset.language === language)));
    globalThis.dispatchEvent(new Event('languagechange'));
  }
  document.querySelectorAll('[data-language]').forEach((button) =>
    button.addEventListener('click', () => {
      if (!Object.hasOwn(messages, button.dataset.language)) return;
      language = button.dataset.language;
      try {
        localStorage.setItem('jelly-dnd.language', language);
      } catch {}
      apply();
    }),
  );
  apply();
  // Messages composed of several phrases (an error and its advice), translated piece by piece.
  const phrases = Object.assign(
    {},
    ...Object.entries(dictionaries)
      .filter(([code]) => code !== 'en')
      .map(([, values]) => phrasesOf(values, dictionaries.en)),
  );
  const translateText = createTextTranslator(t, phrases);
  return (i18n = {
    t,
    translateText,
    messages: dictionaries,
    get language() {
      return language;
    },
  });
}

// Longest phrases first; retain numbers and other dynamic values in UI text. A phrase is
// only found as whole words ("Stone" is not looked for inside "Stones" or "Milestone").
export function createTextTranslator(t, sources) {
  const dictionary = new Map(Object.keys(sources).map((key) => [key, key]));
  for (const key of Object.keys(sources)) dictionary.set(key.toUpperCase(), key);
  const keys = [...dictionary.keys()].sort((a, b) => b.length - a.length);
  const word = (char) => /[\p{L}\p{N}_]/u.test(char);
  const pattern = new RegExp(
    keys
      .map(
        (key) =>
          (word(key[0]) ? '(?<![\\p{L}\\p{N}_])' : '') +
          // A space also matches a line break and indent: page text wraps in the HTML.
          key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ +/g, '\\s+') +
          (word(key.at(-1)) ? '(?![\\p{L}\\p{N}_])' : ''),
      )
      .join('|'),
    'gu',
  );
  return (text) =>
    text.replace(pattern, (match) => {
      // Found in upper case (a heading set in capitals in the source), it stays upper case.
      const plain = match.replace(/\s+/g, ' '),
        key = dictionary.get(plain),
        value = t(key);
      return plain !== key ? value.toUpperCase() : value;
    });
}
