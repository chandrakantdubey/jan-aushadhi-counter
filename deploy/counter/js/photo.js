// Reads a strip photo with the visitor's own AI model. The photo goes only to the router the
// visitor chose, with their key, the same as a chat message. Nothing is stored. What the model
// returns only fills the form: the visitor checks it, and nothing is looked up until they press
// the button.
import { LlmClient } from "../runtime/llm.js";
import { selectTopRouter } from "../runtime/engine.js";

/**
 * Turns a photo into form fields through the visitor's model.
 */
export class PhotoReader {
  static MAX_SIDE = 1280;

  static PROMPT = [
    "This is a photo of a medicine strip or box.",
    "Read only what is printed. Return one JSON object and nothing else, with these string fields:",
    "salt: the generic salt names, joined with ' + ', not the brand name;",
    "strength: the strength of each salt in the same order, joined with ' + ';",
    "pack: the pack size, such as 10's or 100 ml;",
    "price: the printed price in rupees as a number, or an empty string.",
    "Use an empty string for anything you cannot read clearly. Do not guess.",
  ].join("\n");

  /**
   * Shrink a photo so it is quick to send.
   *
   * :param file: The image File chosen by the visitor.
   * :return: A promise of a JPEG data URL, at most MAX_SIDE pixels on its longer side.
   */
  static async prepare(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, PhotoReader.MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL("image/jpeg", 0.85);
  }

  /**
   * The chat messages for one photo.
   *
   * :param dataUrl: The photo as a data URL.
   * :return: The messages list.
   */
  static messages(dataUrl) {
    return [{ role: "user", content: [{ type: "text", text: PhotoReader.PROMPT }, { type: "image_url", image_url: { url: dataUrl } }] }];
  }

  /**
   * Read the model's reply.
   *
   * :param text: The reply text, possibly inside a code fence.
   * :return: {salt, strength, pack, price} with strings, or null when the reply holds no salt.
   */
  static parse(text) {
    const match = String(text ?? "").match(/\{[\s\S]*\}/);
    if (!match) {
      return null;
    }
    let data;
    try {
      data = JSON.parse(match[0]);
    } catch {
      return null;
    }
    const clean = (value, limit) => (typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/g, " ").trim().slice(0, limit) : "");
    const salt = clean(data.salt, 200);
    if (!salt) {
      return null;
    }
    const price = Number(clean(data.price, 20).match(/\d+(?:\.\d+)?/)?.[0] ?? "");
    return {
      salt,
      strength: clean(data.strength, 100),
      pack: clean(data.pack, 60),
      price: Number.isFinite(price) && price > 0 ? price : null,
    };
  }

  /**
   * Read a photo.
   *
   * :param options: {file, engine, manifest, model, prepare, llm}. engine is the runtime's engine
   *   with the visitor's key. model is the visitor's model. prepare and llm are for tests.
   * :return: A promise of {ok: true, fields} or {ok: false, code, reason}.
   */
  static async read(options) {
    const { engine, manifest } = options;
    if (!engine || !engine.byokKey || engine.byokKey === "demo") {
      return { ok: false, code: "nokey", reason: "No AI provider key is set." };
    }
    try {
      const prepared = await (options.prepare ?? PhotoReader.prepare)(options.file);
      const route = selectTopRouter(manifest, engine.routerOverride, engine.byokKey, engine.modelOverride);
      const llm = options.llm ?? new LlmClient({ baseUrl: route.baseUrl, apiKey: engine.byokKey, mock: false, publisherFunded: false });
      const reply = await llm.chat({ model: options.model, messages: PhotoReader.messages(prepared), tools: [], origin: "photo" });
      const fields = PhotoReader.parse(reply.content);
      return fields ? { ok: true, fields } : { ok: false, code: "empty", reason: "No salt was found in the photo." };
    } catch (error) {
      return { ok: false, code: "failed", reason: String(error.message || error).slice(0, 200) };
    }
  }
}
