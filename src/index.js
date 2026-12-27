// Nimmt die Signale der Ampel entgegen und reicht sie an Telegram weiter.
// Es wird nichts gespeichert, und Standorte werden nie protokolliert.
//
// Geheime Werte (in Cloudflare eintragen, nie in diese Dateien):
//   FAMILY_KEY          gemeinsamer Schlüssel, ohne den niemand senden kann
//   TELEGRAM_BOT_TOKEN  von @BotFather
//   TELEGRAM_CHAT_ID    wohin der Bot schreibt
//   CHILD_NAME          Name in den Nachrichten

const MAX_BODY_BYTES = 2000;

const TEXTS = {
  gruen: (name) => `🟢 ${name}: Alles gut.`,
  gelb: (name) => `🟡 ${name} braucht Hilfe. Ruf bitte an.`,
  rot: (name) => `🔴 ${name} möchte abgeholt werden.`,
  standort: (name) => `📍 Hier ist ${name}:`,
  test: () => `✅ Test: Die Ampel ist eingerichtet.`,
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    if (!env.FAMILY_KEY) return json({ error: "not_configured" }, 503);
    if (!(await hasFamilyKey(request, env.FAMILY_KEY))) {
      return json({ error: "wrong_key" }, 401);
    }

    const route = `${request.method} ${pathname}`;
    if (route === "GET /api/status") return status(env);
    if (route === "GET /api/chats") return chats(env);
    if (route === "POST /api/signal") return signal(request, env);
    return json({ error: "not_found" }, 404);
  },
};

function status(env) {
  return json({
    name: Boolean(env.CHILD_NAME),
    bot: Boolean(env.TELEGRAM_BOT_TOKEN),
    chat: Boolean(env.TELEGRAM_CHAT_ID),
  });
}

// Einrichtungshilfe: zeigt, wer dem Bot geschrieben hat. Danach gesperrt.
async function chats(env) {
  if (env.TELEGRAM_CHAT_ID) return json({ error: "already_configured" }, 409);
  if (!env.TELEGRAM_BOT_TOKEN) return json({ error: "not_configured" }, 503);
  const updates = await telegram(env, "getUpdates", {});
  if (!updates) return json({ error: "telegram_failed" }, 502);

  const found = new Map();
  for (const update of updates) {
    const chat = (update.message ?? update.my_chat_member)?.chat;
    if (chat) found.set(chat.id, chat.title ?? chat.first_name ?? "Ohne Namen");
  }
  return json({ chats: [...found].map(([id, name]) => ({ id: String(id), name })) });
}

async function signal(request, env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return json({ error: "not_configured" }, 503);
  }
  if (!(Number(request.headers.get("content-length")) <= MAX_BODY_BYTES)) {
    return json({ error: "too_large" }, 413);
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (!input || !Object.hasOwn(TEXTS, input.signal)) {
    return json({ error: "bad_request" }, 400);
  }

  const sent = await telegram(env, "sendMessage", {
    chat_id: env.TELEGRAM_CHAT_ID,
    ...buildMessage(input, env.CHILD_NAME || "Dein Kind", Date.now()),
  });
  return sent ? json({ ok: true }) : json({ error: "telegram_failed" }, 502);
}

export function buildMessage(input, name, now) {
  // Standort nur dort, wo er versprochen ist. Bei Grün und Gelb wird er
  // verworfen, selbst wenn ihn jemand mitschickt.
  const wantsPosition = input.signal === "rot" || input.signal === "standort";
  const position = wantsPosition ? validPosition(input.position) : null;

  const lines = [TEXTS[input.signal](name)];
  if (position) {
    lines.push(`Standort auf etwa ${position.accuracy} m genau.`);
  } else if (input.signal === "rot") {
    lines.push("Der Standort folgt gleich.");
  } else if (input.signal === "standort") {
    lines[0] = `📍 Der Standort von ${name} ließ sich nicht ermitteln. Ruf bitte an.`;
  }

  // Kam die Nachricht wegen Funkloch später an, muss das dabeistehen.
  const pressedAt = Number(input.pressedAt);
  const late = Number.isFinite(pressedAt) && now - pressedAt > 60_000;
  lines.push(
    late && now - pressedAt < 86_400_000
      ? `Gedrückt um ${clock(pressedAt)} Uhr, erst jetzt zugestellt.`
      : `${clock(now)} Uhr`,
  );

  const message = { text: lines.join("\n") };
  if (position) {
    const at = `${position.lat},${position.lon}`;
    message.reply_markup = {
      inline_keyboard: [
        [{ text: "Route in Apple Karten", url: `https://maps.apple.com/?daddr=${at}` }],
        [{ text: "Route in Google Maps", url: `https://www.google.com/maps/dir/?api=1&destination=${at}` }],
      ],
    };
  }
  return message;
}

function validPosition(position) {
  const { lat, lon, accuracy } = position ?? {};
  if (![lat, lon, accuracy].every(Number.isFinite)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || accuracy < 0) return null;
  return {
    lat: lat.toFixed(6),
    lon: lon.toFixed(6),
    accuracy: Math.max(1, Math.round(accuracy)),
  };
}

function clock(ms) {
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    hour: "2-digit",
    minute: "2-digit",
  }).format(ms);
}

async function telegram(env, method, body) {
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(6000),
      },
    );
    const answer = await response.json();
    if (answer.ok) return answer.result;
    console.error(JSON.stringify({ event: "telegram_rejected", method, code: answer.error_code }));
  } catch (error) {
    // Nur die Fehlerart: Der Text könnte die Adresse samt Bot-Schlüssel enthalten.
    console.error(JSON.stringify({ event: "telegram_unreachable", method, kind: error?.name }));
  }
  return null;
}

async function hasFamilyKey(request, expected) {
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all(
    [given, expected].map((v) => crypto.subtle.digest("SHA-256", encoder.encode(v))),
  );
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i];
  return difference === 0;
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}
