# Deploying to Vercel

Each site is static and needs its own Vercel project, so each has its own origin. Vercel needs no build step: the built files are in `deploy/`.

1. Choose the two addresses, for example `https://counter.example.app` and `https://prices.example.app`. They can be the `*.vercel.app` names Vercel gives each project, or your own domains. They must be different origins.
2. Build with those addresses. The counter's network names the price list as its partner, and the price list links back to the counter, so both must be known at build time:

   ```
   npm run build -- --counter-base https://counter.example.app --pricelist-origin https://prices.example.app
   ```

3. In Vercel, create two projects from this repository.
   - Counter: Root Directory `deploy/counter`, Framework Preset "Other", no build command, no output directory.
   - Price list: Root Directory `deploy/pricelist`, the same settings.
4. Each folder holds its own `vercel.json`. It sets `Access-Control-Allow-Origin: *` on the manifest, the network file, `links.json`, the `.well-known` files and the data files, the worker's Content-Security-Policy, and cache rules. Do not add an `X-Frame-Options` or `frame-ancestors` header to the `bridge/` folder: other sites load it in a hidden frame.
5. Commit the rebuilt `deploy/` so the projects deploy it. The Pages workflow in this repository also deploys `deploy/counter`. Remove it if you move off GitHub Pages.
6. Check both live addresses from a clone of agentic-web:

   ```
   node conformance/check_site.mjs https://counter.example.app/
   node conformance/check_site.mjs https://prices.example.app/
   ```

When the addresses change, rebuild and redeploy both sites together. The counter's `allowed_peers`, the network's partner URL and the consent card all carry the price list's origin.
