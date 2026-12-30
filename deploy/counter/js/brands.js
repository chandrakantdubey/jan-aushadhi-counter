// Brand names to salts. A brand record is [name, salts, strengths, pack, flags]. The brand
// index is split into files by the first two letters of the name. A brand is only ever used
// to fill the strip form, which the visitor checks against the strip. The module has no
// imports, so another site can copy it.

/**
 * Builds and reads brand records.
 */
export class Brands {
  static DISCONTINUED = 1;

  static INCOMPLETE = 2;

  /**
   * Lowercase a name and keep letters and digits, with single spaces.
   *
   * :param text: A brand name or what a visitor typed.
   * :return: The normalized text.
   */
  static normalize(text) {
    return String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  /**
   * The file a brand lives in: its first two letters or digits, or "_" padding.
   *
   * :param name: A brand name.
   * :return: A two-character key.
   */
  static shardKey(name) {
    return Brands.normalize(name).replace(/ /g, "").slice(0, 2).padEnd(2, "_") || "__";
  }

  /**
   * Split a composition such as "Amoxycillin (500mg) + Clavulanic Acid (125mg)".
   *
   * :param composition: The composition text.
   * :return: {salts, strengths}: parallel lists. A salt with no strength has "".
   */
  static parseComposition(composition) {
    const parts = [];
    let depth = 0;
    let current = "";
    for (const char of String(composition ?? "")) {
      if (char === "(") {
        depth += 1;
      } else if (char === ")") {
        depth = Math.max(0, depth - 1);
      }
      if (char === "+" && depth === 0) {
        parts.push(current);
        current = "";
      } else {
        current += char;
      }
    }
    parts.push(current);
    const salts = [];
    const strengths = [];
    for (const part of parts) {
      const match = part.trim().match(/^(.*?)\s*\(([^()]*)\)\s*$/);
      const salt = (match ? match[1] : part).replace(/\s+/g, " ").trim();
      if (salt) {
        salts.push(salt);
        strengths.push(match ? match[2].replace(/\s+/g, " ").trim() : "");
      }
    }
    return { salts, strengths };
  }

  /**
   * Make a record from a dataset row.
   *
   * :param row: {name, discontinued, pack, composition, complete}.
   * :return: The record, or null when the row has no name or no composition.
   */
  static record(row) {
    const name = String(row.name ?? "").replace(/\s+/g, " ").trim();
    const { salts, strengths } = Brands.parseComposition(row.composition);
    if (!name || salts.length === 0) {
      return null;
    }
    const flags = (row.discontinued ? Brands.DISCONTINUED : 0) | (row.complete ? 0 : Brands.INCOMPLETE);
    const pack = String(row.pack ?? "").trim();
    const release = /\b(?:sr|er|xr|cr|pr|xl)\b/i.test(pack) ? " SR" : /\b(?:ec|dr|gr)\b/i.test(pack) ? " EC" : "";
    const known = strengths.every((strength) => strength && !/^n\/?a$/i.test(strength));
    return [name, `${salts.join(" + ")}${release}`, known ? strengths.join(" + ") : "", pack, flags];
  }

  /**
   * Turn a record into the object the page uses.
   *
   * :param record: A brand record.
   * :return: {name, salt, strength, pack, discontinued, complete}.
   */
  static describe(record) {
    return {
      name: record[0],
      salt: record[1],
      strength: record[2],
      pack: record[3],
      discontinued: (record[4] & Brands.DISCONTINUED) !== 0,
      complete: (record[4] & Brands.INCOMPLETE) === 0,
    };
  }
}

/**
 * Searches the brand files. It loads one file per search and keeps what it loaded.
 */
export class BrandIndex {
  /**
   * Create an index over a loader.
   *
   * :param load: An async function (key) that returns {text} for the shard file, the file's own text.
   * :param index: The parsed index.json, which lists each file's count and SHA-256.
   * :param hash: An async function (text) that returns the SHA-256 hex of a text.
   */
  constructor(load, index, hash) {
    this.load = load;
    this.index = index;
    this.hash = hash;
    this.loaded = new Map();
  }

  /**
   * Describe the data for the page.
   *
   * :return: {count, source, license, capturedAt, commit}.
   */
  info() {
    const { count, source, license, capturedAt, commit } = this.index;
    return { count, source, license, capturedAt, commit };
  }

  /**
   * Read one file, check its hash, and keep it.
   *
   * :param key: The two-character key.
   * :return: A promise of the list of records.
   * :raises Error: When the file's hash does not match index.json.
   */
  async shard(key) {
    if (!this.index.shards[key]) {
      return [];
    }
    if (!this.loaded.has(key)) {
      this.loaded.set(key, this.read(key));
    }
    return this.loaded.get(key);
  }

  async read(key) {
    const text = await this.load(key);
    if ((await this.hash(text)) !== this.index.shards[key].sha256) {
      this.loaded.delete(key);
      throw new Error(`The brand file ${key} does not match its recorded SHA-256.`);
    }
    return JSON.parse(text);
  }

  /**
   * Find brands whose name starts with what was typed.
   *
   * :param query: The text typed, at least two letters or digits.
   * :param limit: The most results.
   * :return: A promise of a list of {name, salt, strength, pack, discontinued, complete}.
   */
  async search(query, limit = 12) {
    const wanted = Brands.normalize(query);
    if (wanted.replace(/ /g, "").length < 2) {
      return [];
    }
    const records = await this.shard(Brands.shardKey(wanted));
    const found = [];
    for (const record of records) {
      if (Brands.normalize(record[0]).startsWith(wanted)) {
        found.push(Brands.describe(record));
        if (found.length === limit) {
          break;
        }
      }
    }
    return found;
  }
}
