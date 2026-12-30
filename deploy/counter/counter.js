// Starts the counter in the browser. The page logic lives in js/counter-page.js. The agent's
// actions (site-actions.js) and site.js import App from here, by this one URL, so they share
// the same page object.
import { BrandIndex } from "./js/brands.js";
import { CounterPage } from "./js/counter-page.js";
import { CounterView } from "./js/counter-view.js";
import { I18n } from "./js/i18n.js";
import { Links } from "./js/links.js";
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
   * The runtime's engine, set by site.js once the assistant has booted. The photo reader uses
   * it for the visitor's key and model.
   */
  static engine = null;

  static manifest = null;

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
    const i18n = new I18n(App.browserStorage(), navigator.languages);
    const view = new CounterView(document, App.page, i18n, { engine: () => App.engine, manifest: () => App.manifest });
    view.mount();
    try {
      const [snapshot, manifest, brandIndex] = await Promise.all([
        fetch(new URL("./data/snapshot.json", import.meta.url)).then(App.json),
        fetch(new URL("./agent-manifest.json", import.meta.url)).then(App.json),
        fetch(new URL("./data/brands/index.json", import.meta.url)).then(App.json).catch(() => null),
      ]);
      if (!(await Snapshot.verify(snapshot))) {
        throw new Error("The list file does not match its recorded SHA-256.");
      }
      App.manifest = manifest;
      view.partnerOrigin = PartnerClient.originFrom(manifest);
      if (brandIndex) {
        App.page.brands = new BrandIndex(App.loadShard, brandIndex, App.sha256);
      }
      App.page.load(snapshot);
      App.openLink(view);
      App.installPrompt(view);
      App.registerWorker();
    } catch (error) {
      console.error("The official list could not be loaded", error);
      document.getElementById("list-line").textContent = i18n.t("list.failed");
      document.getElementById("find").disabled = true;
      document.getElementById("sample").disabled = true;
      throw error;
    }
  }

  /**
   * Act on a share link in the address: a lookup runs, a shared list is shown.
   *
   * :param view: The CounterView.
   */
  static openLink(view) {
    const link = Links.decode(location.hash);
    if (link?.kind === "query") {
      App.page.lookup(link.query);
    } else if (link?.kind === "list") {
      view.showShared(link.items);
    }
  }

  static async loadShard(key) {
    const response = await fetch(new URL(`./data/brands/${key}.json`, import.meta.url));
    if (!response.ok) {
      throw new Error(`The brand file ${key} answered ${response.status}.`);
    }
    return response.text();
  }

  static async sha256(text) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  /**
   * Show the install button when the browser offers to install the page as an app.
   *
   * :param view: The CounterView.
   */
  static installPrompt(view) {
    let offer = null;
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      offer = event;
      document.getElementById("install").hidden = false;
    });
    document.getElementById("install").addEventListener("click", async () => {
      document.getElementById("install").hidden = true;
      await offer?.prompt();
      offer = null;
    });
  }

  /**
   * Register the service worker, so the page opens with no network after the first visit.
   */
  static registerWorker() {
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register(new URL("./sw.js", import.meta.url)).catch((error) => console.warn("No service worker", error));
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
