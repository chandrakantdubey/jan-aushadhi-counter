// Asks the price-list site, on its own origin, for the same row. The page calls this only
// after the visitor agrees in its dialog. The call goes through the partner's action
// bridge, so the partner's own code answers and nothing runs on this origin for it.
import { ActionBridgeClient } from "../runtime/action-transport.js";

/**
 * Talks to the price-list site's bridge and compares its answer with this counter's.
 */
export class PartnerClient {
  static ACTION = "lookup_row";

  /**
   * Read the partner's origin from this site's manifest.
   *
   * :param manifest: The parsed agent-manifest.json.
   * :return: The first allowed peer origin, or null when the site names none.
   */
  static originFrom(manifest) {
    return Array.isArray(manifest.allowed_peers) && manifest.allowed_peers.length > 0 ? manifest.allowed_peers[0] : null;
  }

  /**
   * The words the consent dialog shows for a lookup. The strip price is never part of it.
   *
   * :param query: The counter's query: salt, strength and pack as typed.
   * :return: A request text of at most 140 characters.
   */
  static requestText(query) {
    const parts = [query.salt, query.strength, query.pack ? `pack ${query.pack}` : ""].filter(Boolean);
    return `Official MRP row for ${parts.join(", ")}`.slice(0, 140);
  }

  /**
   * Ask the partner for the row.
   *
   * :param origin: The partner's origin.
   * :param query: {salt, strength, pack}.
   * :param client: Optional bridge client, for tests.
   * :return: A promise of the partner's answer: {status, row, list}.
   * :raises Error: When the partner's bridge does not connect or answer.
   */
  static async lookupRow(origin, query, client = new ActionBridgeClient(`${origin}/bridge/action-bridge.html`, "Price list")) {
    try {
      await client.connect();
      const answer = await client.request("execute", {
        name: PartnerClient.ACTION,
        args: { salt: query.salt, strength: query.strength, pack: query.pack },
        requestId: `counter-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        slyData: {},
      });
      return answer;
    } finally {
      client.dispose();
    }
  }

  /**
   * Compare the partner's answer with the counter's own.
   *
   * :param own: The counter's matcher result.
   * :param theirs: The partner's answer.
   * :return: {status, listSame, theirs}: status is "agreed" when both found the same row at
   *   the same MRP, otherwise "differs".
   */
  static compare(own, theirs) {
    const sameRow = Boolean(theirs?.row) && theirs.row.code === own.row.code && theirs.row.mrp === own.row.mrp;
    return {
      status: sameRow ? "agreed" : "differs",
      listSame: theirs?.list?.sha256 === own.list.sha256,
      theirs: {
        status: theirs?.status ?? "unknown",
        row: theirs?.row ?? null,
        capturedAt: theirs?.list?.capturedAt ?? null,
        sha256: theirs?.list?.sha256 ?? null,
      },
    };
  }
}
