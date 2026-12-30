// Serves both built sites on this machine, on two host names so each is its own origin:
// the counter at http://127.0.0.1:8080 and the price list at http://localhost:8081.
//
// Usage: node scripts/serve_local.mjs [--skill <agentify-website dir>]
// Run `npm run build:local` first. Stop with Ctrl+C.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const skill = path.resolve(args.includes("--skill") ? args[args.indexOf("--skill") + 1] : process.env.AGENTIC_WEB_SKILL ?? path.join(ROOT, "..", "agentic-web", "skills", "agentify-website"));
const server = path.join(skill, "scripts", "serve_site.mjs");

const children = [
  ["counter", "8080", "127.0.0.1"],
  ["pricelist", "8081", "localhost"],
].map(([site, port, host]) => spawn(process.execPath, [server, path.join(ROOT, "dist", "local", site), "--port", port, "--open-as", host], { stdio: "inherit" }));

const stop = () => children.forEach((child) => child.kill("SIGTERM"));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
