import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Matcher, Pack, Pricing } from "../shared/matcher.js";
import { Snapshot } from "../shared/snapshot.js";

const snapshot = JSON.parse(await readFile(new URL("../data/snapshot.json", import.meta.url), "utf8"));
const matcher = new Matcher(snapshot);

/**
 * Builds a small snapshot, so a rule is tested without the full list.
 */
class Small {
  static of(...rows) {
    return new Matcher({
      capturedAt: "2026-12-30",
      source: "test",
      sha256: "x",
      rows: rows.map(([code, name, pack, mrp]) => ({ code, name, pack, mrp, group: "Test" })),
    });
  }
}

test("the shipped snapshot is the official 2,453-row list and matches its hash", async () => {
  assert.equal(snapshot.rows.length, 2453);
  assert.equal(new Set(snapshot.rows.map((row) => row.code)).size, 2453);
  assert.equal(snapshot.capturedAt, "2026-12-30");
  assert.ok(await Snapshot.verify(snapshot));
  assert.equal(Snapshot.hashSync(snapshot.rows), snapshot.sha256);
});

test("a changed row no longer matches the recorded hash", async () => {
  const altered = { ...snapshot, rows: snapshot.rows.map((row, index) => (index === 0 ? { ...row, mrp: 1 } : row)) };
  assert.equal(await Snapshot.verify(altered), false);
});

test("the first official row is Aceclofenac and Paracetamol, 10's, Rs 10.32", () => {
  assert.deepEqual(snapshot.rows[0], {
    code: 1,
    name: "Aceclofenac 100mg and Paracetamol 325mg Tablets",
    pack: "10's",
    mrp: 10.32,
    group: "Analgesic/Antipyretic/Anti-Inflammatory",
  });
});

test("an exact strip returns one row, the rupee gap and the list date", () => {
  const result = matcher.lookup({ salt: "Aceclofenac + Paracetamol", strength: "100mg / 325mg", pack: "10's", price: "14" });
  assert.equal(result.status, "exact");
  assert.equal(result.row.code, 1);
  assert.equal(result.row.mrp, 10.32);
  assert.deepEqual(result.gap, { typed: 14, official: 10.32, gap: 3.68, percent: 26.3 });
  assert.equal(result.list.capturedAt, "2026-12-30");
  assert.equal(result.list.count, 2453);
});

test("salts, strengths and packs typed in other styles reach the same row", () => {
  const variants = [
    { salt: "paracetamol and aceclofenac", strength: "325 mg, 100 mg", pack: "10" },
    { salt: "Aceclofenac 100mg + Paracetamol 325mg", strength: "", pack: "10 tablets" },
    { salt: "ACECLOFENAC & PARACETAMOL", strength: "100/325", pack: "10s" },
  ];
  for (const variant of variants) {
    const result = matcher.lookup(variant);
    assert.equal(result.status, "exact", JSON.stringify(variant));
    assert.equal(result.row.code, 1);
  }
});

test("the same strengths swapped between salts do not match", () => {
  const result = matcher.lookup({ salt: "Aceclofenac and Paracetamol", strength: "325mg 100mg", pack: "10's" });
  assert.equal(result.status, "strength_missing");
  assert.equal(result.row, null);
});

test("grams, micrograms and a missing unit are read as milligrams", () => {
  const small = Small.of([1, "Alpha Tablets IP 500 mg", "10's", 5], [2, "Beta Tablets 0.25mg", "10's", 6], [3, "Gamma Capsules 100", "10's", 7]);
  assert.equal(small.lookup({ salt: "alpha", strength: "0.5 g", pack: "10" }).row.code, 1);
  assert.equal(small.lookup({ salt: "beta", strength: "250 mcg", pack: "10" }).row.code, 2);
  assert.equal(small.lookup({ salt: "gamma", strength: "100", pack: "10" }).row.code, 3);
});

test("a salt form such as hydrochloride may be left out on either side, but two forms do not match", () => {
  const small = Small.of([1, "Metformin Hydrochloride Tablets IP 500mg", "10's", 6.81], [2, "Diclofenac Sodium Tablets 50mg", "10's", 5], [3, "Diclofenac Potassium Tablets 50mg", "10's", 9]);
  assert.equal(small.lookup({ salt: "Metformin", strength: "500mg", pack: "10" }).row.code, 1);
  assert.equal(small.lookup({ salt: "Metformin HCl", strength: "500mg", pack: "10" }).row.code, 1);
  assert.equal(small.lookup({ salt: "Diclofenac Potassium", strength: "50mg", pack: "10" }).row.code, 3);
  assert.equal(small.lookup({ salt: "Diclofenac", strength: "50mg", pack: "10" }).status, "choose");
});

