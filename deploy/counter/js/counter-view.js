// Draws the counter in index.html and wires its form, buttons and dialogs to CounterPage.
// All text goes in with textContent, so no list value is ever read as HTML.
import { Basket } from "./basket.js";
import { Links } from "./links.js";
import { PartnerClient } from "./partner.js";
import { PhotoReader } from "./photo.js";

/**
 * Formatting for rupees, dates and the share text, in the page language.
 */
export class Format {
  constructor(i18n) {
    this.i18n = i18n;
  }

  rupees(amount) {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  }

  date(iso) {
    const [year, month, day] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat(`${this.i18n.language}-IN`, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
  }

  gapSentence(gap) {
    const t = this.i18n.t.bind(this.i18n);
    if (gap.gap === 0) {
      return t("gap.same");
    }
    const values = { amount: this.rupees(Math.abs(gap.gap)), share: t("gap.share", { percent: Math.abs(gap.percent) }) };
    return t(gap.gap > 0 ? "gap.above" : "gap.below", values);
  }

  /**
   * The text of a saved list, for sharing.
   *
   * :param entries: Saved entries.
   * :param totals: Basket.totals().
   * :param date: The list's capture date.
   * :return: Plain text with one line per medicine.
   */
  listText(entries, totals, date) {
    const t = this.i18n.t.bind(this.i18n);
    const lines = [t("share.title", { date: this.date(date) }), ""];
    for (const entry of entries) {
      const parts = [t("share.line", { name: entry.name, pack: entry.pack, mrp: this.rupees(entry.mrp) })];
      if (entry.typed !== null) {
        parts.push(t("share.strip", { typed: this.rupees(entry.typed) }));
      }
      lines.push(parts.join(", "));
    }
    if (totals.counted > 0) {
      lines.push("", t("share.total", { official: this.rupees(totals.official), typed: this.rupees(totals.typed), year: this.rupees(totals.year) }));
    }
    lines.push("", t("share.footer", { date: this.date(date) }));
    return lines.join("\n");
  }
}

/**
 * The page's drawing code.
 */
export class CounterView {
  /**
   * Create the view.
   *
   * :param doc: The document.
   * :param page: The CounterPage.
   * :param i18n: The I18n instance.
   * :param options: {partnerOrigin, engine, manifest}.
   */
  constructor(doc, page, i18n, options = {}) {
    this.doc = doc;
    this.page = page;
    this.i18n = i18n;
    this.format = new Format(i18n);
    this.partnerOrigin = options.partnerOrigin ?? null;
    this.options = options;
    this.brandResults = [];
    this.brandActive = -1;
    this.brandTimer = null;
    this.shared = null;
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
   * Wire events and draw the first screen.
   */
  mount() {
    this.$("lang").value = this.i18n.language;
    this.$("lang").addEventListener("change", () => this.i18n.set(this.$("lang").value));
    this.i18n.subscribe(() => this.translate());
    this.$("strip-form").addEventListener("submit", (event) => {
      event.preventDefault();
      this.submit();
    });
    this.$("sample").addEventListener("click", () => {
      this.page.useSample();
      this.afterLookup();
    });
    this.$("reset").addEventListener("click", () => {
      this.page.reset();
      this.$("salt").focus();
    });
    this.$("open-brand").addEventListener("click", () => this.toggleDrawer("brand"));
    this.$("open-photo").addEventListener("click", () => this.toggleDrawer("photo"));
    this.mountBrand();
    this.$("photo").addEventListener("change", () => this.readPhoto());
    this.$("clear-saved").addEventListener("click", () => this.confirmClear());
    this.$("print-list").addEventListener("click", () => globalThis.print?.());
    this.$("share-text").addEventListener("click", () => this.shareText());
    this.$("share-whatsapp").addEventListener("click", () => this.shareWhatsapp());
    this.$("copy-list-link").addEventListener("click", () => this.copyLink(Links.encodeList(this.page.saved), "saved-status"));
    this.$("shared-add").addEventListener("click", () => this.addShared());
    this.$("shared-close").addEventListener("click", () => this.closeShared());
    this.page.subscribe(() => this.render());
    this.translate();
  }

  /**
   * Put the current language into every marked element and redraw.
   */
  translate() {
    this.page.language = this.i18n.language;
    this.i18n.apply(this.doc);
    this.$("lang").value = this.i18n.language;
    this.render();
  }

  toggleDrawer(which) {
    for (const name of ["brand", "photo"]) {
      const open = name === which && this.$(`${name}-panel`).hidden;
      this.$(`${name}-panel`).hidden = !open;
      this.$(`open-${name}`).setAttribute("aria-expanded", String(open));
      if (open) {
        this.$(name).focus();
      }
    }
  }

  /**
   * Read the form and look the strip up.
   */
  submit() {
    this.page.lookup({
      salt: this.$("salt").value,
      strength: this.$("strength").value,
      pack: this.$("pack").value,
      price: this.$("price").value,
      perMonth: this.$("per-month").value,
    });
    this.afterLookup();
  }

  afterLookup() {
    this.$("result").focus();
  }

  // Brand search

  mountBrand() {
    const input = this.$("brand");
    input.addEventListener("input", () => {
      clearTimeout(this.brandTimer);
      this.brandTimer = setTimeout(() => this.searchBrand(), 180);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        this.setActive((this.brandActive + step + this.brandResults.length) % Math.max(1, this.brandResults.length));
      } else if (event.key === "Enter" && this.brandActive >= 0) {
        event.preventDefault();
        this.chooseBrand(this.brandActive);
      } else if (event.key === "Escape") {
        this.closeBrandList();
      }
    });
    this.$("brand-list").addEventListener("mousedown", (event) => event.preventDefault());
  }

