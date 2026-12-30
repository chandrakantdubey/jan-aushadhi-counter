// Assembles the two sites from their sources, the shared modules, the snapshot and the
// agentify runtime, then builds each network with the skill's own build script.
//
// Usage: node scripts/build.mjs --env prod|local [--out <dir>] [--skill <agentify-website dir>]
//        [--counter-base <url>] [--pricelist-origin <origin>]
// The last two replace the environment's addresses, for hosting on other domains.
//
// prod writes to deploy/ (committed, what the hosts serve). local writes to dist/local/ and
// points the two sites at each other on this machine (127.0.0.1:8080 and localhost:8081).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const ENVIRONMENTS = {
  prod: {
    out: "deploy",
    counterBase: "https://chandrakantdubey.github.io/jan-aushadhi-counter",
    pricelistOrigin: "https://bluerabbit1504.github.io",
  },
  local: {
    out: "dist/local",
    counterBase: "http://127.0.0.1:8080",
    pricelistOrigin: "http://localhost:8081",
  },
};

const SITES = [
  { name: "counter", network: "jan_aushadhi_counter", brands: true },
  { name: "pricelist", network: "price_list_desk", brands: false },
];

const SHARED_MODULES = ["matcher.js", "snapshot.js", "brands.js", "links.js", "basket.js", "i18n.js", "strings.js"];

const NOT_PRECACHED = /^(runtime\/|data\/brands\/|bridge\/|\.well-known\/|_headers$|vercel\.json$|\.nojekyll$|sw\.js$|.*\.hocon$|agent-mcp\.json$)/;

const TEXT_FILES = /\.(html|hocon|json)$/;

/**
 * Builds the sites for one environment.
 */
class SiteBuild {
  /**
   * Read the command line.
   *
   * :param argv: Arguments after the script name.
   * :return: {env, out, skill}.
   */
  static options(argv) {
    const option = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
    const env = option("--env") ?? "prod";
    if (!ENVIRONMENTS[env]) {
      throw new Error(`--env must be one of ${Object.keys(ENVIRONMENTS).join(", ")}.`);
    }
    return {
      env,
      counterBase: (option("--counter-base") ?? ENVIRONMENTS[env].counterBase).replace(/\/$/, ""),
      pricelistOrigin: (option("--pricelist-origin") ?? ENVIRONMENTS[env].pricelistOrigin).replace(/\/$/, ""),
      out: path.resolve(ROOT, option("--out") ?? ENVIRONMENTS[env].out),
      skill: path.resolve(option("--skill") ?? process.env.AGENTIC_WEB_SKILL ?? path.join(ROOT, "..", "agentic-web", "skills", "agentify-website")),
    };
  }