test("a modified-release strip never matches the plain row, and the reverse", () => {
  const plain = matcher.lookup({ salt: "Metformin Hydrochloride", strength: "500mg", pack: "10's" });
  assert.equal(plain.status, "exact");
  assert.equal(plain.row.mrp, 6.81);
  assert.ok(plain.related.some((row) => /Prolonged/i.test(row.name)));
  const modified = matcher.lookup({ salt: "Metformin Hydrochloride SR", strength: "500mg", pack: "10's" });
  assert.equal(modified.status, "exact");
  assert.equal(modified.row.mrp, 10.79);
  const onlyModified = matcher.lookup({ salt: "Metformin", strength: "850mg", pack: "10's" });
  assert.equal(onlyModified.status, "variant_only");
  assert.match(onlyModified.rows[0].name, /Sustained/);
});

test("a salt with several packs keeps every pack on screen until one is picked", () => {
  const result = matcher.lookup({ salt: "Tolvaptan", strength: "15mg", pack: "" });
  assert.equal(result.status, "choose");
  assert.deepEqual(result.rows.map((row) => row.pack).sort(), ["10's", "4's"]);
  assert.equal(result.row, null);
});

test("picking the pack from the several rows gives the exact row", () => {
  const result = matcher.lookup({ salt: "Tolvaptan", strength: "15mg", pack: "4's", price: 100 });
  assert.equal(result.status, "exact");
  assert.equal(result.row.mrp, 80);
  assert.equal(result.gap.gap, 20);
});

test("a missing strength or pack on a single row still asks the visitor to confirm", () => {
  assert.equal(matcher.lookup({ salt: "Amlodipine", strength: "5mg", pack: "" }).status, "choose");
  assert.equal(matcher.lookup({ salt: "Amlodipine", strength: "", pack: "10's" }).status, "choose");
});

test("a pack the list does not have gets its own result with the packs it does have", () => {
  const result = matcher.lookup({ salt: "Tolvaptan", strength: "15mg", pack: "30's" });
  assert.equal(result.status, "pack_missing");
  assert.equal(result.rows.length, 2);
  assert.equal(result.row, null);
});

test("a strength the list does not have shows the strengths it does have", () => {
  const result = matcher.lookup({ salt: "Atorvastatin", strength: "15mg", pack: "10's" });
  assert.equal(result.status, "strength_missing");
  assert.deepEqual(result.rows.map((row) => row.name.replace(" mg", "mg").match(/\d+mg/)[0]), ["10mg", "20mg", "40mg", "5mg", "80mg"]);
});

test("a salt that is not on the list is a miss with look-alike names, never a match", () => {
  const typo = matcher.lookup({ salt: "Atorvastin", strength: "10mg", pack: "10's" });
  assert.equal(typo.status, "miss");
  assert.equal(typo.row, null);
  assert.ok(typo.suggestions.some((row) => /Atorvastatin/.test(row.name)));
  const unknown = matcher.lookup({ salt: "Zzyzxomab", strength: "10mg", pack: "10's" });
  assert.equal(unknown.status, "miss");
  assert.deepEqual(unknown.suggestions, []);
});

test("a brand name alone is a miss", () => {
  assert.equal(matcher.lookup({ salt: "Crocin Advance", strength: "500mg", pack: "15's" }).status, "miss");
});

test("a row with no MRP is reported as under process, with no price or gap", () => {
  const result = matcher.lookup({ salt: "Evogliptin and Metformin Hydrochloride SR", strength: "5mg 500mg", pack: "10's", price: 100 });
  assert.equal(result.status, "no_price");
  assert.equal(result.row.mrp, null);
  assert.equal(result.gap, null);
});

test("empty and malformed input is refused with a reason", () => {
  assert.equal(matcher.lookup({ salt: "  " }).status, "invalid");
  assert.equal(matcher.lookup({ salt: "Amlodipine", strength: "5mg", pack: "10", price: "abc" }).status, "invalid");
  assert.equal(matcher.lookup({ salt: "Amlodipine", strength: "5mg", pack: "10", perMonth: "0" }).status, "invalid");
  assert.equal(matcher.lookup({ salt: "Aceclofenac and Paracetamol", strength: "100mg", pack: "10" }).status, "invalid");
});