  async searchBrand() {
    const status = this.$("brand-status");
    const query = this.$("brand").value;
    if (query.trim().length < 2) {
      this.closeBrandList();
      status.textContent = this.t("brand.hint");
      return;
    }
    status.textContent = this.t("brand.loading");
    try {
      const outcome = await this.page.searchBrands(query);
      if (query !== this.$("brand").value) {
        return;
      }
      if (!outcome.ok) {
        throw new Error(outcome.reason);
      }
      this.brandResults = outcome.brands;
      this.drawBrandList();
      status.textContent = outcome.brands.length === 0 ? this.t("brand.none") : this.t("brand.hint");
    } catch (error) {
      console.error("Brand search failed", error);
      this.closeBrandList();
      status.textContent = this.t("brand.error");
    }
  }

  drawBrandList() {
    const list = this.$("brand-list");
    list.replaceChildren();
    this.brandActive = -1;
    this.brandResults.forEach((brand, index) => {
      const sub = [brand.salt, brand.strength, brand.pack].filter(Boolean).join(" · ");
      const item = this.el("li", { attrs: { role: "option", id: `brand-opt-${index}`, "aria-selected": "false" } }, this.el("span", { text: brand.name }));
      if (brand.discontinued) {
        item.append(this.el("span", { class: "tag", text: this.t("brand.discontinued") }));
      }
      item.append(this.el("span", { class: "sub", text: sub }));
      item.addEventListener("click", () => this.chooseBrand(index));
      list.append(item);
    });
    list.hidden = this.brandResults.length === 0;
    this.$("brand").setAttribute("aria-expanded", String(!list.hidden));
  }

  setActive(index) {
    this.brandActive = index;
    this.brandResults.forEach((_, at) => this.$(`brand-opt-${at}`).setAttribute("aria-selected", String(at === index)));
    this.$("brand").setAttribute("aria-activedescendant", index >= 0 ? `brand-opt-${index}` : "");
  }

  closeBrandList() {
    this.brandResults = [];
    this.brandActive = -1;
    this.$("brand-list").hidden = true;
    this.$("brand").setAttribute("aria-expanded", "false");
  }

  chooseBrand(index) {
    const brand = this.brandResults[index];
    this.closeBrandList();
    this.$("brand").value = brand.name;
    this.page.fillFromBrand(brand);
    this.$("price").focus();
  }

  // Photo

  async readPhoto() {
    const file = this.$("photo").files?.[0];
    const status = this.$("photo-status");
    if (!file) {
      return;
    }
    status.textContent = this.t("photo.reading");
    const outcome = await PhotoReader.read({
      file,
      engine: this.options.engine?.(),
      manifest: this.options.manifest?.(),
      model: this.options.engine?.()?.modelOverride || "alibaba/qwen3.8-flash",
    });
    this.$("photo").value = "";
    if (!outcome.ok) {
      status.textContent = outcome.code === "nokey" ? this.t("photo.nokey") : outcome.code === "empty" ? this.t("photo.empty") : this.t("photo.failed", { reason: outcome.reason });
      return;
    }
    status.textContent = this.t("photo.hint");
    this.page.fillFromPhoto(outcome.fields);
    this.$("strength").focus();
  }

