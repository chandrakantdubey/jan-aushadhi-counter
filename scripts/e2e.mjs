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
    throw new Error(`Timed out waiting for ${what}.`);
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
      await tab.eval(`[...document.querySelectorAll("#result button")].find((b) => b.textContent === "Save this row").click()`);
      assert.match(await tab.text("#saved-list"), /Aceclofenac 100mg and Paracetamol 325mg Tablets/);
      assert.equal(await tab.eval(`document.getElementById("clear-saved").disabled`), false);
      await tab.click("#clear-saved");
      assert.equal(await tab.eval(`document.getElementById("clear-dialog").open`), true);
      assert.match(await tab.text("#clear-sentence"), /1 saved row will be deleted/);
      await tab.click("#clear-cancel");
      assert.match(await tab.text("#saved-list"), /Aceclofenac/);
      await tab.click("#clear-saved");
      await tab.click("#clear-confirm");
      await tab.waitFor(`document.getElementById("saved-list").innerText.includes("No rows saved yet")`, "the saved list to empty");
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
