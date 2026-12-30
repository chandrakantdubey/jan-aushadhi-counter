// Builds both sites for this machine, serves them on two origins, runs the challenge's
// Stage 1 checker on each, runs the browser walk-through, and stops the servers.
//
// Usage: node scripts/check_local.mjs [--agentic-web <clone of cognizant-ai-labs/agentic-web>]
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const clone = path.resolve(args.includes("--agentic-web") ? args[args.indexOf("--agentic-web") + 1] : process.env.AGENTIC_WEB ?? path.join(ROOT, "..", "agentic-web"));
const env = { ...process.env, AGENTIC_WEB_SKILL: path.join(clone, "skills", "agentify-website") };

const run = (script, scriptArgs) => spawnSync(process.execPath, [script, ...scriptArgs], { stdio: "inherit", env, cwd: ROOT });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(url) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      if ((await fetch(url)).ok) {
        return;
      }
    } catch {
      // The server is still starting.
    }
    await sleep(200);
  }
  throw new Error(`${url} did not start.`);
}

if (run("scripts/build.mjs", ["--env", "local"]).status !== 0) {
  process.exit(1);
}
const server = spawn(process.execPath, ["scripts/serve_local.mjs"], { stdio: "ignore", env, cwd: ROOT });
let failed = false;
try {
  await ready("http://127.0.0.1:8080/agent-manifest.json");
  await ready("http://localhost:8081/agent-manifest.json");
  for (const url of ["http://127.0.0.1:8080/", "http://localhost:8081/"]) {
    failed = run(path.join(clone, "conformance", "check_site.mjs"), [url, "--local-site"]).status !== 0 || failed;
  }
  failed = run("scripts/e2e.mjs", []).status !== 0 || failed;
} finally {
  server.kill("SIGTERM");
}
process.exit(failed ? 1 : 0);
