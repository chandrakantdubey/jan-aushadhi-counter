// The counter's own rules: look a strip up, keep the answer on screen, save rows in the
// browser. No DOM access here, so the page, the agent's actions and the tests all call the
// same functions.
import { Matcher } from "./matcher.js";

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

  static STORAGE_KEY = "janaushadhi.saved.v1";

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
      const parsed = JSON.parse(this.storage?.getItem(CounterPage.STORAGE_KEY) ?? "[]");
      return Array.isArray(parsed) ? parsed.filter(CounterPage.isSavedRow).slice(0, CounterPage.MAX_SAVED) : [];
    } catch {
      return [];
    }
  }

  static isSavedRow(row) {
    return row && Number.isInteger(row.code) && typeof row.name === "string" && typeof row.pack === "string"
      && typeof row.mrp === "number" && typeof row.listDate === "string";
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
   * :return: {ok: true, saved} or {ok: false, reason}.
   */
  saveCurrent() {
    this.requireList();
    const result = this.result;
    if (!result || result.status !== "exact") {
      return { ok: false, reason: "There is no single priced row on screen to save." };
    }
    const typed = result.query.price;
    const duplicate = this.saved.some((row) => row.code === result.row.code && row.typed === typed);
    if (duplicate) {
      return { ok: false, reason: "This row is already saved with the same strip price." };
    }
    if (this.saved.length >= CounterPage.MAX_SAVED) {
      return { ok: false, reason: `Up to ${CounterPage.MAX_SAVED} rows can be saved. Clear the list first.` };
    }
    const entry = {
      code: result.row.code,
      name: result.row.name,
      pack: result.row.pack,
      mrp: result.row.mrp,
      typed,
      listDate: result.list.capturedAt,
    };
    this.saved = [...this.saved, entry];
    this.version += 1;
    this.writeSaved();
    this.notify();
    return { ok: true, saved: this.saved.length, version: this.version };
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
      saved: this.saved.map((row) => ({ ...row })),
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
      query: result.query,
      row: result.row,
      rows,
      moreRows: Math.max(0, result.rows.length - rows.length),
      related: result.related.slice(0, 4),
      gap: result.gap,
      month: result.month,
      notes: result.notes,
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
