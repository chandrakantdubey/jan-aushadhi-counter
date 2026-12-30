// The actions this site shares with other agent sites, through its action bridge. The bridge
// loads this file in a hidden frame on this site's origin. The list is public, so every read
// is open to every site. Nothing here can see a visitor's page, and there are no writes.
import { ListPage } from "../js/list-page.js";

/**
 * Shares the list's reads with partner sites.
 */
class BridgeActions {
  static EVERY_SITE = ["*"];

  static page = null;

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.listInfoAction());
    actions.register(BridgeActions.searchAction());
    actions.register(BridgeActions.lookupRowAction());
  }

  /**
   * Load the snapshot once, from this site.
   *
   * :return: A promise of the ListPage.
   */
  static async list() {
    if (!BridgeActions.page) {
      const response = await fetch(new URL("../data/snapshot.json", import.meta.url));
      if (!response.ok) {
        throw new Error(`The list file answered ${response.status}.`);
      }
      BridgeActions.page = new ListPage(await response.json());
    }
    return BridgeActions.page;
  }

  static listInfoAction() {
    return {
      name: "get_list_info",
      description: "Read the dated official list this site publishes: capture date, source, number of rows, how many have an MRP, the SHA-256 of the rows and the product groups. Changes nothing. Call it before stating a list date or hash.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => (await BridgeActions.list()).info(),
    };
  }

  static searchAction() {
    return {
      name: "search_list",
      description: "Search the official list by words in the generic name, the drug code or the group. Returns up to 50 rows with drug code, name, pack, MRP and group, plus the list date and hash. A row with MRP null has no price on the list yet. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 1, maxLength: 100, description: "Words to find, such as a salt, a drug code or a group." },
          limit: { type: "integer", minimum: 1, maximum: 50, description: "The most rows to return. Default 20." },
        },
      },
      execute: async (args) => (await BridgeActions.list()).search(args.query, args.limit),
    };
  }

  static lookupRowAction() {
    return {
      name: "lookup_row",
      description: "Find the official row for a medicine by salt, strength and pack. Returns status exact, no_price, choose, pack_missing, strength_missing, variant_only or miss, the row or rows, the list date and the hash. Never put a price from a visitor's strip in the request. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["salt"],
        properties: {
          salt: { type: "string", minLength: 1, maxLength: 200, description: "The salt or salts, such as Aceclofenac + Paracetamol." },
          strength: { type: "string", maxLength: 100, description: "The strength of each salt in the same order, such as 100mg + 325mg." },
          pack: { type: "string", maxLength: 60, description: "The pack, such as 10's, 15 g or 100 ml." },
        },
      },
      execute: async (args) => (await BridgeActions.list()).lookupRow(args),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