  // Rendering

  render() {
    const state = this.page.getState();
    for (const [id, key] of [["salt", "salt"], ["strength", "strength"], ["pack", "pack"], ["price", "price"], ["per-month", "perMonth"]]) {
      const input = this.$(id);
      if (input.value !== state.form[key]) {
        input.value = state.form[key];
      }
    }
    const banner = this.$("fill-banner");
    banner.hidden = !state.fill;
    if (state.fill) {
      banner.textContent = state.fill.source === "brand" ? this.t("brand.filled", { name: state.fill.name }) : this.t("photo.filled");
    }
    if (state.list) {
      this.$("list-line").textContent = this.t("about.list", { date: this.format.date(state.list.capturedAt), count: state.list.count, priced: state.list.priced });
    }
    this.renderResult(state);
    this.renderSaved(state);
    this.renderShared();
    this.renderBrandCount();
  }

  renderBrandCount() {
    const info = this.page.brands?.info();
    this.$("brand-count").textContent = info ? this.t("brand.count", { n: info.count.toLocaleString("en-IN") }) : "";
  }

  renderResult(state) {
    const box = this.$("result");
    box.replaceChildren();
    if (!state.answer) {
      box.append(this.el("p", { class: "empty", text: this.t("result.empty") }), this.el("p", { class: "hint", text: this.t("result.emptyHint") }));
      return;
    }
    const answer = state.answer;
    if (state.sample) {
      box.append(this.el("p", { class: "badge sample", text: this.t("result.sample") }));
    }
    const draw = {
      exact: () => this.drawExact(answer, state),
      no_price: () => this.drawNoPrice(answer),
      choose: () => this.drawRows(answer, "choose.title", this.t("choose.sentence")),
      pack_missing: () => this.drawRows(answer, "pack.title", this.t("pack.sentence", { pack: answer.query.pack })),
      strength_missing: () => this.drawRows(answer, "strength.title", this.t("strength.sentence")),
      variant_only: () => this.drawRows(answer, "variant.title", this.t("variant.sentence")),
      miss: () => this.drawMiss(answer),
      invalid: () => this.drawInvalid(answer),
    }[answer.status];
    draw();
  }

  drawExact(answer, state) {
    const box = this.$("result");
    const { row, gap, month } = answer;
    box.append(
      this.el("p", { class: "badge ok", text: this.t("result.matched") }),
      this.el("p", { class: "mrp", text: this.format.rupees(row.mrp) }),
      this.el("p", { class: "mrp-label", text: this.t("result.mrpFor", { pack: row.pack }) }),
      this.factList([
        [this.t("fact.code"), String(row.code)],
        [this.t("fact.name"), row.name],
        [this.t("fact.pack"), row.pack],
        [this.t("fact.group"), row.group],
        [this.t("fact.captured"), this.format.date(answer.list.capturedAt)],
      ]),
    );
    if (gap) {
      box.append(this.el("p", { class: "gap", text: this.t("gap.line", { typed: this.format.rupees(gap.typed), sentence: this.format.gapSentence(gap) }) }));
    } else {
      box.append(this.el("p", { class: "hint", text: this.t("gap.add") }));
    }
    if (month) {
      let line = this.t("month.official", { n: month.perMonth, official: this.format.rupees(month.official) });
      if (month.typed !== null) {
        line += `, ${this.t("month.typed", { typed: this.format.rupees(month.typed), diff: this.format.rupees(Math.abs(month.typed - month.official)) })}`;
      }
      box.append(this.el("p", { class: "month", text: `${line}.` }));
    }
    for (const code of answer.noteCodes) {
      box.append(this.el("p", { class: "note", text: this.t(`note.${code}`) }));
    }
    if (answer.related.length > 0) {
      box.append(this.rowsTable(answer.related, this.t("related.caption"), false));
    }
    const save = this.el("button", { class: "primary", text: this.t("basket.save"), attrs: { type: "button" } });
    save.addEventListener("click", () => {
      const outcome = this.page.saveCurrent();
      this.announce(outcome.ok ? this.t("basket.saved") : this.saveReason(outcome));
    });
    const link = this.el("button", { class: "secondary", text: this.t("share.resultLink"), attrs: { type: "button" } });
    link.addEventListener("click", () => this.copyLink(Links.encodeQuery(this.page.form), "result"));
    box.append(this.el("div", { class: "actions" }, save, link), this.partnerBlock(answer, state));
  }

