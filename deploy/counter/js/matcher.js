// Matches a medicine strip (salt, strength, pack) against the Jan Aushadhi Product and MRP
// List snapshot and works out the rupee gap. The module has no imports and no browser or
// Node dependency, so another site can copy this one file.

/**
 * Plain-text helpers shared by the name parser and the pack parser.
 */
class Text {
  static SALT_ALIASES = new Map([
    ["acetaminophen", "paracetamol"],
    ["lidocaine", "lignocaine"],
    ["furosemide", "frusemide"],
    ["albuterol", "salbutamol"],
    ["epinephrine", "adrenaline"],
    ["hcl", "hydrochloride"],
    ["besylate", "besilate"],
    ["sulfate", "sulphate"],
    ["amoxicillin", "amoxycillin"],
  ]);

  static SALT_FORMS = new Set([
    "hydrochloride", "hydrobromide", "sodium", "disodium", "potassium", "calcium", "magnesium", "zinc",
    "phosphate", "sulphate", "citrate", "maleate", "besilate", "mesylate", "succinate", "fumarate",
    "tartrate", "acetate", "propionate", "dipropionate", "medoxomil", "bromide", "chloride", "nitrate",
    "valerate", "furoate", "hemifumarate", "monohydrate", "dihydrate", "trihydrate", "anhydrous",
  ]);

  static NOISE = new Set([
    "ip", "bp", "usp", "nfi", "nf", "oral", "eye", "ear", "nasal", "topical", "paediatric", "pediatric",
    "dispersible", "chewable", "soluble", "film", "coated", "for", "of", "the", "per", "a", "w", "v",
    "i", "p", "tab", "tabs", "cap", "caps", "mouth", "dissolving",
  ]);

  static FORMS = new Map([
    ["tablets", "tablet"], ["tablet", "tablet"], ["capsules", "capsule"], ["capsule", "capsule"],
    ["syrup", "syrup"], ["suspension", "suspension"], ["injection", "injection"], ["infusion", "injection"],
    ["gel", "gel"], ["cream", "cream"], ["ointment", "ointment"], ["drops", "drops"], ["drop", "drops"],
    ["inhaler", "inhaler"], ["respules", "respules"], ["solution", "solution"], ["powder", "powder"],
    ["lotion", "lotion"], ["sachet", "sachet"], ["suppositories", "suppository"], ["spray", "spray"],
    ["shampoo", "shampoo"], ["rotacaps", "rotacap"], ["rotacap", "rotacap"], ["emulsion", "emulsion"],
    ["suppository", "suppository"], ["respule", "respules"],
  ]);

  /**
   * Lowercase text, with the micro sign folded to "u" and spacing collapsed.
   *
   * :param value: Any text.
   * :return: The folded text.
   */
  static fold(value) {
    return String(value ?? "")
      .toLowerCase()
      .replace(/[\u00b5\u03bc]/g, "u")
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * Format a number without trailing zeros or float noise.
   *
   * :param value: A finite number.
   * :return: The shortest text for the number, to six decimals.
   */
  static number(value) {
    return String(Number.parseFloat(value.toFixed(6)));
  }

  /**
   * Edit distance between two short words.
   *
   * :param a: One word.
   * :param b: Another word.
   * :return: The number of single-letter edits between them.
   */
  static distance(a, b) {
    const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
      let diagonal = previous[0];
      previous[0] = i;
      for (let j = 1; j <= b.length; j += 1) {
        const above = previous[j];
        previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
        diagonal = above;
      }
    }
    return previous[b.length];
  }
}

/**
 * Reads quantities such as "500mg", "0.5 g", "2%w/v" and "125 mg per 5 ml".
 */
class Quantity {
  static MASS_TO_MG = new Map([["mg", 1], ["g", 1000], ["gm", 1000], ["mcg", 0.001], ["ug", 0.001]]);

