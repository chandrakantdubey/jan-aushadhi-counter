// Drives both built sites in headless Chromium the way a visitor would, with no AI key.
//
// Usage: node scripts/e2e.mjs [--chrome chromium-browser]
// Needs `npm run build:local` and `npm run serve` running (ports 8080 and 8081).
import assert from "node:assert/strict";
import { sleep, withChrome } from "./lib/cdp.mjs";

const COUNTER = "http://127.0.0.1:8080/";
const PRICELIST = "http://localhost:8081/";

/**
 * One browser tab with helpers to read and drive the page.
 */
class Tab {
  constructor(cdp) {
    this.cdp = cdp;
    this.requests = [];
    this.errors = [];
  }

  async open(url) {
    await this.cdp.send("Page.enable");
    await this.cdp.send("Runtime.enable");
    await this.cdp.send("Network.enable");
    this.cdp.socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.method === "Network.requestWillBeSent") {
        this.requests.push(message.params.request.url);
      }
      if (message.method === "Runtime.exceptionThrown") {
        this.errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      }
    });
    await this.cdp.send("Page.navigate", { url });
  }

  eval(expression) {
    return this.cdp.evaluate(expression);
  }

  text(selector) {
    return this.eval(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? null`);
  }

  async waitFor(expression, what, timeout = 20000) {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await this.eval(expression).catch(() => false)) {
        return;
      }
      await sleep(100);
    }
    const where = await this.eval(`location.href + " | hidden=" + document.getElementById("shared")?.hidden + " | " + document.readyState`).catch((error) => String(error));
    throw new Error(`Timed out waiting for ${what}. Page: ${where}. Errors: ${JSON.stringify(this.errors)}`);
  }

  async fill(values) {
    for (const [id, value] of Object.entries(values)) {
      await this.eval(`(() => { const input = document.getElementById(${JSON.stringify(id)}); input.value = ${JSON.stringify(value)}; })()`);
    }
  }

  click(selector) {
    return this.eval(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }

  async submitStrip(values) {
    await this.fill(values);
    await this.eval(`document.getElementById("strip-form").requestSubmit()`);
  }
}

const results = [];

async function step(name, work) {
  try {
    await work();
    results.push([name, true]);
    console.log(`ok   ${name}`);
  } catch (error) {
    results.push([name, false]);
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const chrome = args.includes("--chrome") ? args[args.indexOf("--chrome") + 1] : "chromium-browser";

  await withChrome(chrome, async (cdp) => {
    const tab = new Tab(cdp);
    await tab.open(COUNTER);
    await tab.waitFor(`document.getElementById("list-line")?.textContent.includes("captured")`, "the list to load");

    await step("the counter loads the list and shows its date on screen", async () => {
      assert.match(await tab.text("#list-line"), /captured on 30 Dec 2026\. It has 2453 rows, 2100 with an MRP/);
      assert.match(await tab.text("#result"), /Nothing has been looked up yet/);
    });

    await step("the sample strip is labelled as a sample and shows the official Rs 10.32 row", async () => {
      await tab.click("#sample");
      const text = await tab.text("#result");
      assert.match(text, /Sample strip\. The price on it is made up/);
      assert.match(text, /₹10\.32/);
      assert.match(text, /Aceclofenac 100mg and Paracetamol 325mg Tablets/);
      assert.match(text, /₹3\.68 above the official MRP \(26\.3% of the strip price\)/);
      assert.match(text, /₹61\.92 at the official MRP, ₹84\.00 at the strip price/);
    });

    await step("a typed strip is matched and the answer takes focus", async () => {
      await tab.submitStrip({ salt: "Metformin Hydrochloride", strength: "500 mg", pack: "10", price: "9.50", "per-month": "" });
      const text = await tab.text("#result");
      assert.match(text, /₹6\.81/);
      assert.match(text, /₹2\.69 above/);
      assert.equal(await tab.eval(`document.activeElement.id`), "result");
    });

    await step("several packs stay on screen until one is picked", async () => {
      await tab.submitStrip({ salt: "Tolvaptan", strength: "15mg", pack: "", price: "", "per-month": "" });
      const text = await tab.text("#result");
      assert.match(text, /Pick the row that matches your strip/);
      assert.match(text, /10's/);
      assert.match(text, /4's/);
      await tab.eval(`[...document.querySelectorAll("#result button")].find((b) => b.getAttribute("aria-label").includes("4's")).click()`);
      assert.match(await tab.text("#result"), /₹80\.00/);
      assert.equal(await tab.eval(`document.getElementById("pack").value`), "4's");
    });

    await step("a pack, a strength, a salt, a zero-MRP row and bad input each get their own screen", async () => {
      await tab.submitStrip({ salt: "Tolvaptan", strength: "15mg", pack: "30's", price: "", "per-month": "" });
      assert.match(await tab.text("#result"), /This pack is not on the list/);
      await tab.submitStrip({ salt: "Atorvastatin", strength: "15mg", pack: "10's", price: "", "per-month": "" });
      assert.match(await tab.text("#result"), /This strength is not on the list/);
      await tab.submitStrip({ salt: "Atorvastin", strength: "10mg", pack: "10's", price: "", "per-month": "" });
      const miss = await tab.text("#result");
      assert.match(miss, /This salt is not on the list/);
      assert.match(miss, /Atorvastatin Tablets IP 10mg/);
      await tab.submitStrip({ salt: "Evogliptin and Metformin Hydrochloride SR", strength: "5mg 500mg", pack: "10's", price: "100", "per-month": "" });
      assert.match(await tab.text("#result"), /On the list, with no MRP yet/);
      await tab.submitStrip({ salt: "Amlodipine", strength: "5mg", pack: "10", price: "abc", "per-month": "" });
      assert.match(await tab.text("#result"), /must be a number of rupees/);
      await tab.submitStrip({ salt: "", strength: "", pack: "", price: "", "per-month": "" });
      assert.match(await tab.text("#result"), /salt printed on the strip/);
    });

    await step("saving a row keeps it in this browser, and clearing asks first", async () => {
      await tab.click("#sample");
      await tab.eval(`[...document.querySelectorAll("#result button")].find((b) => b.textContent === "Save to my medicines").click()`);
      assert.match(await tab.text("#saved-list"), /Aceclofenac 100mg and Paracetamol 325mg Tablets/);
      assert.equal(await tab.eval(`document.getElementById("clear-saved").disabled`), false);
      await tab.click("#clear-saved");
      assert.equal(await tab.eval(`document.getElementById("clear-dialog").open`), true);
      assert.match(await tab.text("#clear-sentence"), /1 saved row will be deleted/);
      await tab.click("#clear-cancel");
      assert.match(await tab.text("#saved-list"), /Aceclofenac/);
      await tab.click("#clear-saved");
      await tab.click("#clear-confirm");
      await tab.waitFor(`document.getElementById("saved-list").innerText.includes("No medicines saved yet")`, "the saved list to empty");
    });

    await step("the price-list site is contacted only after the visitor agrees", async () => {
      await tab.click("#sample");
      assert.ok(await tab.eval(`!!document.getElementById("ask-partner")`));
      assert.equal(tab.requests.filter((url) => url.startsWith("http://localhost:8081")).length, 0, "no request to the partner before consent");
      await tab.click("#ask-partner");
      assert.equal(await tab.eval(`document.getElementById("peer-dialog").open`), true);
      assert.match(await tab.text("#peer-site"), /localhost:8081/);
      const sent = await tab.text("#peer-request");
      assert.match(sent, /Aceclofenac/);
      assert.ok(!sent.includes("14"), "the strip price is not in the request");
      assert.equal(tab.requests.filter((url) => url.startsWith("http://localhost:8081")).length, 0, "no request to the partner while the card is open");
      await tab.click("#peer-decline");
      await tab.waitFor(`document.getElementById("result").innerText.includes("You chose not to ask")`, "the declined note");
      assert.equal(tab.requests.filter((url) => url.startsWith("http://localhost:8081")).length, 0, "no request to the partner after declining");
    });

    await step("agreeing brings the same row from the second origin", async () => {
      await tab.click("#ask-partner");
      await tab.click("#peer-allow");
      await tab.waitFor(`document.getElementById("result").innerText.includes("found the same row and MRP")`, "the partner's answer", 30000);
      const text = await tab.text("#result");
      assert.match(text, /Code 1, 10's, ₹10\.32/);
      assert.match(text, /the hashes match/);
      assert.ok(tab.requests.some((url) => url.startsWith("http://localhost:8081/bridge/action-bridge.html")));
    });

    await step("a brand name fills the form from the brand index, and the visitor still presses Find", async () => {
      await tab.click("#reset");
      await tab.click("#open-brand");
      assert.equal(await tab.eval(`document.getElementById("brand-panel").hidden`), false);
      await tab.fill({ brand: "Augmentin 625" });
      await tab.eval(`document.getElementById("brand").dispatchEvent(new Event("input"))`);
      await tab.waitFor(`document.querySelectorAll("#brand-list li").length > 0`, "brand suggestions");
      assert.match(await tab.text("#brand-list"), /Augmentin 625 Duo Tablet/);
      await tab.eval(`document.querySelector("#brand-list li").click()`);
      assert.equal(await tab.eval(`document.getElementById("salt").value`), "Amoxycillin + Clavulanic Acid");
      assert.equal(await tab.eval(`document.getElementById("strength").value`), "500mg + 125mg");
      assert.match(await tab.text("#fill-banner"), /Check every field against your strip/);
      assert.match(await tab.text("#result"), /Nothing has been looked up yet/);
      assert.ok(tab.requests.some((url) => /\/data\/brands\/au\.json/.test(url)), "only the au file was fetched");
      assert.ok(!tab.requests.some((url) => /\/data\/brands\/ce\.json/.test(url)));
    });

    await step("the page switches to Hindi and Marathi and keeps the choice", async () => {
      await tab.eval(`(() => { const select = document.getElementById("lang"); select.value = "hi"; select.dispatchEvent(new Event("change")); })()`);
      assert.match(await tab.text("h1"), /क्या आपके हाथ की स्ट्रिप महँगी है/);
      assert.equal(await tab.eval(`document.documentElement.lang`), "hi");
      await tab.click("#sample");
      assert.match(await tab.text("#result"), /एक आधिकारिक पंक्ति मिली/);
      assert.match(await tab.text("#result"), /₹3\.68/);
      await tab.eval(`(() => { const select = document.getElementById("lang"); select.value = "mr"; select.dispatchEvent(new Event("change")); })()`);
      assert.match(await tab.text("#answer-heading"), /अधिकृत यादीचे उत्तर/);
      assert.equal(await tab.eval(`localStorage.getItem("janaushadhi.lang")`), "mr");
      await tab.eval(`(() => { const select = document.getElementById("lang"); select.value = "en"; select.dispatchEvent(new Event("change")); })()`);
    });

    await step("a result link and a shared list link open on their own, with nothing saved until added", async () => {
      await tab.eval(`localStorage.clear()`);
      await tab.cdp.send("Page.navigate", { url: "about:blank" });
      await sleep(300);
      await tab.cdp.send("Page.navigate", { url: COUNTER + "#salt=Tolvaptan&strength=15mg&pack=4%27s&price=100" });
      await tab.waitFor(`document.getElementById("result").innerText.includes("₹80.00")`, "the link's lookup");
      assert.match(await tab.text("#result"), /₹20\.00 above/);
      await tab.cdp.send("Page.navigate", { url: "about:blank" });
      await sleep(300);
      await tab.cdp.send("Page.navigate", { url: COUNTER + "#b=1:14:60,145:9.5:30,99998:1:1" });
      await tab.waitFor(`!document.getElementById("shared").hidden && document.querySelector("#shared-list table")`, "the shared list");
      const text = await tab.text("#shared");
      assert.match(text, /Aceclofenac 100mg and Paracetamol 325mg Tablets/);
      assert.match(text, /Metformin Hydrochloride Tablets IP 500mg/);
      assert.match(text, /1 rows in the link are not on this list/);
      assert.match(await tab.text("#saved-list"), /No medicines saved yet/);
      await tab.click("#shared-add");
      assert.match(await tab.text("#saved-list"), /Aceclofenac/);
      assert.match(await tab.text("#saved-totals"), /Difference over 12 months/);
      assert.equal(await tab.eval(`document.getElementById("shared").hidden`), true);
    });

    await step("the page is installable: manifest, icons and a service worker that takes control", async () => {
      assert.equal(await tab.eval(`fetch(document.querySelector('link[rel=manifest]').href).then((r) => r.json()).then((m) => m.icons.length === 2 && m.display === "standalone")`), true);
      await tab.waitFor(`navigator.serviceWorker.getRegistration().then((r) => !!r && !!r.active)`, "the service worker");
    });

    await step("a long answer never covers the chat's Send button", async () => {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await tab.submitStrip({ salt: "Metformin", strength: "", pack: "", price: "", "per-month": "" });
      for (const id of ["ns-send", "ns-input"]) {
        const hit = await tab.eval(`(() => { const el = document.getElementById("${id}"); el.scrollIntoView({ block: "center", behavior: "instant" }); const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return top === el || el.contains(top) ? "clear" : (top?.closest("section")?.id ?? top?.tagName); })()`);
        assert.equal(hit, "clear", `#${id} is covered by ${hit}`);
      }
    });

    await step("no horizontal scroll at phone width, and the page has no script errors", async () => {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await tab.submitStrip({ salt: "Metformin", strength: "", pack: "", price: "", "per-month": "" });
      await sleep(300);
      assert.equal(await tab.eval(`document.documentElement.scrollWidth <= window.innerWidth`), true);
      assert.deepEqual(tab.errors, []);
    });

    const second = new Tab(cdp);
    await second.open(PRICELIST);
    await second.waitFor(`document.getElementById("info-date")?.textContent.includes("2026")`, "the price list to load");

    await step("the price list shows the file, finds rows and verifies its hash", async () => {
      assert.match(await second.text("#info-rows"), /2453 rows, 2100 with an MRP, 353 with none yet/);
      await second.fill({ query: "tolvaptan" });
      await second.eval(`document.getElementById("search-form").requestSubmit()`);
      assert.match(await second.text("#rows"), /Tolvaptan Tablets 15mg/);
      await second.click("#verify");
      await second.waitFor(`document.getElementById("verify-result").innerText.includes("matches the recorded hash")`, "the hash check");
    });
  });

  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`${results.length - failed} of ${results.length} checks passed.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
