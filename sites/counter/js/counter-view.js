// Draws the counter in index.html and wires its form, buttons and dialogs to CounterPage.
// All text goes in with textContent, so no list value is ever read as HTML.
import { PartnerClient } from "./partner.js";

const RUPEE = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Formatting helpers for rupees and the list date.
 */
export class Format {
  /**
   * Format rupees.
   *
   * :param amount: A number.
   * :return: Text such as "₹10.32".
   */
  static rupees(amount) {
    return RUPEE.format(amount);
  }

  /**
   * Format a YYYY-MM-DD date for reading.
   *
   * :param iso: The date.
   * :return: Text such as "30 Dec 2026".
   */
  static date(iso) {
    const [year, month, day] = iso.split("-").map(Number);
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${day} ${names[month - 1]} ${year}`;
  }

  /**
   * Describe a gap between the strip price and the official MRP.
   *
   * :param gap: {gap, percent} from the matcher.
   * :return: A sentence.
   */
  static gapSentence(gap) {
    if (gap.gap === 0) {
      return "The strip price is the same as the official MRP.";
    }
    const amount = Format.rupees(Math.abs(gap.gap));
    const share = `${Math.abs(gap.percent)}% of the strip price`;
    return gap.gap > 0
      ? `The strip price is ${amount} above the official MRP (${share}).`
      : `The strip price is ${amount} below the official MRP (${share}).`;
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
   * :param options: {partnerOrigin} the second site's origin, or null.
   */
  constructor(doc, page, options = {}) {
    this.doc = doc;
    this.page = page;
    this.partnerOrigin = options.partnerOrigin ?? null;
    this.asking = false;
  }

  /**
   * Find an element by id.
   *
   * :param id: The element id.
   * :return: The element.
   */
  $(id) {
    return this.doc.getElementById(id);
  }

  /**
   * Create an element with text and attributes.
   *
   * :param tag: The tag name.
   * :param props: {class, text, attrs}.
   * :param children: Child nodes.
   * :return: The new element.
   */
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
    this.$("clear-saved").addEventListener("click", () => this.confirmClear());
    this.page.subscribe(() => this.render());
    this.render();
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

  /**
   * Move focus to the answer, so a screen reader reads it.
   */
  afterLookup() {
    this.$("result").focus();
  }

  /**
   * Redraw the form values, the answer, the saved rows and the list line.
   */
  render() {
    const state = this.page.getState();
    for (const [id, key] of [["salt", "salt"], ["strength", "strength"], ["pack", "pack"], ["price", "price"], ["per-month", "perMonth"]]) {
      const input = this.$(id);
      if (input.value !== state.form[key]) {
        input.value = state.form[key];
      }
    }
    if (state.list) {
      this.$("list-line").textContent = `The list was captured on ${Format.date(state.list.capturedAt)}. It has ${state.list.count} rows, ${state.list.priced} with an MRP.`;
    }
    this.renderResult(state);
    this.renderSaved(state);
  }

  /**
   * Draw the answer for the current status.
   *
   * :param state: The page state.
   */
  renderResult(state) {
    const box = this.$("result");
    box.replaceChildren();
    if (!state.answer) {
      box.append(
        this.el("p", { class: "empty", text: "Nothing has been looked up yet." }),
        this.el("p", { class: "hint", text: "Fill in the strip above, or use the sample strip to see how an answer reads." }),
      );
      return;
    }
    const answer = state.answer;
    if (state.sample) {
      box.append(this.el("p", { class: "badge sample", text: "Sample strip. The price on it is made up." }));
    }
    const draw = {
      exact: () => this.drawExact(answer, state),
      no_price: () => this.drawNoPrice(answer),
      choose: () => this.drawRows(answer, "Pick the row that matches your strip", "More than one row fits, or a detail was left blank. The counter does not guess: pick the strength and pack printed on your strip."),
      pack_missing: () => this.drawRows(answer, "This pack is not on the list", `The list has this salt and strength, but not in the pack you typed (${answer.query.pack}). These are the packs it has.`),
      strength_missing: () => this.drawRows(answer, "This strength is not on the list", "The list has this salt, but not in the strength you typed. These are the strengths it has."),
      variant_only: () => this.drawRows(answer, "Only another release type or form is listed", "The list has this salt and strength only as a different release type or form from the one typed. Check which one your strip says."),
      miss: () => this.drawMiss(answer),
      invalid: () => this.drawInvalid(answer),
    }[answer.status];
    draw();
  }

  drawExact(answer, state) {
    const box = this.$("result");
    const { row, gap, month } = answer;
    box.append(
      this.el("p", { class: "badge ok", text: "Matched one official row" }),
      this.el("p", { class: "mrp", text: Format.rupees(row.mrp) }),
      this.el("p", { class: "mrp-label", text: `Official MRP for ${row.pack}` }),
      this.factList([
        ["Drug code", String(row.code)],
        ["Generic name", row.name],
        ["Pack", row.pack],
        ["Group", row.group],
        ["List captured", Format.date(answer.list.capturedAt)],
      ]),
    );
    if (gap) {
      box.append(this.el("p", { class: "gap", text: `Strip price ${Format.rupees(gap.typed)}. ${Format.gapSentence(gap)}` }));
    } else {
      box.append(this.el("p", { class: "hint", text: "Add the price on the strip to see the rupee gap." }));
    }
    if (month) {
      const parts = [`For ${month.perMonth} units a month: ${Format.rupees(month.official)} at the official MRP`];
      if (month.typed !== null) {
        parts.push(`${Format.rupees(month.typed)} at the strip price, a difference of ${Format.rupees(Math.abs(month.typed - month.official))}`);
      }
      box.append(this.el("p", { class: "month", text: `${parts.join(", ")}.` }));
    }
    for (const note of answer.notes) {
      box.append(this.el("p", { class: "note", text: note }));
    }
    if (answer.related.length > 0) {
      box.append(this.rowsTable(answer.related, "Same salt and strength in another release type or form", false));
    }
    box.append(this.partnerBlock(answer, state));
    const save = this.el("button", { class: "secondary", text: "Save this row", attrs: { type: "button" } });
    save.addEventListener("click", () => {
      const outcome = this.page.saveCurrent();
      this.announce(outcome.ok ? "Row saved in this browser." : outcome.reason);
    });
    box.append(this.el("div", { class: "actions" }, save));
  }

  drawNoPrice(answer) {
    const box = this.$("result");
    const row = answer.row;
    box.append(
      this.el("p", { class: "badge warn", text: "On the list, with no MRP yet" }),
      this.el("p", { class: "note", text: "The official list shows no MRP for this product. The list says such products are still under process, so the counter shows no price and no gap." }),
      this.factList([
        ["Drug code", String(row.code)],
        ["Generic name", row.name],
        ["Pack", row.pack],
        ["Group", row.group],
        ["List captured", Format.date(answer.list.capturedAt)],
      ]),
    );
  }

  drawRows(answer, title, sentence) {
    const box = this.$("result");
    box.append(this.el("h3", { text: title }), this.el("p", { text: sentence }));
    box.append(this.rowsTable(answer.rows, null, true));
    if (answer.moreRows > 0) {
      box.append(this.el("p", { class: "hint", text: `${answer.moreRows} more rows are not shown. Add the strength and pack to narrow the list.` }));
    }
  }

  drawMiss(answer) {
    const box = this.$("result");
    box.append(
      this.el("h3", { text: "This salt is not on the list" }),
      this.el("p", { text: "No row on the list names this salt. A brand name alone is not matched, so read the salt printed on the strip." }),
    );
    if (answer.suggestions.length > 0) {
      box.append(this.el("p", { text: "These names on the list look similar. They are not a match until you pick one." }));
      box.append(this.rowsTable(answer.suggestions, null, true));
    }
  }

  drawInvalid(answer) {
    this.$("result").append(this.el("h3", { text: "The form needs a change" }), this.el("p", { class: "error", text: answer.reason }));
  }

  /**
   * Build a definition list.
   *
   * :param pairs: [label, value] pairs.
   * :return: The list element.
   */
  factList(pairs) {
    const list = this.el("dl", { class: "facts" });
    for (const [label, value] of pairs) {
      list.append(this.el("dt", { text: label }), this.el("dd", { text: value }));
    }
    return list;
  }

  /**
   * Build a table of list rows.
   *
   * :param rows: List rows.
   * :param caption: Optional caption.
   * :param pickable: True to add a button that chooses the row.
   * :return: A scrollable wrapper holding the table.
   */
  rowsTable(rows, caption, pickable) {
    const table = this.el("table");
    if (caption) {
      table.append(this.el("caption", { text: caption }));
    }
    const head = this.el("tr");
    for (const title of ["Code", "Generic name", "Pack", "MRP", ...(pickable ? [""] : [])]) {
      head.append(this.el("th", { text: title, attrs: { scope: "col" } }));
    }
    table.append(this.el("thead", {}, head));
    const body = this.el("tbody");
    for (const row of rows) {
      const line = this.el("tr", {}, this.el("td", { text: String(row.code) }), this.el("td", { text: row.name }), this.el("td", { text: row.pack }),
        this.el("td", { text: row.mrp === null ? "No MRP yet" : Format.rupees(row.mrp) }));
      if (pickable) {
        const button = this.el("button", { class: "secondary small", text: "Use this row", attrs: { type: "button", "aria-label": `Use drug code ${row.code}, ${row.name}, pack ${row.pack}` } });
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

  /**
   * Draw the block that asks the price-list site, and what it said.
   *
   * :param answer: The exact answer.
   * :param state: The page state.
   * :return: The block element.
   */
  partnerBlock(answer, state) {
    const block = this.el("div", { class: "partner" }, this.el("h3", { text: "Second opinion from the price-list site" }));
    const partner = state.partner;
    if (partner.status === "agreed" || partner.status === "differs") {
      const same = partner.status === "agreed";
      block.append(
        this.el("p", { class: same ? "badge ok" : "badge warn", text: same ? "The price-list site found the same row and MRP" : "The price-list site did not return the same row and MRP" }),
        this.factList([
          ["Its row", partner.theirs.row ? `Code ${partner.theirs.row.code}, ${partner.theirs.row.pack}, ${partner.theirs.row.mrp === null ? "no MRP" : Format.rupees(partner.theirs.row.mrp)}` : "No single row"],
          ["Its list", partner.theirs.capturedAt ? `Captured ${Format.date(partner.theirs.capturedAt)}` : "Unknown"],
          ["Same list file", partner.listSame ? "Yes, the hashes match" : "No, the hashes differ"],
        ]),
      );
    } else if (partner.status === "unavailable") {
      block.append(this.el("p", { class: "badge warn", text: "The price-list site did not answer" }),
        this.el("p", { class: "note", text: `This counter answered from its own copy of the list, captured on ${Format.date(answer.list.capturedAt)}.` }));
    } else if (partner.status === "declined") {
      block.append(this.el("p", { class: "note", text: "You chose not to ask. Nothing was sent." }));
    }
    if (this.partnerOrigin) {
      const button = this.el("button", { class: "secondary", text: "Ask the price-list site for this row", attrs: { type: "button", id: "ask-partner" } });
      button.disabled = state.partner.status === "asking";
      button.addEventListener("click", () => this.askPartner(answer));
      block.append(this.el("p", { class: "hint", text: `The price-list site runs on a different origin (${new URL(this.partnerOrigin).host}). You are asked before anything is sent.` }), this.el("div", { class: "actions" }, button));
    }
    return block;
  }

  /**
   * Show the consent dialog, then ask the price-list site if the visitor agrees.
   *
   * :param answer: The exact answer on screen.
   */
  async askPartner(answer) {
    const query = { salt: answer.query.salt, strength: answer.query.strength, pack: answer.query.pack };
    const request = PartnerClient.requestText(query);
    this.$("peer-sentence").textContent = `The counter wants to ask another website for the same row, so you can compare. The salt ${query.salt} is sent to ${new URL(this.partnerOrigin).host}.`;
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

  /**
   * Draw the saved rows.
   *
   * :param state: The page state.
   */
  renderSaved(state) {
    const box = this.$("saved-list");
    box.replaceChildren();
    if (state.saved.length === 0) {
      box.append(this.el("p", { class: "empty", text: "No rows saved yet." }));
    } else {
      const table = this.el("table");
      const head = this.el("tr");
      for (const title of ["Name", "Pack", "Official MRP", "Strip price", "List date"]) {
        head.append(this.el("th", { text: title, attrs: { scope: "col" } }));
      }
      table.append(this.el("thead", {}, head));
      const body = this.el("tbody");
      for (const row of state.saved) {
        body.append(this.el("tr", {}, this.el("td", { text: row.name }), this.el("td", { text: row.pack }), this.el("td", { text: Format.rupees(row.mrp) }),
          this.el("td", { text: row.typed === null ? "Not entered" : Format.rupees(row.typed) }), this.el("td", { text: Format.date(row.listDate) })));
      }
      table.append(body);
      box.append(this.el("div", { class: "table-wrap" }, table));
    }
    this.$("clear-saved").disabled = state.saved.length === 0;
  }

  /**
   * Ask before clearing, because it cannot be undone.
   */
  async confirmClear() {
    const check = this.page.checkClear();
    if (!check.ok) {
      this.announce(check.reason);
      return;
    }
    this.$("clear-sentence").textContent = `${check.count} saved ${check.count === 1 ? "row" : "rows"} will be deleted from this browser. This cannot be undone.`;
    const choice = await this.openDialog(this.$("clear-dialog"), "clear-title", [["clear-confirm", "confirm"], ["clear-cancel", "cancel"]]);
    if (choice === "confirm") {
      this.announce(this.page.clearSaved(check.count).ok ? "Saved rows cleared." : "The saved rows changed. Nothing was cleared.");
    }
  }

  /**
   * Open a modal dialog and wait for the visitor's choice. Escape counts as the last choice.
   *
   * :param dialog: The dialog element.
   * :param titleId: The id of its heading, which takes focus first.
   * :param choices: [buttonId, value] pairs. The last one is the answer for Escape.
   * :return: A promise of the chosen value.
   */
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

  /**
   * Tell a screen reader something short, through the result region.
   *
   * :param text: The message.
   */
  announce(text) {
    const box = this.$("result");
    box.querySelector(".announce")?.remove();
    box.append(this.el("p", { class: "announce note", text }));
  }
}
