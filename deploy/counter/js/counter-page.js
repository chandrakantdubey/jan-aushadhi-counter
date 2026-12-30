// The counter's own rules: look a strip up, keep the answer on screen, save rows in the
// browser. No DOM access here, so the page, the agent's actions and the tests all call the
// same functions.
import { Basket } from "./basket.js";
import { Matcher, Pack } from "./matcher.js";

/**
 * Holds what the counter shows: the form, the answer, the saved rows and the partner check.
 */
export class CounterPage {
  /**
   * The sample strip. Its price is made up, and the page says so.
   */
  static SAMPLE = {
    salt: "Aceclofenac + Paracetamol",
    strength: "100mg + 325mg",
    pack: "10's",
    price: "14",
    perMonth: "60",
  };

  static STORAGE_KEY = "janaushadhi.saved.v2";

  static OLD_STORAGE_KEY = "janaushadhi.saved.v1";

  static MAX_ROWS_SHOWN = 12;

  static MAX_SAVED = 50;

  /**
   * Create an empty page. Call load() before any lookup.
   *
   * :param storage: An object with getItem and setItem, such as localStorage, or null.
   */
  constructor(storage = null) {
    this.storage = storage;
    this.matcher = null;
    this.form = { salt: "", strength: "", pack: "", price: "", perMonth: "" };
    this.result = null;
    this.sample = false;
    this.partner = { status: "idle" };
    this.fill = null;
    this.language = "en";
    this.brands = null;
    this.saved = this.readSaved();
    this.version = 0;
    this.listeners = new Set();
  }

  /**
   * Load the snapshot the counter answers from.
   *
   * :param snapshot: The pinned snapshot object.
   */
  load(snapshot) {
    this.matcher = new Matcher(snapshot);
    this.notify();
  }

  /**
   * Call a function whenever the page state changes.
   *
   * :param listener: A function with no arguments.
   */
  subscribe(listener) {
    this.listeners.add(listener);
  }

  notify() {
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Read the saved rows from the browser's storage.
   *
   * :return: The saved rows, or an empty list when storage is missing or damaged.
   */
  readSaved() {
    try {
      const current = this.storage?.getItem(CounterPage.STORAGE_KEY);
      const text = current ?? this.storage?.getItem(CounterPage.OLD_STORAGE_KEY) ?? "[]";
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) ? parsed.map(CounterPage.upgrade).filter(CounterPage.isSavedRow).slice(0, CounterPage.MAX_SAVED) : [];
    } catch {
      return [];
    }
  }

  /**
   * Bring a row saved by an older version up to the current shape.
   *
   * :param row: A stored row.
   * :return: The row with perMonth and count fields.
   */
  static upgrade(row) {
    if (!row || typeof row !== "object") {
      return null;
    }
    const count = row.count !== undefined ? row.count : Pack.count(String(row.pack ?? ""));
    return { ...row, perMonth: row.perMonth ?? null, count, typed: row.typed ?? null };
  }

  static isSavedRow(row) {
    return Boolean(row) && Number.isInteger(row.code) && typeof row.name === "string" && typeof row.pack === "string"
      && typeof row.mrp === "number" && typeof row.listDate === "string"
      && (row.typed === null || typeof row.typed === "number") && (row.perMonth === null || typeof row.perMonth === "number");
  }

