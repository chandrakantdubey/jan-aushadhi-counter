import assert from "node:assert/strict";
import test from "node:test";
import { I18n } from "../shared/i18n.js";
import { STRINGS, LANGUAGES } from "../shared/strings.js";

const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

test("every sentence exists in English, Hindi and Marathi with the same {names}", () => {
  assert.deepEqual(LANGUAGES, ["en", "hi", "mr"]);
  const keys = Object.keys(STRINGS.en);
  assert.ok(keys.length > 150);
  for (const language of ["hi", "mr"]) {
    assert.deepEqual(Object.keys(STRINGS[language]), keys, `${language} has different keys`);
    for (const key of keys) {
      assert.ok(STRINGS[language][key].trim(), `${language} ${key} is empty`);
      assert.deepEqual(names(STRINGS[language][key]), names(STRINGS.en[key]), `${language} ${key} uses different {names}`);
    }
  }
});

test("Hindi and Marathi sentences are written in Devanagari, not left in English", () => {
  const same = [];
  for (const [key, english] of Object.entries(STRINGS.en)) {
    for (const language of ["hi", "mr"]) {
      const text = STRINGS[language][key];
      if (text === english && /[A-Za-z]{4}/.test(text) && !/^(\{\w+\}|\W)+$/.test(text)) {
        same.push(`${language}:${key}`);
      }
    }
  }
  assert.deepEqual(same, []);
});

test("the language is the saved one, else the browser's, else English", () => {
  assert.equal(new I18n(null, ["mr-IN", "en"]).language, "mr");
  assert.equal(new I18n(null, ["fr", "hi"]).language, "hi");
  assert.equal(new I18n(null, ["fr"]).language, "en");
  const store = new Map([[I18n.STORAGE_KEY, "hi"]]);
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  assert.equal(new I18n(storage, ["mr"]).language, "hi");
  const i18n = new I18n(storage, []);
  let heard = 0;
  i18n.subscribe(() => { heard += 1; });
  i18n.set("mr");
  i18n.set("xx");
  assert.equal(i18n.language, "mr");
  assert.equal(store.get(I18n.STORAGE_KEY), "mr");
  assert.equal(heard, 1);
});

test("t fills names, falls back to English and then to the key", () => {
  const i18n = new I18n(null, ["hi"]);
  assert.match(i18n.t("gap.above", { amount: "₹3.68", share: "26.3%" }), /₹3\.68/);
  assert.equal(i18n.t("no.such.key"), "no.such.key");
  assert.equal(I18n.fill("a {x} {y}", { x: 1 }), "a 1 {y}");
});