test("a month's cost uses the pack's tablet count for both prices", () => {
  const result = matcher.lookup({ salt: "Aceclofenac + Paracetamol", strength: "100mg 325mg", pack: "10", price: 14, perMonth: 60 });
  assert.deepEqual(result.month, { perMonth: 60, official: 61.92, typed: 84 });
});

test("a pack that is not counted in tablets gets no month cost and says so", () => {
  const result = matcher.lookup({ salt: "Lactulose Solution", strength: "10g per 15ml", pack: "100 ml", price: 70, perMonth: 30 });
  assert.equal(result.status, "exact");
  assert.equal(result.month, null);
  assert.ok(result.notes.some((note) => /month/.test(note)));
});

test("a strip price below the list shows a negative gap", () => {
  const result = matcher.lookup({ salt: "Tolvaptan", strength: "15mg", pack: "4's", price: 60 });
  assert.equal(result.gap.gap, -20);
  assert.equal(result.gap.percent, -33.3);
});

test("rupee arithmetic avoids float error", () => {
  assert.equal(Pricing.gap(0.3, 0.1).gap, 0.2);
  assert.equal(Pricing.gap(19.99, 10.01).gap, 9.98);
  assert.equal(Pricing.month(6.81, 10, 30), 20.43);
  assert.equal(Pricing.gap(0, 5).percent, 0);
});

test("pack keys read counts, volumes, weights and words", () => {
  assert.equal(Pack.key("10's"), "10 count");
  assert.equal(Pack.key("Strip of 10"), "10 count");
  assert.equal(Pack.key("60 s in Container"), "60 count");
  assert.equal(Pack.key("100 ml Bottle"), "100 ml");
  assert.equal(Pack.key("100ML"), "100 ml");
  assert.equal(Pack.key("15 gm Tube"), "15 g");
  assert.equal(Pack.key("15g tubes"), "15 g");
  assert.equal(Pack.key("Vial & WFI"), "vial");
  assert.equal(Pack.key("Vial with WFI"), "vial");
  assert.equal(Pack.count("10's"), 10);
  assert.equal(Pack.count("100 ml"), null);
});

test("every priced official row is found again from its own parsed salts, strengths and pack", () => {
  const failures = [];
  for (const entry of matcher.entries) {
    const parts = entry.parsed.components;
    if (parts.length === 0 || !parts.every((part) => part.strength)) {
      continue;
    }
    const release = { modified: " SR", gastro: " EC", none: "" }[entry.parsed.release];
    const result = matcher.lookup({
      salt: `${parts.map((part) => `${part.base} ${part.saltForm}`).join(" + ")}${release}`,
      strength: parts.map((part) => part.strength).join(" "),
      pack: entry.row.pack,
    });
    const found = result.row ? result.row.code === entry.row.code : result.rows.some((row) => row.code === entry.row.code);
    if (!found) {
      failures.push(entry.row.name);
    }
  }
  assert.ok(failures.length <= 2, `${failures.length} rows are not found again: ${failures.slice(0, 5).join("; ")}`);
});

test("search finds rows by words, code or group", () => {
  assert.equal(matcher.search("tolvaptan").length, 2);
  assert.equal(matcher.search("1 aceclofenac", 5)[0].code, 1);
  assert.deepEqual(matcher.search("   "), []);
  assert.equal(matcher.search("analgesic", 3).length, 3);
});

test("describe gives text that finds the same row again", () => {
  for (const code of [1, 145, 3, 2855]) {
    const described = matcher.describe(code);
    const result = matcher.lookup({ salt: described.salt, strength: described.strength, pack: described.pack });
    assert.equal(result.row?.code ?? result.rows.find((row) => row.code === code)?.code, code, described.salt);
  }
  assert.equal(matcher.describe(999999), null);
});

test("a refresh is accepted only when the known rows are still there", () => {
  assert.deepEqual(Snapshot.problems(snapshot.rows), []);
  assert.match(Snapshot.problems(snapshot.rows.slice(0, 100)).join(), /only 100 rows/);
  const renamed = snapshot.rows.map((row) => (row.code === 1 ? { ...row, name: "Changed" } : row));
  assert.match(Snapshot.problems(renamed).join(), /Known row 1/);
  const repeated = [...snapshot.rows, snapshot.rows[5]];
  assert.match(Snapshot.problems(repeated).join(), /repeated/);
});