  writeSaved() {
    try {
      this.storage?.setItem(CounterPage.STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // The page keeps working with the rows held in memory.
    }
  }

  /**
   * Look a strip up and show the answer.
   *
   * :param input: {salt, strength, pack, price, perMonth}, all text or numbers.
   * :param options: {sample: true} marks the strip as the made-up sample.
   * :return: {ok: false, reason} when the input is refused, otherwise {ok: true, ...answer}.
   */
  lookup(input, options = {}) {
    this.requireList();
    this.form = {
      salt: String(input.salt ?? ""),
      strength: String(input.strength ?? ""),
      pack: String(input.pack ?? ""),
      price: String(input.price ?? ""),
      perMonth: String(input.perMonth ?? ""),
    };
    this.sample = options.sample === true;
    this.fill = null;
    this.result = this.matcher.lookup(this.form);
    this.partner = { status: "idle" };
    this.notify();
    if (this.result.status === "invalid") {
      return { ok: false, reason: this.result.reason };
    }
    return { ok: true, ...CounterPage.summary(this.result) };
  }

  /**
   * Choose one of several rows. The form is filled so a new lookup gives the same row.
   *
   * :param code: The drug code of a row or a look-alike name on screen.
   * :return: The same as lookup().
   */
  pick(code) {
    this.requireList();
    const shown = [...(this.result?.rows ?? []), ...(this.result?.suggestions ?? [])].some((row) => row.code === Number(code));
    const described = shown ? this.matcher.describe(code) : null;
    if (!described) {
      return { ok: false, reason: `Drug code ${code} is not one of the rows on screen.` };
    }
    return this.lookup({ ...this.form, salt: described.salt, strength: described.strength, pack: described.pack }, { sample: this.sample });
  }

  /**
   * Put the sample strip in the form and look it up.
   *
   * :return: The same as lookup().
   */
  useSample() {
    return this.lookup(CounterPage.SAMPLE, { sample: true });
  }

  /**
   * Empty the form and the answer. Saved rows stay.
   */
  reset() {
    this.form = { salt: "", strength: "", pack: "", price: "", perMonth: "" };
    this.result = null;
    this.sample = false;
    this.fill = null;
    this.partner = { status: "idle" };
    this.notify();
  }

  /**
   * Record what the second site said about the row on screen.
   *
   * :param partner: {status, ...detail}. status is idle, asking, agreed, differs, unavailable or declined.
   */
  setPartner(partner) {
    this.partner = partner;
    this.notify();
  }

  /**
   * Save the row on screen in this browser. The visitor can undo it by clearing the list.
   *
   * :return: {ok: true, saved} or {ok: false, code, reason}.
   */
  saveCurrent() {
    this.requireList();
    const result = this.result;
    if (!result || result.status !== "exact") {
      return { ok: false, code: "not_exact", reason: "There is no single priced row on screen to save." };
    }
    const entry = Basket.entry(result);
    const duplicate = this.saved.some((row) => row.code === entry.code && row.typed === entry.typed && row.perMonth === entry.perMonth);
    if (duplicate) {
      return { ok: false, code: "duplicate", reason: "This row is already saved with the same strip price and monthly count." };
    }
    if (this.saved.length >= CounterPage.MAX_SAVED) {
      return { ok: false, code: "full", reason: `Up to ${CounterPage.MAX_SAVED} medicines can be saved. Remove one first.` };
    }
    this.saved = [...this.saved, entry];
    this.version += 1;
    this.writeSaved();
    this.notify();
    return { ok: true, saved: this.saved.length, version: this.version };
  }

  /**
   * Remove one saved medicine. The visitor can save it again from a new lookup.
   *
   * :param index: The position in the saved list.
   * :return: {ok: true} or {ok: false, reason}.
   */
  remove(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.saved.length) {
      return { ok: false, reason: "There is no saved medicine at that place." };
    }
    this.saved = this.saved.filter((_, at) => at !== index);
    this.version += 1;
    this.writeSaved();
    this.notify();
    return { ok: true };
  }

  /**
   * Look up the rows a shared link names, against this counter's own list.
   *
   * :param items: Decoded link items {code, typed, perMonth}.
   * :return: {entries, unknown}: list entries built from this list, and how many codes it lacks.
   */
  resolveList(items) {
    this.requireList();
    const entries = [];
    let unknown = 0;
    for (const item of items) {
      const described = this.matcher.describe(item.code);
      if (!described || described.row.mrp === null) {
        unknown += 1;
        continue;
      }
      entries.push({
        code: described.row.code,
        name: described.row.name,
        pack: described.row.pack,
        mrp: described.row.mrp,
        typed: item.typed,
        perMonth: item.perMonth,
        count: Pack.count(described.row.pack),
        listDate: this.matcher.info().capturedAt,
      });
    }
    return { entries, unknown };
  }

