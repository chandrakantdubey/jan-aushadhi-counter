// Starts the price-list site in the browser. The logic lives in js/list-page.js. site-actions.js
// imports App from here, by this one URL, so the page and the agent share one page object.
import { ListPage } from "./js/list-page.js";
import { ListView } from "./js/list-view.js";
import { Snapshot } from "./js/snapshot.js";

/**
 * Owns the loaded list and starts the view when a browser loads the page.
 */
export class App {
  /**
   * The ListPage, set once the list has loaded.
   */
  static page = null;

  /**
   * A promise that settles when the list has loaded. Undefined outside a browser.
   */
  static ready = undefined;

  /**
   * Load the pinned list, check its hash, and draw the page.
   *
   * :return: A promise that resolves once the page answers.
   */
  static async start() {
    const view = new ListView(document);
    try {
      const response = await fetch(new URL("./data/snapshot.json", import.meta.url));
      if (!response.ok) {
        throw new Error(`The list file answered ${response.status}.`);
      }
      const snapshot = await response.json();
      if (!(await Snapshot.verify(snapshot))) {
        throw new Error("The list file does not match its recorded SHA-256.");
      }
      App.page = new ListPage(snapshot);
      view.mount(App.page);
    } catch (error) {
      console.error("The official list could not be loaded", error);
      view.fail("The official list could not be loaded or failed its hash check. Reload the page to try again.");
      throw error;
    }
  }

  /**
   * The loaded page, once ready.
   *
   * :return: A promise of the ListPage.
   */
  static async list() {
    await App.ready;
    if (!App.page) {
      throw new Error("The official list has not loaded.");
    }
    return App.page;
  }
}

if (typeof window !== "undefined") {
  App.ready = App.start();
  App.ready.catch(() => {});
}
