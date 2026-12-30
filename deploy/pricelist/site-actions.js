// Registers the price-list site's operations with the agent runtime. They wrap the same page
// functions the page uses and the same names the bridge shares with other sites.
import { App } from "./pricelist.js";

/**
 * Describes the list's reads as actions the agents can call.
 */
class ListActions {
  /**
   * Register every action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(ListActions.listInfoAction());
    actions.register(ListActions.searchAction());
    actions.register(ListActions.lookupRowAction());
  }

  static listInfoAction() {
    return {
      name: "get_list_info",
      description: "Read the dated official list this site publishes: capture date, source, number of rows, how many have an MRP, the SHA-256 of the rows and the product groups. Changes nothing. Call it before stating a list date or hash.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => (await App.list()).info(),
    };
  }

  static searchAction() {
    return {
      name: "search_list",
      description: "Search the official list by words in the generic name, the drug code or the group. Returns up to 50 rows with drug code, name, pack, MRP and group, plus the list date and hash. A row with MRP null has no price on the list yet. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 1, maxLength: 100, description: "Words to find, such as a salt, a drug code or a group." },
          limit: { type: "integer", minimum: 1, maximum: 50, description: "The most rows to return. Default 20." },
        },
      },
      execute: async (args) => (await App.list()).search(args.query, args.limit),
    };
  }

  static lookupRowAction() {
    return {
      name: "lookup_row",
      description: "Find the official row for a medicine by salt, strength and pack. Returns status exact, no_price, choose, pack_missing, strength_missing, variant_only or miss, the row or rows, the list date and the hash. Never put a price from a visitor's strip in the request. Changes nothing.",
      effect: "read",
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
      execute: async (args) => (await App.list()).lookupRow(args),
    };
  }
}

export const registerActions = ListActions.registerActions;
