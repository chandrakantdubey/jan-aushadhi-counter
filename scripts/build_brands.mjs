// Builds the brand index: brand name to salts, strengths and pack, split into small files by
// the first two letters of the name so a browser loads only what a visitor types.
//
// Source: junioralive/Indian-Medicine-Dataset (MIT). Only the brand name, composition, pack
// label and discontinued flag are kept. Prices, descriptions and side effects are not copied.
//
// Usage: node scripts/build_brands.mjs [--csv <file>] [--out data/brands]
// Without --csv it downloads the dataset's updated CSV from GitHub.
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Brands } from "../shared/brands.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "junioralive/Indian-Medicine-Dataset";
const FILE = "DATA/updated_indian_medicine_data.csv";

/**
 * Reads CSV text with quoted fields that may hold commas and line breaks.
 *
 * :param text: The CSV text.
 * :return: A generator of rows, each a list of strings.
 */
function* csvRows(text) {
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      field = "";
      yield row;
      row = [];
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    yield row;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const out = path.resolve(ROOT, option("--out", "data/brands"));
  const csvPath = option("--csv");
  let text;
  let commit = "local file";
  if (csvPath) {
    text = await readFile(csvPath, "utf8");
  } else {
    const head = await (await fetch(`https://api.github.com/repos/${REPO}/commits?per_page=1`)).json();
    commit = head[0].sha;
    text = await (await fetch(`https://raw.githubusercontent.com/${REPO}/${commit}/${FILE}`)).text();
  }
  const rows = csvRows(text);
  const header = rows.next().value;
  const column = Object.fromEntries(header.map((name, index) => [name, index]));
  for (const name of ["name", "Is_discontinued", "pack_size_label", "short_composition1", "short_composition2", "salt_composition"]) {
    if (!(name in column)) {
      throw new Error(`The dataset has no "${name}" column.`);
    }
  }
  const seen = new Set();
  const records = [];
  let skipped = 0;
  for (const row of rows) {
    const record = Brands.record({
      name: row[column.name],
      discontinued: row[column.Is_discontinued] === "TRUE",
      pack: row[column.pack_size_label],
      composition: row[column.salt_composition] || [row[column.short_composition1], row[column.short_composition2]].filter((part) => part && part.trim()).join(" + "),
      complete: Boolean(row[column.salt_composition]) || !row[column.short_composition2]?.trim(),
    });
    if (!record) {
      skipped += 1;
      continue;
    }
    const key = record.join("|").toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      records.push(record);
    }
  }
  const shards = new Map();
  for (const record of records) {
    const key = Brands.shardKey(record[0]);
    shards.set(key, [...(shards.get(key) ?? []), record]);
  }
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const index = {
    source: `https://github.com/${REPO}`,
    license: "MIT",
    commit,
    capturedAt: new Date().toISOString().slice(0, 10),
    fields: ["name", "salts", "strengths", "pack", "flags"],
    count: records.length,
    skipped,
    shards: {},
  };
  for (const [key, list] of [...shards].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => a[0].localeCompare(b[0]));
    const body = `${JSON.stringify(list)}\n`;
    await writeFile(path.join(out, `${key}.json`), body);
    index.shards[key] = { count: list.length, sha256: createHash("sha256").update(body).digest("hex") };
  }
  await writeFile(path.join(out, "index.json"), `${JSON.stringify(index)}\n`);
  console.log(`Wrote ${records.length} brands in ${shards.size} files to ${out} (${skipped} rows skipped).`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
