// The price-list site's own rules: search the dated list, look up one row, describe the file
// and verify its hash. No DOM access, so the page, the agent's actions and the bridge share it.
import { Matcher } from "./matcher.js";
import { Snapshot } from "./snapshot.js";

/**
 * Serves the pinned snapshot of the official Product and MRP List.
 */
export class ListPage {
  static DEFAULT_LIMIT = 20;

  static MAX_LIMIT = 50;

  /**
   * Create a page over a snapshot.
   *
   * :param snapshot: The pinned snapshot object.
   */
  constructor(snapshot) {
    this.snapshot = snapshot;
    this.matcher = new Matcher(snapshot);
  }

  /**
   * Describe the file: capture date, source, size and hash.
   *
   * :return: {capturedAt, source, count, priced, unpriced, sha256, groups}.
   */
  info() {
    const base = this.matcher.info();
    const groups = new Map();
    for (const row of this.snapshot.rows) {
      groups.set(row.group, (groups.get(row.group) ?? 0) + 1);
    }
    return {
      capturedAt: base.capturedAt,
      source: base.source,
      count: base.count,
      priced: base.priced,
      unpriced: base.count - base.priced,
      sha256: base.sha256,
      groups: [...groups].map(([name, rows]) => ({ name, rows })).sort((a, b) => b.rows - a.rows),
    };
  }

  /**
   * Search rows by words in the name, the drug code or the group.
   *
   * :param query: The words.
   * :param limit: The most rows to return, capped at MAX_LIMIT.
   * :return: {query, rows, shown, list} where list holds the capture date and hash.
   */
  search(query, limit = ListPage.DEFAULT_LIMIT) {
    const cap = Math.min(Math.max(Number.parseInt(limit, 10) || ListPage.DEFAULT_LIMIT, 1), ListPage.MAX_LIMIT);
    const rows = this.matcher.search(query, cap);
    return { query, rows, shown: rows.length, list: this.listStamp() };
  }

  /**
   * Find the official row for a strip.
   *
   * :param args: {salt, strength, pack}.
   * :return: {status, row, rows, list, query}: no price, gap or monthly figure, which belong
   *   to the visitor's own strip and never reach this site.
   */
  lookupRow(args) {
    const result = this.matcher.lookup({ salt: args.salt, strength: args.strength, pack: args.pack });
    return {
      status: result.status,
      reason: result.reason,
      row: result.row,
      rows: result.rows.slice(0, ListPage.MAX_LIMIT),
      suggestions: result.suggestions,
      list: this.listStamp(),
    };
  }

  /**
   * The capture date and hash that go with every answer.
   *
   * :return: {capturedAt, sha256, count}.
   */
  listStamp() {
    const info = this.matcher.info();
    return { capturedAt: info.capturedAt, sha256: info.sha256, count: info.count };
  }

  /**
   * Render the list as CSV, with a header row and RFC 4180 quoting.
   *
   * :return: The CSV text.
   */
  csv() {
    const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
    const lines = [["drug_code", "generic_name", "pack", "mrp_rupees", "group"].join(",")];
    for (const row of this.snapshot.rows) {
      lines.push([row.code, quote(row.name), quote(row.pack), row.mrp === null ? "" : row.mrp.toFixed(2), quote(row.group)].join(","));
    }
    return `${lines.join("\n")}\n`;
  }

  /**
   * Recompute the hash of the rows and compare it with the recorded one.
   *
   * :return: A promise of {ok, expected, actual}.
   */
  async verify() {
    const actual = await Snapshot.hash(this.snapshot.rows);
    return { ok: actual === this.snapshot.sha256, expected: this.snapshot.sha256, actual };
  }
}