  /**
   * Add entries from a shared link to the saved list, skipping ones already there.
   *
   * :param entries: Entries from resolveList().
   * :return: {ok: true, added}.
   */
  addEntries(entries) {
    let added = 0;
    for (const entry of entries) {
      const duplicate = this.saved.some((row) => row.code === entry.code && row.typed === entry.typed && row.perMonth === entry.perMonth);
      if (!duplicate && this.saved.length < CounterPage.MAX_SAVED) {
        this.saved = [...this.saved, entry];
        added += 1;
      }
    }
    if (added > 0) {
      this.version += 1;
      this.writeSaved();
      this.notify();
    }
    return { ok: true, added };
  }

  /**
   * Fill the form from a brand, without looking anything up. The visitor checks the fields.
   *
   * :param brand: {name, salt, strength, pack}.
   */
  fillFromBrand(brand) {
    this.form = { ...this.form, salt: brand.salt, strength: brand.strength, pack: brand.pack };
    this.result = null;
    this.sample = false;
    this.fill = { source: "brand", name: brand.name };
    this.notify();
  }

  /**
   * Fill the form from what a model read off a photo, without looking anything up.
   *
   * :param fields: {salt, strength, pack, price}.
   */
  fillFromPhoto(fields) {
    this.form = {
      ...this.form,
      salt: String(fields.salt ?? ""),
      strength: String(fields.strength ?? ""),
      pack: String(fields.pack ?? ""),
      price: fields.price === undefined || fields.price === null ? this.form.price : String(fields.price),
    };
    this.result = null;
    this.sample = false;
    this.fill = { source: "photo" };
    this.notify();
  }

  /**
   * Search brand names.
   *
   * :param query: What was typed.
   * :return: A promise of {ok, brands}, or {ok: false, reason} when brand search is not ready.
   */
  async searchBrands(query) {
    if (!this.brands) {
      return { ok: false, reason: "Brand search is not available." };
    }
    return { ok: true, brands: await this.brands.search(query, 12) };
  }

  /**
   * Check, without changing anything, whether clearing the saved rows would do something.
   *
   * :return: {ok: true, count, version} or {ok: false, reason}.
   */
  checkClear() {
    if (this.saved.length === 0) {
      return { ok: false, reason: "There are no saved rows to clear." };
    }
    return { ok: true, count: this.saved.length, version: this.version };
  }

  /**
   * Delete every saved row. This cannot be undone.
   *
   * :param expectedCount: How many rows the visitor was told would go.
   * :return: {ok: true, cleared} or {ok: false, reason} when the list changed in the meantime.
   */
  clearSaved(expectedCount) {
    const check = this.checkClear();
    if (!check.ok) {
      return check;
    }
    if (expectedCount !== undefined && expectedCount !== check.count) {
      return { ok: false, reason: `The list now has ${check.count} saved rows, not ${expectedCount}. Read it again.` };
    }
    this.saved = [];
    this.version += 1;
    this.writeSaved();
    this.notify();
    return { ok: true, cleared: check.count };
  }

  /**
   * A copy of what the page shows, for the agent and for tests.
   *
   * :return: Plain JSON data.
   */
  getState() {
    const info = this.matcher ? this.matcher.info() : null;
    return {
      list: info,
      sample: this.sample,
      form: { ...this.form },
      answer: this.result ? CounterPage.summary(this.result) : null,
      partner: { ...this.partner },
      fill: this.fill,
      language: this.language,
      saved: this.saved.map((row) => ({ ...row })),
      totals: Basket.totals(this.saved),
      savedVersion: this.version,
    };
  }

  /**
   * Shorten an answer for the agent: list rows are capped, and the list's own details stay.
   *
   * :param result: A matcher result.
   * :return: The answer without the long parts.
   */
  static summary(result) {
    const rows = result.rows.slice(0, CounterPage.MAX_ROWS_SHOWN);
    return {
      status: result.status,
      reason: result.reason,
      reasonCode: result.reasonCode,
      reasonArgs: result.reasonArgs,
      query: result.query,
      row: result.row,
      rows,
      moreRows: Math.max(0, result.rows.length - rows.length),
      related: result.related.slice(0, 4),
      gap: result.gap,
      month: result.month,
      notes: result.notes,
      noteCodes: result.noteCodes,
      suggestions: result.suggestions,
      list: { capturedAt: result.list.capturedAt, count: result.list.count, sha256: result.list.sha256 },
    };
  }

  requireList() {
    if (!this.matcher) {
      throw new Error("The official list has not loaded.");
    }
  }
}
