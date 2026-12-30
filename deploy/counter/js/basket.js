// The visitor's list of medicines and what it costs in a month. Arithmetic is in whole paise.
import { Pack, Pricing } from "./matcher.js";

/**
 * Builds list entries and adds up a month and a year.
 */
export class Basket {
  /**
   * Make an entry from an exact answer.
   *
   * :param result: A matcher result with status "exact".
   * :return: {code, name, pack, mrp, typed, perMonth, count, listDate}.
   */
  static entry(result) {
    return {
      code: result.row.code,
      name: result.row.name,
      pack: result.row.pack,
      mrp: result.row.mrp,
      typed: result.query.price,
      perMonth: result.query.perMonth,
      count: Pack.count(result.row.pack),
      listDate: result.list.capturedAt,
    };
  }

  /**
   * Tell whether an entry has what a monthly figure needs: a counted pack, a strip price and
   * a monthly count.
   *
   * :param entry: A list entry.
   * :return: True when the entry counts in the totals.
   */
  static counts(entry) {
    return entry.count !== null && entry.typed !== null && entry.perMonth !== null;
  }

  /**
   * Add up a month and a year.
   *
   * :param entries: List entries.
   * :return: {official, typed, month, year, counted, left}: rupees for a month at the official
   *   MRP and at the strip prices, the difference for a month and for twelve months, how many
   *   entries are in the sums and how many are left out.
   */
  static totals(entries) {
    let official = 0;
    let typed = 0;
    let counted = 0;
    for (const entry of entries) {
      if (Basket.counts(entry)) {
        official += Pricing.paise(Pricing.month(entry.mrp, entry.count, entry.perMonth));
        typed += Pricing.paise(Pricing.month(entry.typed, entry.count, entry.perMonth));
        counted += 1;
      }
    }
    return {
      official: official / 100,
      typed: typed / 100,
      month: (typed - official) / 100,
      year: ((typed - official) * 12) / 100,
      counted,
      left: entries.length - counted,
    };
  }
}
