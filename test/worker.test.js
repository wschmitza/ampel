import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import worker, { buildMessage } from "../src/index.js";

const env = {
  FAMILY_KEY: "geheim",
  TELEGRAM_BOT_TOKEN: "123:abc",
  TELEGRAM_CHAT_ID: "42",
  CHILD_NAME: "Alex",
  ASSETS: { fetch: async () => new Response("asset") },
};
const position = { lat: 52.52, lon: 13.405, accuracy: 14.6 };
const NOW = Date.parse("2026-12-27T20:43:00Z");

const realFetch = globalThis.fetch;
let calls;
let answer;
beforeEach(() => {
  calls = [];
  answer = async () => Response.json({ ok: true, result: {} });
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return answer();
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

function call(path, { method = "GET", body, key = "geheim", env: e = env } = {}) {
  const text = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
  const headers = { authorization: `Bearer ${key}` };
  if (text !== undefined) headers["content-length"] = String(Buffer.byteLength(text));
  return worker.fetch(new Request(`https://ampel.test${path}`, { method, headers, body: text }), e);
}
const send = (body, more) => call("/api/signal", { method: "POST", body, ...more });

test("falscher oder fehlender Schlüssel erreicht Telegram nie", async () => {
  assert.equal((await send({ signal: "rot" }, { key: "falsch" })).status, 401);
  assert.equal((await send({ signal: "rot" }, { key: "" })).status, 401);
  assert.equal((await send({ signal: "rot" }, { env: { ...env, FAMILY_KEY: undefined } })).status, 503);
  assert.equal(calls.length, 0);
});

test("jedes Signal kommt mit Namen im richtigen Chat an", async () => {
  for (const [signal, text] of [["gruen", "Alles gut"], ["gelb", "Ruf bitte an"], ["rot", "abgeholt"]]) {
    assert.equal((await send({ signal })).status, 200);
    const { url, body } = calls.at(-1);
    assert.equal(url, "https://api.telegram.org/bot123:abc/sendMessage");
    assert.equal(body.chat_id, "42");
    assert.match(body.text, new RegExp(`Alex.*${text}`));
  }
});

test("Rot trägt Standort, Genauigkeit und Route", () => {
  const message = buildMessage({ signal: "rot", position }, "Alex", NOW);
  assert.match(message.text, /etwa 15 m genau/);
  assert.match(message.text, /21:43 Uhr/);
  assert.match(JSON.stringify(message.reply_markup), /daddr=52\.520000,13\.405000/);
});

test("Grün und Gelb geben niemals einen Standort weiter", () => {
  for (const signal of ["gruen", "gelb", "test"]) {
    assert.doesNotMatch(JSON.stringify(buildMessage({ signal, position }, "Alex", NOW)), /52\.52/);
  }
});

test("fehlender oder unsinniger Standort wird offen gesagt", () => {
  for (const bad of [null, {}, { ...position, lat: 999 }, { ...position, lat: "52" }]) {
    const red = buildMessage({ signal: "rot", position: bad }, "Alex", NOW);
    assert.match(red.text, /folgt gleich/);
    assert.equal(red.reply_markup, undefined);
    assert.match(buildMessage({ signal: "standort", position: bad }, "Alex", NOW).text, /nicht ermitteln/);
  }
});

test("verspätete Nachricht nennt die Uhrzeit des Drückens", () => {
  const text = buildMessage({ signal: "gelb", pressedAt: NOW - 20 * 60_000 }, "Alex", NOW).text;
  assert.match(text, /Gedrückt um 21:23 Uhr, erst jetzt zugestellt/);
});

test("scheitert Telegram, meldet die Ampel keinen Erfolg", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  answer = async () => Response.json({ ok: false, error_code: 403 });
  assert.equal((await send({ signal: "rot", position })).status, 502);
  answer = async () => { throw new TypeError("https://api.telegram.org/bot123:abc kaputt"); };
  assert.equal((await send({ signal: "rot", position })).status, 502);
  const logged = log.mock.calls.map((c) => c.arguments.join()).join();
  assert.doesNotMatch(logged, /123:abc|52\.52/);
});

test("kaputte Anfragen werden abgewiesen", async () => {
  for (const body of ["kein json", "null", { signal: "blau" }, { signal: "toString" }]) {
    assert.equal((await send(body)).status, 400);
  }
  assert.equal((await send({ signal: "rot", x: "x".repeat(3000) })).status, 413);
  assert.equal(calls.length, 0);
});

test("Chat-Suche funktioniert nur während der Einrichtung", async () => {
  assert.equal((await call("/api/chats")).status, 409);
  answer = async () => Response.json({ ok: true, result: [
    { message: { chat: { id: 7, first_name: "Kim" } } },
    { message: { chat: { id: 7, first_name: "Kim" } } },
    { edited_message: {} },
  ] });
  const response = await call("/api/chats", { env: { ...env, TELEGRAM_CHAT_ID: undefined } });
  assert.deepEqual(await response.json(), { chats: [{ id: "7", name: "Kim" }] });
});
