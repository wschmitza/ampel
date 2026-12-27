const HOLD_MS = 600;
const POSITION_HEAD_START_MS = 2000; // so lange wartet Rot auf den Standort
const RETRY_DELAYS_MS = [0, 1000, 3000];
const KEY = "ampel.key";

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clock = () => new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

const store = {
  get: (name) => { try { return localStorage.getItem(name); } catch { return null; } },
  set: (name, value) => { try { localStorage.setItem(name, value); } catch { /* privater Modus */ } },
};

// Der persönliche Link trägt den Schlüssel hinter dem #. Dieser Teil einer
// Adresse wird nie an einen Server übertragen.
let key = store.get(KEY);
const fromLink = new URLSearchParams(location.hash.slice(1)).get("k");
if (fromLink) {
  key = fromLink;
  store.set(KEY, key);
  history.replaceState(null, "", "/");
}

function show(id) {
  for (const view of ["signal", "welcome", "locked"]) $(view).hidden = view !== id;
}
show(!key ? "locked" : fromLink ? "welcome" : "signal");

navigator.serviceWorker?.register("/sw.js").catch(() => {});

/* ---------- Standort ---------- */

function locate() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    // Auch wenn das Gerät nie antwortet, muss es irgendwann weitergehen.
    const giveUp = setTimeout(() => resolve(null), 25_000);
    const done = (value) => { clearTimeout(giveUp); resolve(value); };
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => done({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }),
      () => done(null),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  });
}

/* ---------- Senden ---------- */

class Rejected extends Error {}

async function post(payload) {
  let failure;
  for (const delay of RETRY_DELAYS_MS) {
    await wait(delay);
    try {
      const response = await fetch("/api/signal", {
        method: "POST",
        keepalive: true, // läuft weiter, auch wenn das Handy gleich in die Tasche wandert
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) return;
      if (response.status === 401) throw new Rejected("Dein Link gilt nicht mehr. Lass dir einen neuen schicken.");
      if (response.status === 503) throw new Rejected("Die Ampel ist noch nicht fertig eingerichtet.");
      failure = new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (error instanceof Rejected) throw error;
      failure = error;
    }
  }
  throw failure;
}

const lamps = [...document.querySelectorAll(".lamp")];
let current = 0; // nur das jüngste Signal darf die Anzeige ändern
let unsent = null;

function say(text) { $("status").textContent = text; }

function light(lamp, state) {
  for (const other of lamps) other.classList.remove("sending", "lit");
  if (state) lamp.classList.add(state);
}

async function send(lamp, pressedAt = Date.now()) {
  const id = ++current;
  const isCurrent = () => id === current;
  const signal = lamp.dataset.signal;
  unsent = null;
  $("retry").hidden = true;
  light(lamp, "sending");
  say("Wird gesendet …");

  const locating = signal === "rot" ? locate() : null;
  const early = locating ? await Promise.race([locating, wait(POSITION_HEAD_START_MS)]) : null;

  try {
    await post({ signal, pressedAt, position: early ?? null });
  } catch (error) {
    if (!isCurrent()) return;
    light(lamp, null);
    if (error instanceof Rejected) return say(error.message);
    unsent = { lamp, pressedAt };
    $("retry").hidden = false;
    return say("Nicht gesendet. Lass die App offen oder ruf direkt an.");
  }

  navigator.vibrate?.(40);
  const sentAt = clock();
  if (isCurrent()) {
    light(lamp, "lit");
    say(locating && !early ? `Gesendet um ${sentAt}. Standort wird gesucht …`
      : locating ? `Mit Standort gesendet um ${sentAt}`
      : `Gesendet um ${sentAt}`);
  }
  if (!locating || early) return;

  const position = await locating;
  const followUp = await post({ signal: "standort", pressedAt: Date.now(), position }).then(() => true, () => false);
  if (!isCurrent()) return;
  say(position && followUp ? `Mit Standort gesendet um ${sentAt}`
    : `Gesendet um ${sentAt}, aber ohne Standort. Schick noch hinterher, wo du bist.`);
}

function resend() {
  if (unsent) send(unsent.lamp, unsent.pressedAt);
}
$("retry").addEventListener("click", resend);
addEventListener("online", resend);

/* ---------- Halten ---------- */

for (const lamp of lamps) {
  let timer = null;

  const cancel = () => {
    clearTimeout(timer);
    timer = null;
    lamp.classList.remove("holding");
  };

  lamp.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    lamp.classList.add("holding");
    clearTimeout(timer);
    timer = setTimeout(() => { cancel(); send(lamp); }, HOLD_MS);
  });
  lamp.addEventListener("pointerup", () => {
    if (timer) say("Etwas länger halten, dann wird gesendet");
    cancel();
  });
  for (const type of ["pointercancel", "pointerleave"]) lamp.addEventListener(type, cancel);
  lamp.addEventListener("contextmenu", (event) => event.preventDefault());

  // Tastatur und Screenreader lösen einen Klick ohne Berührung aus: direkt senden.
  lamp.addEventListener("click", (event) => {
    if (event.detail === 0) send(lamp);
  });
}

/* ---------- Einrichtung ---------- */

$("allow-location").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  $("location-result").textContent = "Standort wird gesucht …";
  const position = await locate();
  $("location-result").textContent = position
    ? "Klappt. Rot schickt jetzt deinen Standort mit."
    : "Kein Standort. Schalte ihn in den Handy-Einstellungen für den Browser ein und versuch es noch mal.";
  button.disabled = Boolean(position);
});

let installPrompt = null;
addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  $("install").hidden = false;
  $("install-help").textContent = "Dann öffnest du die Ampel wie jede andere App.";
});
$("install").addEventListener("click", () => installPrompt?.prompt());
$("start").addEventListener("click", () => show("signal"));
