// Starts the counter in the browser. The page logic lives in js/counter-page.js. The agent's
// actions (site-actions.js) and site.js import App from here, by this one URL, so they share
// the same page object.
import { CounterPage } from "./js/counter-page.js";
import { CounterView } from "./js/counter-view.js";
import { PartnerClient } from "./js/partner.js";
import { Snapshot } from "./js/snapshot.js";

/**
 * Owns the one CounterPage and starts the view when a browser loads the page.
 */
export class App {
  static page = new CounterPage(App.browserStorage());

  /**
   * A promise that settles when the list has loaded. Undefined outside a browser.
   */
  static ready = undefined;

  /**
   * The browser's local storage, or null when it is blocked or there is no browser.
   *
   * :return: A Storage object or null.
   */
  static browserStorage() {
    try {
      return typeof localStorage === "undefined" ? null : localStorage;
    } catch {
      return null;
    }
  }

  /**
   * Load the pinned list, check its hash, and draw the page.
   *
   * :return: A promise that resolves once the page answers lookups.
   */
  static async start() {
    const view = new CounterView(document, App.page);
    view.mount();
    try {
      const [snapshot, manifest] = await Promise.all([
        fetch(new URL("./data/snapshot.json", import.meta.url)).then(App.json),
        fetch(new URL("./agent-manifest.json", import.meta.url)).then(App.json),
      ]);
      if (!(await Snapshot.verify(snapshot))) {
        throw new Error("The list file does not match its recorded SHA-256.");
      }
      view.partnerOrigin = PartnerClient.originFrom(manifest);
      App.page.load(snapshot);
    } catch (error) {
      console.error("The official list could not be loaded", error);
      document.getElementById("list-line").textContent = "The official list could not be loaded or failed its hash check, so the counter will not answer. Reload the page to try again.";
      document.getElementById("find").disabled = true;
      document.getElementById("sample").disabled = true;
      throw error;
    }
  }

  static json(response) {
    if (!response.ok) {
      throw new Error(`${response.url} answered ${response.status}.`);
    }
    return response.json();
  }
}

if (typeof window !== "undefined") {
  App.ready = App.start();
  App.ready.catch(() => {});
}
