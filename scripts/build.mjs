// Assembles the two sites from their sources, the shared modules, the snapshot and the
// agentify runtime, then builds each network with the skill's own build script.
//
// Usage: node scripts/build.mjs --env prod|local [--out <dir>] [--skill <agentify-website dir>]
//
// prod writes to deploy/ (committed, what the hosts serve). local writes to dist/local/ and
// points the two sites at each other on this machine (127.0.0.1:8080 and localhost:8081).
import { spawnSync } from "node:child_process";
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
  { name: "counter", network: "jan_aushadhi_counter" },
  { name: "pricelist", network: "price_list_desk" },
];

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
    const open = ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json", "/data/snapshot.json"];
    return `${open.map((route) => `${route}\n  Access-Control-Allow-Origin: *`).join("\n")}\n/runtime/sandbox-worker.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'\n`;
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
    for (const module of ["matcher.js", "snapshot.js"]) {
      await cp(path.join(ROOT, "shared", module), path.join(target, "js", module));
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
  }
}

async function main() {
  const options = SiteBuild.options(process.argv.slice(2));
  const environment = ENVIRONMENTS[options.env];
  const values = {
    __PRICELIST_ORIGIN__: environment.pricelistOrigin,
    __COUNTER_ORIGIN__: environment.counterBase,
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