  saveReason(outcome) {
    return { duplicate: this.t("basket.duplicate"), full: this.t("basket.full", { n: 50 }), not_exact: this.t("basket.notExact") }[outcome.code] ?? outcome.reason;
  }

  drawNoPrice(answer) {
    const row = answer.row;
    this.$("result").append(
      this.el("p", { class: "badge warn", text: this.t("noprice.title") }),
      this.el("p", { class: "note", text: this.t("noprice.sentence") }),
      this.factList([
        [this.t("fact.code"), String(row.code)],
        [this.t("fact.name"), row.name],
        [this.t("fact.pack"), row.pack],
        [this.t("fact.group"), row.group],
        [this.t("fact.captured"), this.format.date(answer.list.capturedAt)],
      ]),
    );
  }

  drawRows(answer, titleKey, sentence) {
    const box = this.$("result");
    box.append(this.el("h3", { text: this.t(titleKey) }), this.el("p", { text: sentence }), this.rowsTable(answer.rows, null, true));
    if (answer.moreRows > 0) {
      box.append(this.el("p", { class: "hint", text: this.t("row.more", { n: answer.moreRows }) }));
    }
  }

  drawMiss(answer) {
    const box = this.$("result");
    box.append(this.el("h3", { text: this.t("miss.title") }), this.el("p", { text: this.t("miss.sentence") }));
    if (answer.suggestions.length > 0) {
      box.append(this.el("p", { text: this.t("miss.similar") }), this.rowsTable(answer.suggestions, null, true));
    }
  }

  drawInvalid(answer) {
    const key = `invalid.${answer.reasonCode}`;
    const text = this.t(key, answer.reasonArgs ?? {});
    this.$("result").append(this.el("h3", { text: this.t("invalid.title") }), this.el("p", { class: "error", text: text === key ? answer.reason : text }));
  }

  factList(pairs) {
    const list = this.el("dl", { class: "facts" });
    for (const [label, value] of pairs) {
      list.append(this.el("dt", { text: label }), this.el("dd", { text: value }));
    }
    return list;
  }

  rowsTable(rows, caption, pickable) {
    const table = this.el("table", { class: "stack" });
    if (caption) {
      table.append(this.el("caption", { text: caption }));
    }
    const head = this.el("tr");
    for (const key of ["col.code", "col.name", "col.pack", "col.mrp"]) {
      head.append(this.el("th", { text: this.t(key), attrs: { scope: "col" } }));
    }
    if (pickable) {
      head.append(this.el("th", { attrs: { scope: "col" } }, this.el("span", { class: "sr", text: this.t("row.use") })));
    }
    table.append(this.el("thead", {}, head));
    const body = this.el("tbody");
    for (const row of rows) {
      const line = this.el("tr", {},
        this.cell("col.code", String(row.code)), this.cell("col.name", row.name), this.cell("col.pack", row.pack),
        this.cell("col.mrp", row.mrp === null ? this.t("row.nomrp") : this.format.rupees(row.mrp), "num"));
      if (pickable) {
        const button = this.el("button", { class: "secondary small", text: this.t("row.use"), attrs: { type: "button", "aria-label": `${this.t("row.use")}: ${row.code}, ${row.name}, ${row.pack}` } });
        button.addEventListener("click", () => {
          this.page.pick(row.code);
          this.afterLookup();
        });
        line.append(this.el("td", {}, button));
      }
      body.append(line);
    }
    table.append(body);
    return this.el("div", { class: "table-wrap" }, table);
  }

  cell(labelKey, text, extra = "") {
    return this.el("td", { class: extra, text, attrs: { "data-label": this.t(labelKey) } });
  }

  // Second origin