  static PATTERN = /(?<![\d.])(\d+(?:\.\d+)?)(?:\s*(?:(mg|mcg|ug|gm|g|iu|au|meq|ml|l)(?![a-z])|(%)))?(?:\s*w\s*\/\s*[wv]|\s*v\s*\/\s*v)?(?:\s*(?:per|\/)\s*(\d+(?:\.\d+)?)?\s*(ml|l|g|gm)(?![a-z]))?/g;

  /**
   * Turn one value and unit into the canonical text: masses in mg, other units as written.
   *
   * :param amount: The number.
   * :param unit: The unit text, or an empty string.
   * :return: Canonical text such as "500mg", "150000au" or "2%".
   */
  static canonical(amount, unit) {
    if (Quantity.MASS_TO_MG.has(unit)) {
      return `${Text.number(amount * Quantity.MASS_TO_MG.get(unit))}mg`;
    }
    return `${Text.number(amount)}${unit === "l" ? "l" : unit}`;
  }

  /**
   * Find every quantity in a text, in order.
   *
   * :param text: Folded text.
   * :return: A list of {index, length, amount, unit, key} where key is canonical, with a
   *   "/volume" suffix for ratios such as "5mg/5ml".
   */
  static scan(text) {
    const found = [];
    for (const match of text.matchAll(Quantity.PATTERN)) {
      const amount = Number.parseFloat(match[1]);
      const unit = match[2] || match[3] || "";
      if (!unit && /[a-z]/.test(text[match.index - 1] || "")) {
        continue;
      }
      let key = Quantity.canonical(amount, unit);
      if (match[5]) {
        const per = match[4] ? Number.parseFloat(match[4]) : 1;
        key += `/${Quantity.canonical(per, match[5])}`;
      }
      found.push({ index: match.index, length: match[0].length, amount, unit, key });
    }
    return found;
  }
}

/**
 * Reads a pack text such as "10's", "15 g tube" or "Vial & WFI" into a comparable key.
 */
