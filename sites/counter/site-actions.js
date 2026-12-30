// Registers the counter's operations with the agent runtime. agent-manifest.json loads this
// module through "actions.module". Each action wraps a function of the page object, so the
// form and the assistant share one set of rules.
import { App } from "./counter.js";

/**
 * Describes the counter's operations as actions the agents can call.
 */
class CounterActions {
  /**
   * Register every action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(CounterActions.readStateAction());
    actions.register(CounterActions.findBrandAction());
    actions.register(CounterActions.findPriceAction());
    actions.register(CounterActions.saveRowAction());
    actions.register(CounterActions.clearSavedRowsAction());
  }

  /**
   * Wait until the list has loaded, when a browser is loading it.
   *
   * :return: A promise that settles when the page can answer.
   */
  static async listLoaded() {
    await App.ready;
  }

  static readStateAction() {
    return {
      name: "get_counter_state",
      description: "Read what the counter shows: the official list's capture date and size, the strip form, the current answer, the rows saved in this browser with their version, and the link to the price-list site. Changes nothing. Call it before answering about what is on screen or saved, and again in each turn that needs it: the visitor can also use the form.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: CounterActions.readState,
    };
  }

  static async readState() {
    await CounterActions.listLoaded();
    const link = typeof document === "undefined" ? null : document.getElementById("pricelist-link")?.href ?? null;
    return { ...App.page.getState(), links: { price_list_site: link } };
  }

  static findBrandAction() {
    return {
      name: "find_brand",
      description: "Find the salts, strengths and pack of a brand name in a public brand dataset. Pass the brand as the visitor gave it. Returns up to 12 brands whose name starts with it, each with salt, strength, pack and flags. The dataset can be wrong or old: say so, and ask the visitor to check the salt on their strip. To look the price up, pass a result's salt, strength and pack unchanged to website_find_price. Never use a brand's price, and never guess a salt from a brand name yourself. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["name"],
        properties: {
          name: { type: "string", minLength: 2, maxLength: 80, description: "The brand name, or its first letters, such as Augmentin." },
        },
      },
      execute: CounterActions.findBrand,
    };
  }

  static async findBrand(args) {
    await CounterActions.listLoaded();
    return App.page.searchBrands(args.name);
  }

  static findPriceAction() {
    return {
      name: "find_price",
      description: "Look up a medicine strip on the official Jan Aushadhi list and show the answer on the counter. Pass the salt or salts, strength, pack and price exactly as the visitor gave or pasted them from the strip. Never fill in a value the visitor did not give: leave it out. Code matches salt, strength and pack and works out the rupee gap, so quote only numbers in the result. Returns a status: exact, no_price, choose, pack_missing, strength_missing, variant_only, miss, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["salt"],
        properties: {
          salt: { type: "string", minLength: 1, maxLength: 200, description: "The salt or salts printed on the strip, such as Aceclofenac + Paracetamol. Not a brand name." },
          strength: { type: "string", maxLength: 100, description: "The strength of each salt in the same order, such as 100mg + 325mg. Leave out if the visitor gave none." },
          pack: { type: "string", maxLength: 60, description: "The pack, such as 10's, 15 g or 100 ml. Leave out if the visitor gave none." },
          price: { type: "number", minimum: 0, maximum: 1000000, description: "The price printed on the strip, in rupees. Leave out if the visitor gave none." },
          per_month: { type: "integer", minimum: 1, maximum: 100000, description: "How many tablets or capsules the visitor takes in a month. Leave out if the visitor gave none." },
        },
      },
      execute: CounterActions.findPrice,
    };
  }

  static async findPrice(args) {
    await CounterActions.listLoaded();
    return App.page.lookup({ salt: args.salt, strength: args.strength, pack: args.pack, price: args.price, perMonth: args.per_month });
  }

  static saveRowAction() {
    return {
      name: "save_row",
      description: "Save the single priced row now on the counter in this browser, with the strip price the visitor gave. Call it only when the visitor asks to save, after website_find_price returned status exact. The visitor can clear saved rows later. Returns the number saved, or ok false with a reason.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: CounterActions.saveRow,
    };
  }

  static async saveRow() {
    await CounterActions.listLoaded();
    return App.page.saveCurrent();
  }

  static clearSavedRowsAction() {
    return {
      name: "clear_saved_rows",
      description: "Delete every row saved in this browser. This cannot be undone. In the turn you call it, first call website_get_counter_state and pass how many saved rows it shows as expectedCount. The browser asks the visitor to confirm. Returns how many were cleared, or ok false with a reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedCount"],
        properties: {
          expectedCount: { type: "integer", minimum: 1, maximum: 100, description: "The number of saved rows in the latest website_get_counter_state result." },
        },
      },
      execute: CounterActions.clearSavedRows,
    };
  }

  static async clearSavedRows(args) {
    await CounterActions.listLoaded();
    return App.page.clearSaved(args.expectedCount);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = CounterActions.registerActions;