  partnerBlock(answer, state) {
    const block = this.el("div", { class: "partner" }, this.el("h3", { text: this.t("partner.heading") }));
    const partner = state.partner;
    if (partner.status === "agreed" || partner.status === "differs") {
      const row = partner.theirs.row;
      block.append(
        this.el("p", { class: partner.status === "agreed" ? "badge ok" : "badge warn", text: this.t(partner.status === "agreed" ? "partner.agreed" : "partner.differs") }),
        this.factList([
          [this.t("partner.itsRow"), row ? this.t("partner.itsRowValue", { code: row.code, pack: row.pack, mrp: row.mrp === null ? this.t("row.nomrp") : this.format.rupees(row.mrp) }) : this.t("partner.noRow")],
          [this.t("partner.itsList"), partner.theirs.capturedAt ? this.t("partner.itsListValue", { date: this.format.date(partner.theirs.capturedAt) }) : "-"],
          [this.t("partner.sameFile"), this.t(partner.listSame ? "partner.yes" : "partner.no")],
        ]),
      );
    } else if (partner.status === "unavailable") {
      block.append(this.el("p", { class: "badge warn", text: this.t("partner.unavailable") }),
        this.el("p", { class: "note", text: this.t("partner.unavailableNote", { date: this.format.date(answer.list.capturedAt) }) }));
    } else if (partner.status === "declined") {
      block.append(this.el("p", { class: "note", text: this.t("partner.declined") }));
    }
    if (this.partnerOrigin) {
      const button = this.el("button", { class: "secondary", text: this.t("partner.ask"), attrs: { type: "button", id: "ask-partner" } });
      button.disabled = state.partner.status === "asking";
      button.addEventListener("click", () => this.askPartner(answer));
      block.append(this.el("p", { class: "hint", text: this.t("partner.hint", { host: new URL(this.partnerOrigin).host }) }), this.el("div", { class: "actions" }, button));
    }
    return block;
  }

  async askPartner(answer) {
    const query = { salt: answer.query.salt, strength: answer.query.strength, pack: answer.query.pack };
    const request = PartnerClient.requestText(query);
    const host = new URL(this.partnerOrigin).host;
    this.$("peer-sentence").textContent = this.t("peer.sentence", { salt: query.salt, host });
    this.$("peer-site").textContent = this.partnerOrigin;
    this.$("peer-request").textContent = request;
    const choice = await this.openDialog(this.$("peer-dialog"), "peer-title", [["peer-allow", "allow"], ["peer-decline", "decline"]]);
    if (choice !== "allow") {
      this.page.setPartner({ status: "declined" });
      return;
    }
    this.page.setPartner({ status: "asking" });
    try {
      const theirs = await PartnerClient.lookupRow(this.partnerOrigin, query);
      this.page.setPartner(PartnerClient.compare(this.page.result, theirs));
    } catch (error) {
      console.error("The price-list site did not answer", error);
      this.page.setPartner({ status: "unavailable" });
    }
  }

  // My medicines

  renderSaved(state) {
    const box = this.$("saved-list");
    box.replaceChildren();
    if (state.saved.length === 0) {
      box.append(this.el("p", { class: "empty", text: this.t("basket.empty") }));
    } else {
      box.append(this.entriesTable(state.saved, true));
    }
    this.renderTotals(this.$("saved-totals"), state.saved, state.totals);
    for (const id of ["clear-saved", "print-list", "share-text", "share-whatsapp", "copy-list-link"]) {
      this.$(id).disabled = state.saved.length === 0;
    }
  }

  entriesTable(entries, removable) {
    const table = this.el("table", { class: "stack" });
    const head = this.el("tr");
    for (const key of ["col.name2", "col.pack", "col.official", "col.strip", "col.month"]) {
      head.append(this.el("th", { text: this.t(key), attrs: { scope: "col" } }));
    }
    if (removable) {
      head.append(this.el("th", { attrs: { scope: "col" } }, this.el("span", { class: "sr", text: this.t("col.remove") })));
    }
    table.append(this.el("thead", {}, head));
    const body = this.el("tbody");
    entries.forEach((entry, index) => {
      const line = this.el("tr", {},
        this.cell("col.name2", entry.name), this.cell("col.pack", entry.pack), this.cell("col.official", this.format.rupees(entry.mrp), "num"),
        this.cell("col.strip", entry.typed === null ? this.t("basket.notEntered") : this.format.rupees(entry.typed), "num"),
        this.cell("col.month", entry.perMonth === null ? this.t("basket.notEntered") : String(entry.perMonth), "num"));
      if (removable) {
        const button = this.el("button", { class: "plain small", text: this.t("col.remove"), attrs: { type: "button", "aria-label": `${this.t("col.remove")}: ${entry.name}` } });
        button.addEventListener("click", () => this.page.remove(index));
        line.append(this.el("td", {}, button));
      }
      body.append(line);
    });
    table.append(body);
    return this.el("div", { class: "table-wrap" }, table);
  }