  /**
   * Replace the placeholders in every text file under a folder.
   *
   * :param dir: The folder.
   * :param values: Placeholder to value.
   */
  static async substitute(dir, values) {
    for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
      const file = path.join(entry.parentPath, entry.name);
      if (!entry.isFile() || !TEXT_FILES.test(entry.name) || file.includes(`${path.sep}runtime${path.sep}`)) {
        continue;
      }
      let text = await readFile(file, "utf8");
      const before = text;
      for (const [token, value] of Object.entries(values)) {
        text = text.replaceAll(token, value);
      }
      if (text !== before) {
        await writeFile(file, text);
      }
    }
  }

  /**
   * The headers a static host must send, in Netlify's format. GitHub Pages sends
   * Access-Control-Allow-Origin: * by default and ignores this file.
   *
   * :param network: The network name.
   * :return: The _headers text.
   */
  static headers(network) {
    const open = ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json", "/data/snapshot.json", "/data/brands/index.json"];
    return `${open.map((route) => `${route}\n  Access-Control-Allow-Origin: *`).join("\n")}\n/runtime/sandbox-worker.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'\n`;
  }

  /**
   * The same rules as vercel.json, for Vercel.
   *
   * :param network: The network name.
   * :return: The vercel.json text.
   */
  static vercel(network) {
    const open = ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/(.*)", "/data/snapshot.json", "/data/brands/index.json"];
    const headers = open.map((source) => ({ source, headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] }));
    headers.push(
      { source: "/runtime/sandbox-worker.js", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" }] },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Service-Worker-Allowed", value: "/" }] },
      { source: "/data/brands/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }, { key: "Access-Control-Allow-Origin", value: "*" }] },
      { source: "/fonts/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    );
    return `${JSON.stringify({ cleanUrls: false, trailingSlash: false, headers }, null, 2)}\n`;
  }

  /**
   * Build one site.
   *
   * :param site: {name, network}.
   * :param options: The parsed options.
   * :param values: Placeholder values.
   */
  static async site(site, options, values) {
    const source = path.join(ROOT, "sites", site.name);
    const target = path.join(options.out, site.name);
    await rm(target, { recursive: true, force: true });
    await mkdir(target, { recursive: true });
    await cp(source, target, { recursive: true, filter: (file) => path.basename(file) !== "theme.css" });
    await cp(path.join(ROOT, "runtime"), path.join(target, "runtime"), { recursive: true });
    await mkdir(path.join(target, "js"), { recursive: true });
    for (const module of SHARED_MODULES) {
      await cp(path.join(ROOT, "shared", module), path.join(target, "js", module));
    }
    await cp(path.join(ROOT, "shared", "fonts"), path.join(target, "fonts"), { recursive: true });
    if (site.brands) {
      await cp(path.join(ROOT, "data", "brands"), path.join(target, "data", "brands"), { recursive: true });
    }
    await mkdir(path.join(target, "data"), { recursive: true });
    await cp(path.join(ROOT, "data", "snapshot.json"), path.join(target, "data", "snapshot.json"));
    const css = [
      await readFile(path.join(ROOT, "shared", "base.css"), "utf8"),
      await readFile(path.join(options.skill, "templates", "assistant.css"), "utf8"),
      await readFile(path.join(source, "theme.css"), "utf8"),
    ].join("\n");
    await writeFile(path.join(target, "styles.css"), css);
    await writeFile(path.join(target, "_headers"), SiteBuild.headers(site.network));
    await writeFile(path.join(target, "vercel.json"), SiteBuild.vercel(site.network));
    await writeFile(path.join(target, ".nojekyll"), "");
    await SiteBuild.substitute(target, values);
    const built = spawnSync(process.execPath, [
      path.join(options.skill, "scripts", "build_network.mjs"),
      path.join(target, `${site.network}.hocon`),
      "--manifest", path.join(target, "agent-manifest.json"),
    ], { encoding: "utf8" });
    process.stdout.write(`${site.name}: ${built.stdout}`);
    if (built.status !== 0) {
      process.stderr.write(built.stderr);
      throw new Error(`The network build failed for ${site.name}.`);
    }
    await SiteBuild.worker(target);
  }

  /**
   * Write the service worker with the list of files to keep and a version that changes
   * whenever any of them does.
   *
   * :param target: The built site folder.
   */
  static async worker(target) {
    const files = [];
    for (const entry of await readdir(target, { withFileTypes: true, recursive: true })) {
      const relative = path.relative(target, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
      if (entry.isFile() && !NOT_PRECACHED.test(relative)) {
        files.push(relative);
      }
    }
    files.sort();
    const hash = createHash("sha256");
    for (const file of files) {
      hash.update(file).update(await readFile(path.join(target, file)));
    }
    const list = ["./", ...files.map((file) => `./${file}`)];
    const source = await readFile(path.join(ROOT, "shared", "sw.js"), "utf8");
    await writeFile(path.join(target, "sw.js"), source.replace("__VERSION__", hash.digest("hex").slice(0, 12)).replace("__PRECACHE__", JSON.stringify(list, null, 2)));
  }
}

async function main() {
  const options = SiteBuild.options(process.argv.slice(2));
  const values = {
    __PRICELIST_ORIGIN__: options.pricelistOrigin,
    __COUNTER_ORIGIN__: options.counterBase,
  };
  for (const site of SITES) {
    await SiteBuild.site(site, options, values);
  }
  console.log(`Built ${options.env} into ${options.out}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
