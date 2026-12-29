🌐 [Deutsch](KI-Agenten) · **English** · [Español](Agentes-de-IA)

AI agents (e.g. Cursor, bots, scripts) can work with Orange-Bar. They **never** sign with your wallet.

| Scope | In the app | What the agent may do | Who confirms |
|---|---|---|---|
| `read` | Read balance | address, network, balance | – |
| `pay_request` | Create pay requests | propose a payment | you, by passkey |
| `station_spend` | Spend from station | pay from the agent station | nobody, only your limits |

## Agent token

1. **More → Agents** → "＋ Create agent token".
2. Set scopes and limits: max per request, daily limit (UTC day), validity (1–365 days, default 30), network, Project ID, station, allowed addresses.
3. **Create with passkey.**
4. **Copy the token (`oba_…`) immediately** – it is shown only once. You can revoke it at any time.

⚠️ Empty limits mean: no limit.

## Agent station

A **separate balance** with its own address from which an agent can pay without asking. The key is on the server – only load small amounts. At most 5 stations per account.

1. "＋ Create station" and confirm with passkey.
2. Top up the station address with a normal transfer.
3. Create a token with "Spend from station", ideally bound to the station.

When retrying after errors, send the same `idempotencyKey` so nothing is paid twice.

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

Or `npm run mcp` with the same variables.

Tools: `get_balance`, `create_payment`, `get_payment_status`, `list_stations`, `station_pay`, `pay_for_resource` (pays a resource behind HTTP 402 automatically from the station, see [Facilitator](Facilitator-English)).

REST endpoints: [API Reference](API-Reference#agents). Architecture: [docs/AGENT_ARCHITECTURE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/AGENT_ARCHITECTURE.md) (German)

## On-chain limits: only a draft

> ⚠️ **Not compiled, not deployed, not built into the server.**

The idea: the station balance sits in a Move object, and the network enforces the limits itself. A stolen server key could then only withdraw within the limits. Today only the server checks the limits. Draft: [docs/AGENT_STATION_ONCHAIN.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/AGENT_STATION_ONCHAIN.md) (German), sketch in [move/agent_station](https://github.com/lohegrimmig/Orange-Bar/blob/main/move/agent_station/sources/agent_station.move).
