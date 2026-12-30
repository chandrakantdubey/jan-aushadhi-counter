import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { Basket } from "../shared/basket.js";
import { BrandIndex, Brands } from "../shared/brands.js";
import { Links } from "../shared/links.js";
import { Matcher } from "../shared/matcher.js";
import { STRINGS } from "../shared/strings.js";

const snapshot = JSON.parse(await readFile(new URL("../data/snapshot.json", import.meta.url), "utf8"));
const matcher = new Matcher(snapshot);
const brandDir = new URL("../data/brands/", import.meta.url);
const brandIndex = JSON.parse(await readFile(new URL("index.json", brandDir), "utf8"));
const sha = (text) => Promise.resolve(createHash("sha256").update(text).digest("hex"));
const loadShard = (key) => readFile(new URL(`${key}.json`, brandDir), "utf8");

test("a composition is split into salts and strengths, even with brackets inside a name", () => {
  assert.deepEqual(Brands.parseComposition("Amoxycillin  (500mg) +  Clavulanic Acid (125mg)"), { salts: ["Amoxycillin", "Clavulanic Acid"], strengths: ["500mg", "125mg"] });
  assert.deepEqual(Brands.parseComposition("Calcium (from Coral) (500mg)"), { salts: ["Calcium (from Coral)"], strengths: ["500mg"] });
  assert.deepEqual(Brands.parseComposition("Paracetamol"), { salts: ["Paracetamol"], strengths: [""] });
  assert.deepEqual(Brands.parseComposition(""), { salts: [], strengths: [] });
});

test("a brand record keeps salts and strengths, drops 'NA' strengths, and marks release and flags", () => {
  const plain = Brands.record({ name: "Augmentin 625 Duo Tablet", pack: "strip of 10 tablets", composition: "Amoxycillin (500mg) + Clavulanic Acid (125mg)", discontinued: false, complete: true });
  assert.deepEqual(plain, ["Augmentin 625 Duo Tablet", "Amoxycillin + Clavulanic Acid", "500mg + 125mg", "strip of 10 tablets", 0]);
  assert.equal(Brands.record({ name: "X", pack: "strip of 10 tablets", composition: "Cetirizine (NA)", complete: true })[2], "");
  assert.equal(Brands.record({ name: "Y", pack: "strip of 10 capsule sr", composition: "Rabeprazole (20mg)", complete: true })[1], "Rabeprazole SR");
  assert.equal(Brands.record({ name: "Z", pack: "strip of 10 tablets", composition: "A (1mg) + B (2mg)", discontinued: true, complete: false })[4], Brands.DISCONTINUED | Brands.INCOMPLETE);
  assert.equal(Brands.record({ name: "", composition: "A (1mg)" }), null);
  assert.equal(Brands.record({ name: "Name", composition: "" }), null);
});

test("files are keyed by the first two letters, with padding", () => {
  assert.equal(Brands.shardKey("Augmentin 625"), "au");
  assert.equal(Brands.shardKey("A 1 5mg"), "a1");
  assert.equal(Brands.shardKey("X"), "x_");
  assert.equal(Brands.shardKey("   "), "__");
});

test("the shipped brand files match the index, and every file hashes to its recorded value", async () => {
  const names = (await readdir(brandDir)).filter((name) => name !== "index.json");
  assert.equal(names.length, Object.keys(brandIndex.shards).length);
  assert.ok(brandIndex.count > 200000);
  assert.equal(brandIndex.license, "MIT");
  let total = 0;
  for (const [key, entry] of Object.entries(brandIndex.shards)) {
    const text = await loadShard(key);
    assert.equal(await sha(text), entry.sha256, key);
    total += JSON.parse(text).length;
  }
  assert.equal(total, brandIndex.count);
});

test("brand search finds by name prefix, loads one file, and refuses a tampered file", async () => {
  const loaded = [];
  const index = new BrandIndex(async (key) => { loaded.push(key); return loadShard(key); }, brandIndex, sha);
  const found = await index.search("Augmentin 625");
  assert.ok(found.length > 0);
  assert.equal(found[0].name, "Augmentin 625 Duo Tablet");
  assert.equal(found[0].salt, "Amoxycillin + Clavulanic Acid");
  assert.equal(found[0].strength, "500mg + 125mg");
  assert.deepEqual(loaded, ["au"]);
  await index.search("Augmentin");
  assert.deepEqual(loaded, ["au"], "a second search reuses the loaded file");
  assert.deepEqual(await index.search("a"), []);
  assert.deepEqual(await index.search("Qqqqqzzz"), []);
  const tampered = new BrandIndex(async (key) => `${await loadShard(key)} `, brandIndex, sha);
  await assert.rejects(() => tampered.search("Augmentin"), /does not match its recorded SHA-256/);
});

test("a brand's salts, strengths and pack look up the right official row", async () => {
  const index = new BrandIndex(loadShard, brandIndex, sha);
  const [brand] = await index.search("Aamont-LC");
  const result = matcher.lookup({ salt: brand.salt, strength: brand.strength, pack: brand.pack });
  assert.equal(result.status, "exact");
  assert.match(result.row.name, /Levocetirizine/i);
});