class Pack {
  /**
   * Make the key for a pack.
   *
   * :param text: The pack text from the list or from the visitor.
   * :return: A key such as "10 count", "15 g", "100 ml" or "vial", or "" for an empty text.
   */
  static key(text) {
    const folded = Text.fold(text).replace(/^(strip|pack|box|bottle|tube|vial|jar)\s+of\s+/, "");
    const match = folded.match(/(\d+(?:\.\d+)?)\s*(?:(ml|l|gm|g|mg|mdi|md|doses?)(?![a-z])|'?s(?![a-z]))?/);
    if (match) {
      const amount = Text.number(Number.parseFloat(match[1]));
      const unit = match[2] || "";
      if (unit === "ml" || unit === "l") {
        return `${amount} ${unit}`;
      }
      if (unit === "g" || unit === "gm") {
        return `${amount} g`;
      }
      if (unit === "mg") {
        return `${amount} mg`;
      }
      if (unit.startsWith("md") || unit.startsWith("dose")) {
        return `${amount} doses`;
      }
      return `${amount} count`;
    }
    return folded.replace(/[^a-z ]/g, " ").split(" ").filter((word) => word && !["wfi", "with", "and", "water", "for", "injection"].includes(word))[0] || "";
  }

  /**
   * The number of units in a counted pack, when it is one.
   *
   * :param text: The pack text.
   * :return: The count, or null when the pack is a volume, a weight or a word.
   */
  static count(text) {
    const key = Pack.key(text);
    return key.endsWith(" count") ? Number.parseFloat(key) : null;
  }
}

/**
 * Splits a product name, or the visitor's salt and strength, into comparable parts.
 */
class Parser {
  static RELEASE_MODIFIED = /\b(?:prolonged|sustained|extended|modified|controlled)[\s-]*rel\w*|\b(?:sr|er|xr|pr|cr|mr|xl)\b/g;

  static RELEASE_GASTRO = /\bgastro[\s-]*resistant\b|\benteric[\s-]*coated\b|\bdelayed[\s-]*rel\w*|\b(?:ec|dr)\b/g;

  /**
   * Pull the release type out of a text.
   *
   * :param text: Folded text.
   * :return: The text without release words, and the release: "none", "modified" or "gastro".
   */
  static takeRelease(text) {
    let release = "none";
    const strip = (pattern, kind, source) => source.replace(pattern, () => {
      release = release === "modified" ? release : kind;
      return " ";
    });
    let rest = strip(Parser.RELEASE_GASTRO, "gastro", text);
    rest = strip(Parser.RELEASE_MODIFIED, "modified", rest);
    return { rest, release };
  }

  /**
   * Parse a product name from the list.
   *
   * :param name: The generic name as printed on the list.
   * :return: {components, form, release}. Each component is {base, saltForm, strength},
   *   with strength null when the name gives none.
   */
  static parseName(name) {
    let text = Text.fold(name);
    const slash = text.match(/\(\s*(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)+)\s*(mg|mcg|g|iu)?\s*\)/);
    let slashList = [];
    if (slash) {
      const unit = slash[2] || "mg";
      slashList = slash[1].split("/").map((part) => Quantity.canonical(Number.parseFloat(part), unit));
      text = text.replace(slash[0], " ");
    }
    return Parser.build(text, slashList);
  }

  /**
   * Parse what a visitor typed: the salt text and the strength text.
   *
   * :param salt: The salt or salts, such as "Aceclofenac + Paracetamol".
   * :param strength: The strengths in the same order, such as "100mg / 325mg", or "".
   * :return: The parsed query, as parseName returns, with form null when none was typed.
   */
  static parseQuery(salt, strength) {
    const strengths = Quantity.scan(Text.fold(strength)).map((quantity) => quantity.key);
    return Parser.build(Text.fold(salt), strengths);
  }

  /**
   * Build components from folded text.
   *
   * :param text: Folded text.
   * :param extraStrengths: Strengths to hand out, in order, to components with none of their own.
   * :return: {components, form, release}.
   */
  static build(text, extraStrengths) {
    const { rest, release } = Parser.takeRelease(text);
    const quantities = Quantity.scan(rest);
    let marked = "";
    let cursor = 0;
    quantities.forEach((quantity, index) => {
      marked += `${rest.slice(cursor, quantity.index)} \u0001${index}\u0001 `;
      cursor = quantity.index + quantity.length;
    });
    marked += rest.slice(cursor);
    let form = null;
    const segments = marked.split(/,|\+|&|\band\b|\bwith\b/);
    const components = [];
    for (const segment of segments) {
      const held = [];
      const words = [];
      for (const token of segment.replace(/[()[\]./:;'"-]/g, " ").split(/\s+/)) {
        const quantity = token.match(/^\u0001(\d+)\u0001$/);
        if (quantity) {
          held.push(quantities[Number(quantity[1])]);
        } else if (Text.FORMS.has(token)) {
          form = form || Text.FORMS.get(token);
        } else if (token && !Text.NOISE.has(token) && !/^\d+$/.test(token)) {
          words.push(Text.SALT_ALIASES.get(token) || token);
        }
      }
      if (words.length === 0) {
        continue;
      }
      const saltForms = words.filter((word) => Text.SALT_FORMS.has(word));
      const baseWords = words.filter((word) => !Text.SALT_FORMS.has(word));
      components.push({
        base: (baseWords.length ? baseWords : words).join(" "),
        saltForm: baseWords.length ? saltForms.join(" ") : "",
        strength: Parser.strengthOf(held),
      });
    }
    let next = 0;
    for (const component of components) {
      if (component.strength === null && next < extraStrengths.length) {
        component.strength = extraStrengths[next];
        next += 1;
      }
    }
    return { components, form, release };
  }

  /**
   * Choose the strength text of one salt from the quantities found next to it.
   *
   * :param held: The quantities in the salt's segment.
   * :return: The canonical strength, or null when there is none.
   */
  static strengthOf(held) {
    if (held.length === 0) {
      return null;
    }
    const first = held[0];
    if (held.length === 2 && !first.key.includes("/") && held[1].unit === "ml" && first.unit !== "ml") {
      return `${first.key}/${held[1].key}`;
    }
    return first.key;
  }
}

/**
 * Rupee arithmetic in whole paise, so no float rounding reaches the page.
 */
export class Pricing {
  /**
   * Convert a rupee amount to whole paise.
   *
   * :param rupees: A number of rupees.
   * :return: Paise, rounded to the nearest whole paisa.
   */
  static paise(rupees) {
    return Math.round(rupees * 100);
  }

  /**
   * Compare the price on the strip with the official MRP.
   *
   * :param typed: The strip price in rupees.
   * :param official: The official MRP in rupees.
   * :return: {typed, official, gap, percent}: gap is typed minus official in rupees (positive
   *   when the strip costs more), percent is the gap as a share of the typed price, to one
   *   decimal.
   */
  static gap(typed, official) {
    const typedPaise = Pricing.paise(typed);
    const officialPaise = Pricing.paise(official);
    const gapPaise = typedPaise - officialPaise;
    return {
      typed: typedPaise / 100,
      official: officialPaise / 100,
      gap: gapPaise / 100,
      percent: typedPaise > 0 ? Math.round((gapPaise / typedPaise) * 1000) / 10 : 0,
    };
  }

  /**
   * Work out a month's cost from the pack price and the units taken a month.
   *
   * :param price: The pack price in rupees.
   * :param packCount: The units in the pack.
   * :param perMonth: The units taken in a month.
   * :return: The cost of a month in rupees, to the paisa.
   */
  static month(price, packCount, perMonth) {
    return Math.round((Pricing.paise(price) * perMonth) / packCount) / 100;
  }
}

/**
 * Looks up strips in a snapshot of the official list.
 */
export class Matcher {
  /**
   * Index a snapshot.
   *
   * :param snapshot: An object with rows (code, name, pack, mrp, group), capturedAt, source and sha256.
   */
  constructor(snapshot) {
    this.snapshot = snapshot;
    this.entries = snapshot.rows.map((row) => ({ row, parsed: Parser.parseName(row.name), packKey: Pack.key(row.pack) }));
  }

  /**
   * Describe the list, for the date line shown with every answer.
   *
   * :return: {capturedAt, source, sha256, count, priced}.
   */
  info() {
    return {
      capturedAt: this.snapshot.capturedAt,
      source: this.snapshot.source,
      sha256: this.snapshot.sha256,
      count: this.snapshot.rows.length,
      priced: this.snapshot.rows.filter((row) => row.mrp !== null).length,
    };
  }

  /**
   * Find the row for a strip.
   *
   * :param input: {salt, strength, pack, price, perMonth}. salt is required. price is the strip
   *   price in rupees, perMonth the units taken a month. Both are optional.
   * :return: {status, list, query, rows, related, row, gap, month, notes, noteCodes, suggestions}. status is one of
   *   exact, no_price, choose, pack_missing, strength_missing, variant_only, miss, invalid.
   */
  lookup(input) {
    const base = { list: this.info(), rows: [], related: [], row: null, gap: null, month: null, notes: [], noteCodes: [], suggestions: [] };
    const salt = String(input.salt ?? "").trim();
    if (!salt) {
      return { ...base, status: "invalid", reasonCode: "salt_required", reason: "Type the salt printed on the strip." };
    }
    const price = Matcher.amount(input.price);
    if (price === "bad") {
      return { ...base, status: "invalid", reasonCode: "price_bad", reason: "The strip price must be a number of rupees." };
    }
    const perMonth = Matcher.amount(input.perMonth);
    if (perMonth === "bad" || perMonth === 0) {
      return { ...base, status: "invalid", reasonCode: "per_month_bad", reason: "Units a month must be a number above zero." };
    }
    const query = Parser.parseQuery(salt, String(input.strength ?? ""));
    if (query.components.length === 0) {
      return { ...base, status: "invalid", reasonCode: "salt_required", reason: "Type the salt printed on the strip." };
    }
    const strengthsTyped = query.components.filter((component) => component.strength !== null).length;
    if (strengthsTyped > 0 && strengthsTyped !== query.components.length) {
      return { ...base, status: "invalid", reasonCode: "strength_count", reasonArgs: { n: query.components.length }, reason: `The strip has ${query.components.length} salts. Type one strength for each, in the same order.` };
    }
    const packKey = Pack.key(input.pack);
    const packTyped = String(input.pack ?? "").trim() !== "";
    const echo = { salt, strength: String(input.strength ?? "").trim(), pack: String(input.pack ?? "").trim(), price, perMonth };
    const result = { ...base, query: echo };

    const bySalt = this.entries.filter((entry) => Matcher.sameSalts(query, entry.parsed));
    if (bySalt.length === 0) {
      return { ...result, status: "miss", suggestions: this.suggest(query) };
    }
    const byStrength = strengthsTyped === 0 ? bySalt : bySalt.filter((entry) => Matcher.sameStrengths(query, entry.parsed));
    if (byStrength.length === 0) {
      return { ...result, status: "strength_missing", rows: Matcher.toRows(bySalt) };
    }
    let narrowed = byStrength.filter((entry) => entry.parsed.release === query.release);
    if (query.form) {
      narrowed = narrowed.filter((entry) => !entry.parsed.form || entry.parsed.form === query.form);
    }
    if (narrowed.length === 0) {
      return { ...result, status: "variant_only", rows: Matcher.toRows(byStrength) };
    }
    const related = byStrength.filter((entry) => !narrowed.includes(entry));
    result.related = Matcher.toRows(related);
    if (related.length > 0) {
      result.notes.push("The list also has this salt and strength in another release type or form. Check the strip.");
      result.noteCodes.push("other_release");
    }
    const complete = strengthsTyped > 0 && packTyped;
    const byPack = packTyped ? narrowed.filter((entry) => entry.packKey === packKey) : narrowed;
    if (packTyped && byPack.length === 0) {
      return { ...result, status: "pack_missing", rows: Matcher.toRows(narrowed) };
    }
    if (!complete || byPack.length > 1) {
      return { ...result, status: "choose", rows: Matcher.toRows(byPack) };
    }
    const row = byPack[0].row;
    const detail = { ...result, row, rows: [row] };
    if (row.mrp === null) {
      return { ...detail, status: "no_price" };
    }
    if (price !== null) {
      detail.gap = Pricing.gap(price, row.mrp);
    }
    const count = Pack.count(row.pack);
    if (perMonth !== null && count !== null) {
      detail.month = {
        perMonth,
        official: Pricing.month(row.mrp, count, perMonth),
        typed: price === null ? null : Pricing.month(price, count, perMonth),
      };
    } else if (perMonth !== null) {
      detail.notes.push("This pack is not counted in tablets or capsules, so a month's cost is not worked out.");
      detail.noteCodes.push("month_uncounted");
    }
    return { ...detail, status: "exact" };
  }

  /**
   * Read an optional number.
   *
   * :param value: A number, numeric text, or empty.
   * :return: The number, null when empty, or "bad" when it is not a non-negative number.
   */
  static amount(value) {
    if (value === undefined || value === null || String(value).trim() === "") {
      return null;
    }
    const number = Number(String(value).replace(/[\u20b9,\s]/g, "").replace(/^rs\.?/i, ""));
    return Number.isFinite(number) && number >= 0 ? number : "bad";
  }

  /**
   * Tell whether a query and a list row name the same salts, ignoring strength.
   *
   * :param query: The parsed query.
   * :param parsed: The parsed list name.
   * :return: True when every salt on one side has one on the other. A salt form such as
   *   "hydrochloride" may be missing on either side, but two different ones do not match.
   */
  static sameSalts(query, parsed) {
    if (query.components.length !== parsed.components.length) {
      return false;
    }
    const free = [...parsed.components];
    for (const wanted of query.components) {
      const at = free.findIndex((candidate) => candidate.base === wanted.base
        && (!candidate.saltForm || !wanted.saltForm || candidate.saltForm === wanted.saltForm));
      if (at === -1) {
        return false;
      }
      free.splice(at, 1);
    }
    return true;
  }

  /**
   * Tell whether the typed strengths equal the row's, salt by salt.
   *
   * :param query: The parsed query, with a strength on every component. A strength typed without
   *   a unit counts as milligrams.
   * :param parsed: The parsed list name.
   * :return: True when each typed salt has the same strength in the row.
   */
  static sameStrengths(query, parsed) {
    const free = [...parsed.components];
    for (const wanted of query.components) {
      const at = free.findIndex((candidate) => candidate.base === wanted.base
        && (!candidate.saltForm || !wanted.saltForm || candidate.saltForm === wanted.saltForm)
        && Matcher.sameStrength(wanted.strength, candidate.strength));
      if (at === -1) {
        return false;
      }
      free.splice(at, 1);
    }
    return true;
  }

  /**
   * Compare two canonical strengths. A number typed without a unit counts as milligrams,
   * and also matches a list strength that has no unit.
   *
   * :param typed: The typed strength key.
   * :param listed: The list row's strength key.
   * :return: True when they are the same strength.
   */
  static sameStrength(typed, listed) {
    return typed === listed || (/^[\d.]+$/.test(typed) && listed === `${typed}mg`);
  }

  /**
   * Copy the rows of some entries, in list order.
   *
   * :param entries: Index entries.
   * :return: The rows.
   */
  static toRows(entries) {
    return entries.map((entry) => entry.row);
  }

  /**
   * Find names on the list that look like what was typed, for a miss.
   *
   * :param query: The parsed query.
   * :return: Up to eight list names with their packs, never used as a match.
   */
  suggest(query) {
    const first = query.components[0].base.split(" ")[0];
    if (first.length < 3) {
      return [];
    }
    const limit = first.length >= 8 ? 2 : 1;
    const seen = new Set();
    const found = [];
    for (const entry of this.entries) {
      const close = entry.parsed.components.some((component) => component.base.split(" ").some((word) => word === first
        || (word.length >= 4 && first.length >= 4 && (word.startsWith(first) || first.startsWith(word)))
        || (first.length >= 5 && Text.distance(word, first) <= limit)));
      if (close && !seen.has(entry.row.name)) {
        seen.add(entry.row.name);
        found.push(entry.row);
      }
      if (found.length === 8) {
        break;
      }
    }
    return found;
  }

  /**
   * Find the row with a drug code and say how a strip for it would be typed.
   *
   * :param code: The drug code.
   * :return: {row, salt, strength, pack} where salt, strength and pack are the text that
   *   finds this row again with lookup(), or null when no row has the code.
   */
  describe(code) {
    const entry = this.entries.find((candidate) => candidate.row.code === Number(code));
    if (!entry) {
      return null;
    }
    const { components, release } = entry.parsed;
    const words = (text) => text.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    const suffix = { modified: " SR", gastro: " EC", none: "" }[release];
    return {
      row: entry.row,
      salt: `${components.map((part) => words(`${part.base} ${part.saltForm}`.trim())).join(" + ")}${suffix}`,
      strength: components.every((part) => part.strength) ? components.map((part) => part.strength).join(" + ") : "",
      pack: entry.row.pack,
    };
  }

  /**
   * Search the list by words, for a browsing page.
   *
   * :param text: Words to find in a name, a drug code or a group.
   * :param limit: The most rows to return.
   * :return: Matching rows, in list order.
   */
  search(text, limit = 50) {
    const words = Text.fold(text).split(" ").filter(Boolean);
    if (words.length === 0) {
      return [];
    }
    const found = [];
    for (const { row } of this.entries) {
      const haystack = `${row.code} ${Text.fold(row.name)} ${Text.fold(row.group)}`;
      if (words.every((word) => haystack.includes(word))) {
        found.push(row);
        if (found.length === limit) {
          break;
        }
      }
    }
    return found;
  }
}

export { Pack };
