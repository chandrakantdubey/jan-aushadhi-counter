// Renders the app icons as PNG with headless Chromium, so no image tool is needed.
//
// Usage: node scripts/make_icons.mjs [--chrome chromium-browser]
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sleep, withChrome } from "./lib/cdp.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ICONS = {
  counter: (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0b5d46"/><g transform="rotate(-45 256 256)"><rect x="96" y="176" width="320" height="160" rx="80" fill="#fff"/><rect x="256" y="176" width="160" height="160" rx="0" fill="#bfe3d6" clip-path="inset(0 0 0 0 round 0 80px 80px 0)"/><path d="M256 176v160" stroke="#0b5d46" stroke-width="10"/></g></svg>`,
  pricelist: (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512"><rect width="512" height="512" fill="#0b4f6c"/><g stroke="#fff" stroke-width="36" stroke-linecap="round"><path d="M136 176h240M136 256h240M136 336h150"/></g></svg>`,
};

const chrome = process.argv.includes("--chrome") ? process.argv[process.argv.indexOf("--chrome") + 1] : "chromium-browser";
await withChrome(chrome, async (cdp) => {
  await cdp.send("Page.enable");
  for (const [site, make] of Object.entries(ICONS)) {
    const out = path.join(ROOT, "sites", site, "icons");
    await mkdir(out, { recursive: true });
    for (const size of [192, 512]) {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: size, height: size, deviceScaleFactor: 1, mobile: false });
      await cdp.send("Page.navigate", { url: `data:text/html,<body style="margin:0">${encodeURIComponent(make(size))}</body>` });
      await sleep(400);
      const shot = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
      await writeFile(path.join(out, `icon-${size}.png`), Buffer.from(shot.data, "base64"));
    }
  }
});
console.log("Icons written.");
