// Draws the price-list page in index.html. All text goes in with textContent.

const RUPEE = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Remembers the page's i18n, set by the page script.
 */

/**
 * The page's drawing code.
 */
export class ListView {
  /**
   * Create the view.
   *
   * :param doc: The document.
   * :param i18n: The I18n instance.
   */
  constructor(doc, i18n) {
    this.doc = doc;
    this.i18n = i18n;
    this.page = null;
    this.limit = 20;
  }

  t(key, values) {
    return this.i18n.t(key, values);
  }

  $(id) {
    return this.doc.getElementById(id);
  }

  el(tag, props = {}, ...children) {
    const node = this.doc.createElement(tag);
    if (props.class) {
      node.className = props.class;
    }
    if (props.text !== undefined) {
      node.textContent = props.text;
    }
    for (const [name, value] of Object.entries(props.attrs ?? {})) {
      node.setAttribute(name, value);
    }
    node.append(...children);
    return node;
  }

  /**
   * Show a load failure where the table would be.
   *
   * :param text: The message.
   */
  fail(text) {
    this.$("table-status").textContent = text;
    this.$("table-status").className = "error";
  }

  /**
   * Wire the page to a loaded list.
   *
   * :param page: The ListPage.
   */
  mount(page) {
    this.page = page;
    const info = page.info();
    this.$("lang").addEventListener("change", () => this.i18n.set(this.$("lang").value));
    this.i18n.subscribe(() => this.translate());
    this.$("search-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.limit = 20;
      this.renderTable();
    });
    this.$("more").addEventListener("click", () => {
      this.limit += 20;
      this.renderTable();
    });
    this.$("verify").addEventListener("click", () => this.verify());
    this.$("download-csv").addEventListener("click", () => this.download("jan-aushadhi-mrp-list.csv", "text/csv", page.csv()));
    this.$("download-json").addEventListener("click", () => this.download("jan-aushadhi-mrp-list.json", "application/json", `${JSON.stringify(page.snapshot)}\n`));
    this.$("info-hash").textContent = info.sha256;
    this.$("info-source").textContent = info.source;
    this.$("info-source").href = info.source;
    this.translate();
  }

  /**
   * Put the current language into every marked element and redraw what the page fills in.
   */
  translate() {
    this.i18n.apply(this.doc);
    this.$("lang").value = this.i18n.language;
    if (!this.page) {
      return;
    }
    const info = this.page.info();
    this.$("info-date").textContent = this.date(info.capturedAt);
    this.$("info-rows").textContent = this.t("pl.file.rowsValue", { count: info.count, priced: info.priced, unpriced: info.unpriced });
    this.renderGroups(info);
    this.renderTable();
    this.$("verify-result").textContent = "";
  }

  date(iso) {
    const [year, month, day] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat(`${this.i18n.language}-IN`, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
  }

  renderGroups(info) {
    const list = this.$("groups");
    list.replaceChildren(...info.groups.map((group) => this.el("li", { text: `${group.name}: ${group.rows}` })));
  }

  /**
   * Draw the rows for the current search.
   */
  renderTable() {
    const query = this.$("query").value.trim();
    const body = this.$("rows");
    body.replaceChildren();
    const status = this.$("table-status");
    status.className = "hint";
    if (!query) {
      status.textContent = this.t("pl.browse.start");
      this.$("more").hidden = true;
      return;
    }
    const found = this.page.search(query, this.limit);
    for (const row of found.rows) {
      const cell = (key, text, extra = "") => this.el("td", { class: extra, text, attrs: { "data-label": this.t(key) } });
      body.append(this.el("tr", {},
        cell("col.code", String(row.code)), cell("col.name", row.name), cell("col.pack", row.pack),
        cell("col.mrp", row.mrp === null ? this.t("row.nomrp") : RUPEE.format(row.mrp), "num"), cell("fact.group", row.group)));
    }
    status.textContent = found.shown === 0 ? this.t("pl.browse.none", { query }) : this.t("pl.browse.shown", { n: found.shown, query });
    this.$("more").hidden = found.shown < this.limit;
  }

  /**
   * Recompute the hash in the browser and say whether it matches.
   */
  async verify() {
    const out = this.$("verify-result");
    out.textContent = this.t("pl.verifying");
    const result = await this.page.verify();
    out.textContent = result.ok
      ? this.t("pl.verified", { hash: result.actual })
      : this.t("pl.mismatch", { expected: result.expected, actual: result.actual });
  }

  /**
   * Offer a file for download.
   *
   * :param name: The file name.
   * :param type: The MIME type.
   * :param text: The content.
   */
  download(name, type, text) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = this.el("a", { attrs: { href: url, download: name } });
    this.doc.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
}