  renderTotals(box, entries, totals) {
    box.replaceChildren();
    if (entries.length === 0) {
      return;
    }
    if (totals.counted === 0) {
      box.append(this.el("p", { class: "hint", text: this.t("totals.none") }));
      return;
    }
    const stat = (key, value, hot) => this.el("div", { class: hot ? "stat hot" : "stat" }, this.el("span", { class: "label", text: this.t(key) }), this.el("span", { class: "value", text: this.format.rupees(value) }));
    box.append(
      this.el("h3", { text: this.t("totals.heading") }),
      this.el("div", { class: "totals" }, stat("totals.official", totals.official), stat("totals.strip", totals.typed), stat("totals.month", totals.month, true), stat("totals.year", totals.year, true)),
    );
    if (totals.left > 0) {
      box.append(this.el("p", { class: "hint", text: this.t("totals.left", { n: totals.left }) }));
    }
  }

  say(text, id = "saved-status") {
    this.$(id).textContent = text;
  }

  listShareText() {
    const state = this.page.getState();
    return this.format.listText(state.saved, state.totals, state.list.capturedAt);
  }

  async shareText() {
    const text = this.listShareText();
    try {
      if (globalThis.navigator?.share) {
        await globalThis.navigator.share({ text });
        return;
      }
      await globalThis.navigator.clipboard.writeText(text);
      this.say(this.t("share.copied"));
    } catch (error) {
      if (error?.name !== "AbortError") {
        console.error("Could not share the list", error);
      }
    }
  }

  shareWhatsapp() {
    const url = `https://wa.me/?text=${encodeURIComponent(this.listShareText())}`;
    globalThis.open?.(url, "_blank", "noopener,noreferrer");
  }

  async copyLink(fragment, where) {
    const base = `${globalThis.location.origin}${globalThis.location.pathname}`;
    try {
      await globalThis.navigator.clipboard.writeText(`${base}#${fragment}`);
      if (where === "result") {
        this.announce(this.t("share.copied"));
      } else {
        this.say(this.t("share.linkCopied"), where);
      }
    } catch (error) {
      console.error("Could not copy the link", error);
    }
  }

  // Shared lists

  /**
   * Show a list that came in a link. Nothing is saved until the visitor adds it.
   *
   * :param items: Decoded link items.
   */
  showShared(items) {
    this.shared = this.page.resolveList(items);
    this.renderShared();
    this.$("shared").scrollIntoView?.();
  }

  renderShared() {
    const section = this.$("shared");
    section.hidden = !this.shared || this.shared.entries.length === 0;
    if (section.hidden) {
      return;
    }
    const box = this.$("shared-list");
    box.replaceChildren(this.entriesTable(this.shared.entries, false));
    if (this.shared.unknown > 0) {
      box.append(this.el("p", { class: "hint", text: this.t("shared.unknown", { n: this.shared.unknown }) }));
    }
    this.renderTotals(this.$("shared-totals"), this.shared.entries, Basket.totals(this.shared.entries));
  }

  addShared() {
    this.page.addEntries(this.shared.entries);
    this.closeShared();
    this.say(this.t("basket.saved"));
  }

  closeShared() {
    this.shared = null;
    this.renderShared();
  }

  // Dialogs

  async confirmClear() {
    const check = this.page.checkClear();
    if (!check.ok) {
      this.say(this.t("clear.none"));
      return;
    }
    this.$("clear-sentence").textContent = this.t("clear.sentence", { n: check.count, rows: this.t(check.count === 1 ? "clear.rowOne" : "clear.rowMany") });
    const choice = await this.openDialog(this.$("clear-dialog"), "clear-title", [["clear-confirm", "confirm"], ["clear-cancel", "cancel"]]);
    if (choice === "confirm") {
      this.say(this.page.clearSaved(check.count).ok ? this.t("clear.done") : this.t("clear.changed"));
    }
  }

  openDialog(dialog, titleId, choices) {
    return new Promise((resolve) => {
      const cleanups = [];
      const finish = (value) => {
        cleanups.forEach((cleanup) => cleanup());
        if (dialog.open) {
          dialog.close();
        }
        resolve(value);
      };
      for (const [id, value] of choices) {
        const button = this.$(id);
        const handler = () => finish(value);
        button.addEventListener("click", handler);
        cleanups.push(() => button.removeEventListener("click", handler));
      }
      const escape = (event) => {
        event.preventDefault();
        finish(choices[choices.length - 1][1]);
      };
      dialog.addEventListener("cancel", escape);
      cleanups.push(() => dialog.removeEventListener("cancel", escape));
      dialog.showModal();
      this.$(titleId).focus();
    });
  }

  announce(text) {
    const box = this.$("result");
    box.querySelector(".announce")?.remove();
    box.append(this.el("p", { class: "announce note", text }));
  }
}
