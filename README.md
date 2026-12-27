# Ampel

Drei Knöpfe, eine Nachricht nach Hause. Eine Webapp fürs Handy, die per Telegram-Bot meldet:

| Knopf | Nachricht | Standort |
|---|---|---|
| Grün | Alles gut | nein |
| Gelb | Braucht Hilfe, bitte anrufen | nein |
| Rot | Möchte abgeholt werden | ja, mit Route für Apple Karten und Google Maps |

Telegram braucht nur, wer die Nachrichten bekommt.

**Die Ampel ist kein Notrufsystem.** Ohne Netz oder Akku kommt nichts an. Im Notfall 112 wählen.

## Einrichten

Dieses Repository ist öffentlich. Schlüssel, Namen und Nummern gehören deshalb **nur** in Cloudflare, nie in eine Datei hier.

### 1. Bot anlegen (Telegram, Handy der Eltern)

1. In Telegram **@BotFather** suchen und `/newbot` senden.
2. Einen Namen vergeben, zum Beispiel „Ampel“, und einen Benutzernamen, der auf `bot` endet.
3. BotFather antwortet mit einem Token. Das ist der geheime Schlüssel des Bots.
4. Den neuen Bot öffnen und auf **Start** tippen. Vorher darf er nicht schreiben.

### 2. App veröffentlichen (Cloudflare)

1. Im [Cloudflare-Dashboard](https://dash.cloudflare.com) unter **Workers** eine neue Anwendung aus diesem GitHub-Repository anlegen.
2. Der Name muss `ampel` lauten, der Deploy-Befehl `npx wrangler deploy`. Ein Build-Befehl ist nicht nötig.
3. Nach dem Veröffentlichen zeigt Cloudflare die Adresse der App, etwa `https://ampel.<konto>.workers.dev`.

### 3. Geheime Werte eintragen

`https://<adresse>/einrichten` öffnen und einen Familienschlüssel erzeugen. Dann im Worker unter **Settings > Variables and Secrets** eintragen, jeweils als Typ **Secret**:

| Name | Inhalt |
|---|---|
| `FAMILY_KEY` | der erzeugte Schlüssel |
| `TELEGRAM_BOT_TOKEN` | das Token von BotFather |
| `CHILD_NAME` | der Name, der in den Nachrichten steht |

Auf der Einrichtungsseite **Prüfen** tippen. Sie zeigt die Nummer des Telegram-Chats. Diese als `TELEGRAM_CHAT_ID` eintragen, erneut prüfen und eine Testnachricht senden.

Für mehrere Empfänger eine Telegram-Gruppe mit dem Bot anlegen und deren Nummer verwenden.

### 4. Handy des Kindes

1. Den persönlichen Link von der Einrichtungsseite öffnen.
2. Standort erlauben, am besten „Beim Verwenden der App“ und „Genau“.
3. App auf den Startbildschirm legen.

### 5. iPhone der Eltern

Mitteilungen für Telegram einschalten, dem Bot-Chat einen eigenen Ton geben und Telegram in jedem Fokus (auch „Schlafen“) erlauben. Ist das iPhone **stumm geschaltet, bleibt auch Rot stumm**.

## Handy verloren?

In Cloudflare einen neuen `FAMILY_KEY` eintragen. Der alte Link ist sofort ungültig.

## Datenschutz

Die App speichert keine Signale und keine Standorte und protokolliert sie auch nicht. Die Nachrichten selbst liegen im Telegram-Chat, bis sie dort gelöscht werden.

## Entwickeln

```bash
npm install
npm test
npm run dev
```

Lokale Werte stehen in `.dev.vars` (wird nicht eingecheckt). Schrift: Barlow Semi Condensed, SIL Open Font License.
