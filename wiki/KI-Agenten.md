🌐 **Deutsch** · [English](AI-Agents) · [Español](Agentes-de-IA)

KI-Agenten (z. B. Cursor, Bots, Skripte) können mit Orange-Bar arbeiten. Sie signieren **nie** mit deiner Wallet.

| Scope | In der App | Was der Agent darf | Wer bestätigt |
|---|---|---|---|
| `read` | Guthaben lesen | Adresse, Netzwerk, Guthaben | – |
| `pay_request` | Zahlungsanfragen anlegen | Zahlung vorschlagen | du, per Passkey |
| `station_spend` | Aus Station zahlen | aus der Agent-Station zahlen | niemand, nur deine Limits |

## Agent-Token

1. **Mehr → Agenten** → „＋ Agent-Token erstellen“.
2. Berechtigungen und Grenzen setzen: Max. pro Anfrage, Tageslimit (UTC-Tag), Gültigkeit (1–365 Tage, Standard 30), Netzwerk, Projekt-ID, Station, erlaubte Adressen.
3. **Mit Passkey erstellen.**
4. Das Token (`oba_…`) **sofort kopieren** – es wird nur einmal angezeigt. Widerrufen kannst du es jederzeit.

⚠️ Leere Limits bedeuten: keine Grenze.

## Agent-Station

Ein **separates Guthaben** mit eigener Adresse, aus dem ein Agent ohne Rückfrage zahlen kann. Der Schlüssel liegt auf dem Server – nur kleine Beträge aufladen. Höchstens 5 Stationen pro Konto.

1. „＋ Station erstellen“ und mit Passkey bestätigen.
2. Die Stations-Adresse per normaler Überweisung aufladen.
3. Token mit „Aus Station zahlen“ erstellen, am besten an die Station gebunden.

Bei Wiederholungen nach Fehlern denselben `idempotencyKey` mitschicken, dann wird nicht doppelt gezahlt.

## MCP

```json
{
  "mcpServers": {
    "orange-bar": {
      "command": "node",
      "args": ["mcp/orange-bar-mcp.js"],
      "env": {
        "ORANGE_BAR_URL": "https://wallet.mintlylab.com",
        "ORANGE_BAR_AGENT_TOKEN": "oba_…"
      }
    }
  }
}
```

Oder `npm run mcp` mit denselben Variablen.

Tools: `get_balance`, `create_payment`, `get_payment_status`, `list_stations`, `station_pay`, `pay_for_resource` (bezahlt eine Ressource mit HTTP 402 automatisch aus der Station, siehe [Facilitator](Facilitator)).

REST-Endpunkte: [API-Referenz](API-Referenz#agenten). Architektur: [docs/AGENT_ARCHITECTURE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/AGENT_ARCHITECTURE.md)

## On-Chain-Limits: nur ein Entwurf

> ⚠️ **Nicht kompiliert, nicht deployed, nicht in den Server eingebaut.**

Die Idee: Das Stations-Guthaben liegt in einem Move-Objekt, und das Netzwerk setzt die Limits selbst durch. Ein gestohlener Server-Key könnte dann nur im Rahmen der Limits abbuchen. Heute prüft allein der Server die Limits. Entwurf: [docs/AGENT_STATION_ONCHAIN.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/AGENT_STATION_ONCHAIN.md), Skizze in [move/agent_station](https://github.com/lohegrimmig/Orange-Bar/blob/main/move/agent_station/sources/agent_station.move).
