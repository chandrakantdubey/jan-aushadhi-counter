// Encodes a lookup or a list of saved medicines into the part of a web address after "#", and
// reads it back. The part after "#" never reaches a server. Everything read back is checked,
// because anyone can send a visitor a link.

/**
 * Builds and reads share links.
 */
export class Links {
  static MAX_ITEMS = 50;

  static FIELD_LIMITS = { salt: 200, strength: 100, pack: 60 };

  /**
   * Encode a lookup.
   *
   * :param query: {salt, strength, pack, price, perMonth}.
   * :return: The text for the address after "#".
   */
  static encodeQuery(query) {
    const params = new URLSearchParams();
    for (const [key, value] of [["salt", query.salt], ["strength", query.strength], ["pack", query.pack], ["price", query.price], ["month", query.perMonth]]) {
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        params.set(key, String(value).trim());
      }
    }
    return params.toString();
  }

  /**
   * Encode saved medicines as drug codes with the strip price and monthly count.
   *
   * :param items: A list of {code, typed, perMonth}.
   * :return: The text for the address after "#".
   */
  static encodeList(items) {
    const parts = items.slice(0, Links.MAX_ITEMS).map((item) => `${item.code}:${item.typed ?? ""}:${item.perMonth ?? ""}`);
    return `b=${parts.join(",")}`;
  }

  /**
   * Read the part after "#".
   *
   * :param hash: The address fragment, with or without "#".
   * :return: {kind: "query", query} or {kind: "list", items}, or null when it holds neither.
   */
  static decode(hash) {
    const params = new URLSearchParams(String(hash ?? "").replace(/^#/, ""));
    if (params.has("b")) {
      return Links.decodeList(params.get("b"));
    }
    if (params.has("salt")) {
      const query = {};
      for (const [key, limit] of Object.entries(Links.FIELD_LIMITS)) {
        query[key] = (params.get(key) ?? "").slice(0, limit);
      }
      query.price = Links.number(params.get("price"), false) === null ? "" : params.get("price");
      query.perMonth = Links.number(params.get("month"), true) === null ? "" : params.get("month");
      return { kind: "query", query };
    }
    return null;
  }

  static decodeList(text) {
    const items = [];
    for (const part of String(text ?? "").split(",").slice(0, Links.MAX_ITEMS)) {
      const [code, typed, perMonth] = part.split(":");
      const id = Number(code);
      if (!Number.isInteger(id) || id < 1 || id > 99999) {
        continue;
      }
      items.push({ code: id, typed: Links.number(typed, false), perMonth: Links.number(perMonth, true) });
    }
    return items.length > 0 ? { kind: "list", items } : null;
  }

  /**
   * Read an optional number.
   *
   * :param text: The text.
   * :param whole: True when it must be a whole number of at least 1.
   * :return: The number, or null when it is empty or not valid.
   */
  static number(text, whole) {
    if (text === undefined || text === null || String(text).trim() === "") {
      return null;
    }
    const value = Number(text);
    if (!Number.isFinite(value) || value < 0 || value > 1000000) {
      return null;
    }
    if (whole) {
      return Number.isInteger(value) && value >= 1 ? value : null;
    }
    return value;
  }
}
