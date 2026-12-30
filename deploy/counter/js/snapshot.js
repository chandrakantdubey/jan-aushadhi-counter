// Builds, hashes and verifies the pinned snapshot of the official Product and MRP List.

/**
 * The pinned copy of the official list: rows, capture date and a SHA-256 over the rows.
 */
export class Snapshot {
  /**
   * Build a snapshot from the table cells read off the official page.
   *
   * :param cells: Rows of cell texts: serial number, drug code, generic name, pack, MRP, group.
   * :param meta: The source URL and the capture date (YYYY-MM-DD).
   * :return: The snapshot object, with its hash filled in once hashing has finished.
   */
  static fromCells(cells, meta) {
    const rows = cells.map(Snapshot.rowFromCells);
    return { source: meta.source, capturedAt: meta.capturedAt, rows, sha256: Snapshot.hashSync(rows) };
  }

  /**
   * Turn one table row into a snapshot row.
   *
   * :param cells: The six cell texts of a table row.
   * :return: A row with code, name, pack, mrp (a number, or null when the list shows none) and group.
   * :raises Error: When the row has the wrong shape.
   */
  static rowFromCells(cells) {
    if (cells.length !== 6) {
      throw new Error(`A list row has ${cells.length} cells, not 6.`);
    }
    const [, code, name, pack, mrp, group] = cells;
    const amount = Number.parseFloat(mrp.replace(/[^\d.]/g, ""));
    return {
      code: Number.parseInt(code, 10),
      name: name.replace(/\s+/g, " ").trim(),
      pack: pack.replace(/\s+/g, " ").trim(),
      mrp: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null,
      group: group.replace(/\s+/g, " ").trim(),
    };
  }

  /**
   * The text the hash covers: every row, in order, with a fixed field order.
   *
   * :param rows: The snapshot rows.
   * :return: The canonical text.
   */
  static canonical(rows) {
    return rows.map((row) => [row.code, row.name, row.pack, row.mrp === null ? "" : row.mrp.toFixed(2), row.group].join("|")).join("\n");
  }

  /**
   * Hash the rows with Node's crypto module. Build scripts use this one.
   *
   * :param rows: The snapshot rows.
   * :return: The lowercase hex SHA-256.
   */
  static hashSync(rows) {
    return process.getBuiltinModule("node:crypto").createHash("sha256").update(Snapshot.canonical(rows)).digest("hex");
  }

  /**
   * Hash the rows with Web Crypto, which works in the browser and in Node.
   *
   * :param rows: The snapshot rows.
   * :return: A promise of the lowercase hex SHA-256.
   */
  static async hash(rows) {
    const bytes = new TextEncoder().encode(Snapshot.canonical(rows));
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  /**
   * Rows that must be on any fresh copy of the list, with the details that do not change
   * when the list is repriced. A refresh that loses one of them is refused.
   */
  static KNOWN_ROWS = [
    { code: 1, name: "Aceclofenac 100mg and Paracetamol 325mg Tablets", pack: "10's" },
    { code: 145, name: "Metformin Hydrochloride Tablets IP 500mg", pack: "10's" },
    { code: 136, name: "Gliclazide Tablets IP 80 mg", pack: "10's" },
  ];

  /**
   * Check a freshly read list against the known rows and a sane size.
   *
   * :param rows: The new snapshot rows.
   * :return: A list of problems. Empty when the list may replace the old one.
   */
  static problems(rows) {
    const found = [];
    if (rows.length < 2000) {
      found.push(`The list has only ${rows.length} rows.`);
    }
    if (new Set(rows.map((row) => row.code)).size !== rows.length) {
      found.push("The list has repeated drug codes.");
    }
    for (const known of Snapshot.KNOWN_ROWS) {
      const row = rows.find((candidate) => candidate.code === known.code);
      if (!row || row.name !== known.name || row.pack !== known.pack) {
        found.push(`Known row ${known.code} (${known.name}) is missing or changed.`);
      }
    }
    for (const row of rows) {
      if (!Number.isInteger(row.code) || !row.name || !row.pack || (row.mrp !== null && !(row.mrp > 0))) {
        found.push(`Row ${row.code} is malformed.`);
        break;
      }
    }
    return found;
  }

  /**
   * Check that a snapshot matches its recorded hash.
   *
   * :param snapshot: The snapshot object.
   * :return: A promise of true when the rows hash to the recorded value.
   */
  static async verify(snapshot) {
    return (await Snapshot.hash(snapshot.rows)) === snapshot.sha256;
  }
}
