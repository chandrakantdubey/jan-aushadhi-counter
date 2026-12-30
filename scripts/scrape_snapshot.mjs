// Pages the official Jan Aushadhi Product and MRP List in headless Chromium and writes
// a pinned snapshot. The list is a React table with no public API, so the page is driven
// the way a visitor would drive it.
//
// Usage: node scripts/scrape_snapshot.mjs [--out data/snapshot.json] [--chrome <path>]
import { writeFile } from "node:fs/promises";
import { Snapshot } from "../shared/snapshot.js";
import { sleep, withChrome } from "./lib/cdp.mjs";

const SOURCE_URL = "https://janaushadhi.gov.in/product-portfolio/product-mrp-list";
const ROWS_PER_PAGE = 100;

const READ_PAGE = `(() => {
  const rows = [...document.querySelectorAll('[role="row"].rdt_TableRow')].map((row) =>
    [...row.querySelectorAll('[role="cell"]')].map((cell) => cell.textContent.trim()));
  const label = [...document.querySelectorAll('.rdt_Pagination span')].map((span) => span.textContent).find((text) => /\\sof\\s/.test(text)) || '';
  const range = label.match(/(\\d+)\\s*[-\\u2013]\\s*(\\d+)\\s*of\\s*(\\d+)/);
  return { rows, from: range ? Number(range[1]) : 0, to: range ? Number(range[2]) : 0, total: range ? Number(range[3]) : 0 };
})()`;

const SET_PAGE_SIZE = `(() => {
  const select = document.querySelector('select[aria-label="Rows per page:"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(select, '${ROWS_PER_PAGE}');
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`;

const CLICK_NEXT = `(() => {
  const next = document.querySelector('#pagination-next-page');
  if (!next || next.disabled) { return false; }
  next.click();
  return true;
})()`;

/**
 * Wait until the table shows a row range different from the one given.
 */
async function waitForRange(cdp, previousFrom) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const page = await cdp.evaluate(READ_PAGE);
    if (page.from !== previousFrom && page.rows.length === page.to - page.from + 1 && page.rows[0][0] === String(page.from)) {
      return page;
    }
    await sleep(150);
  }
  throw new Error("The table did not change page.");
}

/**
 * Wait until the table shows the first full page after the page-size change.
 */
async function waitForFullPage(cdp) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const page = await cdp.evaluate(READ_PAGE);
    if (page.from === 1 && page.rows.length === Math.min(ROWS_PER_PAGE, page.total) && page.rows[0][0] === "1") {
      return page;
    }
    await sleep(150);
  }
  throw new Error("The table did not change its page size.");
}

async function scrape(chrome) {
  return withChrome(chrome, async (cdp) => {
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url: SOURCE_URL });
    let first = null;
    for (let attempt = 0; attempt < 200 && !first; attempt += 1) {
      await sleep(250);
      const page = await cdp.evaluate(READ_PAGE).catch(() => null);
      first = page && page.rows.length > 0 ? page : null;
    }
    if (!first) {
      throw new Error("The official list did not render.");
    }
    await cdp.evaluate(SET_PAGE_SIZE);
    let page = await waitForFullPage(cdp);
    const total = page.total;
    const rows = [...page.rows];
    while (rows.length < total) {
      const previousFrom = page.from;
      if (!(await cdp.evaluate(CLICK_NEXT))) {
        break;
      }
      page = await waitForRange(cdp, previousFrom);
      rows.push(...page.rows);
    }
    if (rows.length !== total) {
      throw new Error(`Expected ${total} rows and read ${rows.length}.`);
    }
    rows.forEach((cells, index) => {
      if (cells[0] !== String(index + 1)) {
        throw new Error(`Serial number ${cells[0]} found at position ${index + 1}.`);
      }
    });
    return rows;
  });
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const out = option("--out", "data/snapshot.json");
  const chrome = option("--chrome", "chromium-browser");
  const cells = await scrape(chrome);
  const snapshot = Snapshot.fromCells(cells, { source: SOURCE_URL, capturedAt: new Date().toISOString().slice(0, 10) });
  const problems = Snapshot.problems(snapshot.rows);
  if (problems.length > 0) {
    throw new Error(`The new list failed its checks and was not written:\n${problems.join("\n")}`);
  }
  await writeFile(out, `${JSON.stringify(snapshot, null, 1)}\n`);
  console.log(`Wrote ${snapshot.rows.length} rows to ${out} (sha256 ${snapshot.sha256}).`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
