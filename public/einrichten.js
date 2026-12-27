const $ = (id) => document.getElementById(id);
const MISSING = { bot: "TELEGRAM_BOT_TOKEN", name: "CHILD_NAME" };

function api(path, options = {}) {
  return fetch(path, {
    ...options,
    headers: { "content-type": "application/json", authorization: `Bearer ${$("key").value.trim()}` },
  });
}

$("generate").addEventListener("click", () => {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  $("key").value = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_");
  $("key").select();
  $("result").textContent = "Kopiere den Schlüssel, trag ihn in Cloudflare ein und prüf ihn dann hier.";
});

$("check").addEventListener("click", async () => {
  $("chats").hidden = $("ready").hidden = true;
  $("result").textContent = "Wird geprüft …";
  try {
    const response = await api("/api/status");
    if (response.status === 401) return void ($("result").textContent = "Dieser Schlüssel passt nicht zu dem in Cloudflare.");
    if (response.status === 503) return void ($("result").textContent = "In Cloudflare ist noch kein FAMILY_KEY eingetragen.");
    if (!response.ok) throw new Error();
    const status = await response.json();

    const missing = Object.keys(MISSING).filter((name) => !status[name]).map((name) => MISSING[name]);
    $("result").textContent = missing.length
      ? `Schlüssel stimmt. In Cloudflare fehlt noch: ${missing.join(", ")}`
      : "Schlüssel stimmt.";
    if (status.bot && !status.chat) await showChats();
    if (status.bot && status.chat && status.name) showReady();
  } catch {
    $("result").textContent = "Keine Verbindung. Versuch es gleich noch mal.";
  }
});

async function showChats() {
  $("chats").hidden = false;
  $("chat-list").replaceChildren();
  const response = await api("/api/chats");
  if (!response.ok) return void ($("chats-help").textContent = "Telegram lehnt den Bot-Schlüssel ab. Prüf TELEGRAM_BOT_TOKEN.");
  const { chats } = await response.json();
  $("chats-help").textContent = chats.length
    ? "Trag die passende Nummer in Cloudflare als TELEGRAM_CHAT_ID ein und prüf dann erneut."
    : "Schreib dem Bot in Telegram „Start“ und prüf dann erneut.";
  for (const chat of chats) {
    const item = document.createElement("li");
    const number = document.createElement("strong");
    number.className = "value";
    number.textContent = chat.id;
    item.append(`${chat.name}: `, number);
    $("chat-list").append(item);
  }
}

function showReady() {
  $("ready").hidden = false;
  $("link").textContent = `${location.origin}/#k=${encodeURIComponent($("key").value.trim())}`;
}

$("test").addEventListener("click", async () => {
  $("test-result").textContent = "Wird gesendet …";
  const ok = await api("/api/signal", { method: "POST", body: JSON.stringify({ signal: "test" }) })
    .then((response) => response.ok, () => false);
  $("test-result").textContent = ok
    ? "Gesendet. Schau in Telegram nach."
    : "Telegram hat die Nachricht nicht angenommen. Prüf TELEGRAM_CHAT_ID.";
});

$("share").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("link").textContent);
    $("share").textContent = "Link kopiert";
  } catch {
    $("share").textContent = "Kopieren ging nicht, bitte markieren";
  }
});