test("a result link round-trips, and hostile links are cut down or ignored", () => {
  const query = { salt: "Aceclofenac + Paracetamol", strength: "100mg + 325mg", pack: "10's", price: "14", perMonth: "60" };
  assert.deepEqual(Links.decode(`#${Links.encodeQuery(query)}`), { kind: "query", query });
  assert.equal(Links.decode("#salt=" + "x".repeat(5000)).query.salt.length, 200);
  assert.equal(Links.decode("#salt=A&price=abc&month=-3").query.price, "");
  assert.equal(Links.decode("#salt=A&price=abc&month=-3").query.perMonth, "");
  assert.equal(Links.decode("#nothing=1"), null);
  assert.equal(Links.decode(""), null);
});

test("a list link round-trips codes, prices and counts, and skips bad items", () => {
  const items = [{ code: 1, typed: 14, perMonth: 60 }, { code: 145, typed: null, perMonth: null }];
  assert.deepEqual(Links.decode(`#${Links.encodeList(items)}`), { kind: "list", items });
  const hostile = Links.decode("#b=abc,0:1:1,1:-5:2.5,2:9e99:1,3:1:1,<script>:1:1");
  assert.deepEqual(hostile.items.map((item) => item.code), [1, 2, 3]);
  assert.equal(hostile.items[0].typed, null);
  assert.equal(hostile.items[0].perMonth, null);
  assert.equal(hostile.items[1].typed, null);
  assert.equal(Links.decode("#b=zzz"), null);
  assert.equal(Links.decode(`#b=${Array.from({ length: 80 }, (_, i) => `${i + 1}:1:1`).join(",")}`).items.length, 50);
});

test("a month and a year add up in whole paise, and leave out what cannot be counted", () => {
  const first = Basket.entry(matcher.lookup({ salt: "Aceclofenac + Paracetamol", strength: "100mg + 325mg", pack: "10's", price: 14, perMonth: 60 }));
  const second = Basket.entry(matcher.lookup({ salt: "Metformin Hydrochloride", strength: "500mg", pack: "10's", price: 9.5, perMonth: 30 }));
  const open = Basket.entry(matcher.lookup({ salt: "Tolvaptan", strength: "15mg", pack: "4's" }));
  const liquid = Basket.entry(matcher.lookup({ salt: "Lactulose Solution", strength: "10g per 15ml", pack: "100 ml", price: 70, perMonth: 30 }));
  const totals = Basket.totals([first, second, open, liquid]);
  assert.equal(totals.counted, 2);
  assert.equal(totals.left, 2);
  assert.equal(totals.official, 61.92 + 20.43);
  assert.equal(totals.typed, 84 + 28.5);
  assert.equal(totals.month, 30.15);
  assert.equal(totals.year, 361.8);
  assert.deepEqual(Basket.totals([]), { official: 0, typed: 0, month: 0, year: 0, counted: 0, left: 0 });
});

test("every sentence the pages ask for exists, and every marked element names a real one", async () => {
  for (const site of ["counter", "pricelist"]) {
    const html = await readFile(new URL(`../sites/${site}/index.html`, import.meta.url), "utf8");
    const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((match) => match[1]);
    assert.ok(keys.length > 10);
    for (const key of keys) {
      assert.ok(STRINGS.en[key], `${site} uses a missing sentence: ${key}`);
    }
  }
  for (const file of ["counter-view.js", "counter-page.js"]) {
    const source = await readFile(new URL(`../sites/counter/js/${file}`, import.meta.url), "utf8");
    for (const match of source.matchAll(/this\.t\("([a-z0-9.]+)"/g)) {
      assert.ok(STRINGS.en[match[1]], `${file} asks for a missing sentence: ${match[1]}`);
    }
  }
  for (const code of ["salt_required", "price_bad", "per_month_bad", "strength_count"]) {
    assert.ok(STRINGS.en[`invalid.${code}`]);
  }
  for (const code of ["other_release", "month_uncounted"]) {
    assert.ok(STRINGS.en[`note.${code}`]);
  }
});

test("the built service worker keeps the pages and the list, and never the brand files up front", async () => {
  for (const site of ["counter", "pricelist"]) {
    const worker = await readFile(new URL(`../dist/local/${site}/sw.js`, import.meta.url), "utf8");
    assert.match(worker, /const VERSION = "[0-9a-f]{12}"/);
    const list = JSON.parse(worker.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]);
    for (const file of ["./", "./index.html", "./styles.css", "./data/snapshot.json", "./fonts/inter.woff2", "./manifest.webmanifest", "./icons/icon-192.png"]) {
      assert.ok(list.includes(file), `${site} does not keep ${file}`);
    }
    assert.ok(!list.some((file) => file.includes("data/brands/") || file.startsWith("./runtime/") || file.includes("sw.js")));
    assert.equal((await readFile(new URL(`../dist/local/${site}/index.html`, import.meta.url), "utf8")).includes("__"), false, "a placeholder is left");
  }
});

test("the production build points at the production origins only", async () => {
  for (const site of ["counter", "pricelist"]) {
    for (const file of ["index.html", "agent-manifest.json"]) {
      const text = await readFile(new URL(`../deploy/${site}/${file}`, import.meta.url), "utf8");
      assert.ok(!/localhost|127\.0\.0\.1/.test(text), `${site}/${file} points at this machine`);
    }
  }
});
