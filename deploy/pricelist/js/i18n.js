// Picks the page language, looks up sentences and fills in {names}. English is the fallback
// for any missing sentence.
import { LANGUAGES, STRINGS } from "./strings.js";

/**
 * The page's language and its sentences.
 */
export class I18n {
  static STORAGE_KEY = "janaushadhi.lang";

  static NAMES = { en: "English", hi: "हिन्दी", mr: "मराठी" };

  /**
   * Create the translator.
   *
   * :param storage: An object with getItem and setItem, or null.
   * :param preferred: The browser's language list, such as navigator.languages.
   */
  constructor(storage = null, preferred = []) {
    this.storage = storage;
    this.language = I18n.choose(I18n.read(storage), preferred);
    this.listeners = new Set();
  }

  static read(storage) {
    try {
      return storage?.getItem(I18n.STORAGE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Choose a language: the saved one, else the first supported one the browser prefers.
   *
   * :param saved: The saved language code or null.
   * :param preferred: The browser's language list.
   * :return: "en", "hi" or "mr".
   */
  static choose(saved, preferred) {
    if (LANGUAGES.includes(saved)) {
      return saved;
    }
    for (const tag of preferred ?? []) {
      const base = String(tag).toLowerCase().split("-")[0];
      if (LANGUAGES.includes(base)) {
        return base;
      }
    }
    return "en";
  }

  /**
   * Switch language, remember it, and tell the listeners.
   *
   * :param language: "en", "hi" or "mr".
   */
  set(language) {
    if (!LANGUAGES.includes(language)) {
      return;
    }
    this.language = language;
    try {
      this.storage?.setItem(I18n.STORAGE_KEY, language);
    } catch {
      // The choice lasts for this visit.
    }
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Call a function when the language changes.
   *
   * :param listener: A function with no arguments.
   */
  subscribe(listener) {
    this.listeners.add(listener);
  }

  /**
   * Look up a sentence.
   *
   * :param key: The sentence's key.
   * :param values: The values for its {names}.
   * :return: The sentence in the current language, else in English, else the key.
   */
  t(key, values = {}) {
    const template = STRINGS[this.language][key] ?? STRINGS.en[key] ?? key;
    return I18n.fill(template, values);
  }

  /**
   * Fill the {names} in a sentence.
   *
   * :param template: The sentence.
   * :param values: Name to value.
   * :return: The sentence with the values in.
   */
  static fill(template, values) {
    return template.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));
  }

  /**
   * Put the current language's sentences into every marked element under a root.
   * data-i18n sets the text. data-i18n-attr="placeholder:key;aria-label:key" sets attributes.
   *
   * :param root: The element or document to search.
   */
  apply(root) {
    for (const element of root.querySelectorAll("[data-i18n]")) {
      element.textContent = this.t(element.getAttribute("data-i18n"));
    }
    for (const element of root.querySelectorAll("[data-i18n-attr]")) {
      for (const pair of element.getAttribute("data-i18n-attr").split(";")) {
        const [attribute, key] = pair.split(":");
        element.setAttribute(attribute.trim(), this.t(key.trim()));
      }
    }
    const html = root.documentElement ?? root.ownerDocument?.documentElement;
    if (html) {
      html.setAttribute("lang", this.language);
    }
  }
}
