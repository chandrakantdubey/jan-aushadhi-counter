// Draws the price-list page in index.html. All text goes in with textContent.

const RUPEE = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * The page's drawing code.
 */
export class ListView {
  /**
   * Create the view.
   *
   * :param doc: The document.
   */
  constructor(doc) {
    this.doc = doc;
    this.page = null;
    this.limit = 20;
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
    this.$("info-date").textContent = this.date(info.capturedAt);
    this.$("info-rows").textContent = `${info.count} rows, ${info.priced} with an MRP, ${info.unpriced} with none yet`;
    this.$("info-hash").textContent = info.sha256;
    this.$("info-source").textContent = info.source;
    this.$("info-source").href = info.source;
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
    this.renderGroups(info);
    this.renderTable();
  }

  date(iso) {
    const [year, month, day] = iso.split("-").map(Number);
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${day} ${names[month - 1]} ${year}`;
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
      status.textContent = "Type a salt, a drug code or a group to see rows. The whole list is in the downloads below.";
      this.$("more").hidden = true;
      return;
    }
    const found = this.page.search(query, this.limit);
    for (const row of found.rows) {
      body.append(this.el("tr", {},
        this.el("td", { text: String(row.code) }), this.el("td", { text: row.name }), this.el("td", { text: row.pack }),
        this.el("td", { text: row.mrp === null ? "No MRP yet" : RUPEE.format(row.mrp) }), this.el("td", { text: row.group })));
    }
    status.textContent = found.shown === 0 ? `No row matches "${query}".` : `Showing ${found.shown} rows for "${query}".`;
    this.$("more").hidden = found.shown < this.limit;
  }

  /**
   * Recompute the hash in the browser and say whether it matches.
   */
  async verify() {
    const out = this.$("verify-result");
    out.textContent = "Checking...";
    const result = await this.page.verify();
    out.textContent = result.ok
      ? `The rows in this page hash to ${result.actual}. This matches the recorded hash.`
      : `Mismatch. Recorded ${result.expected}, computed ${result.actual}.`;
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
