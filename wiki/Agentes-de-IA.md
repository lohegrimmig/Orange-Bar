🌐 [Deutsch](KI-Agenten) · [English](AI-Agents) · **Español**

Los agentes de IA (p. ej., Cursor, bots, scripts) pueden trabajar con Orange-Bar. **Nunca** firman con tu wallet.

| Scope | En la app | Qué puede hacer el agente | Quién confirma |
|---|---|---|---|
| `read` | «Read balance» (leer saldo) | Dirección, red, saldo | – |
| `pay_request` | «Create pay requests» (crear solicitudes de pago) | proponer un pago | tú, con passkey |
| `station_spend` | «Spend from station» (gastar desde la estación) | pagar desde la estación de agente | nadie, solo tus límites |

## Token de agente

1. **Más → «Agents»** (agentes) → «＋ Create agent token» (crear token de agente).
2. Define permisos y límites: máximo por solicitud, límite diario (día UTC), validez (1–365 días, estándar 30), red, ID del proyecto, estación, direcciones permitidas.
3. **«Create with passkey»** (crear con passkey).
4. **Copia enseguida** el token (`oba_…`): solo se muestra una vez. Puedes revocarlo en cualquier momento.

⚠️ Los límites vacíos significan: sin tope.

## Estación de agente

Un **saldo separado** con dirección propia, desde el que un agente puede pagar sin preguntar. La clave está en el servidor: recarga solo importes pequeños. Máximo 5 estaciones por cuenta.

1. «＋ Create station» (crear estación) y confirma con passkey.
2. Recarga la dirección de la estación con una transferencia normal.
3. Crea un token con «Spend from station», preferiblemente vinculado a la estación.

En los reintentos tras un error, envía el mismo `idempotencyKey`; así no se paga dos veces.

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

O `npm run mcp` con las mismas variables.

Tools: `get_balance`, `create_payment`, `get_payment_status`, `list_stations`, `station_pay`, `pay_for_resource` (paga automáticamente desde la estación un recurso con HTTP 402, consulta [Facilitator](Facilitator-Espanol)).

Endpoints REST: [Referencia de la API](Referencia-API#agentes). Arquitectura: [docs/AGENT_ARCHITECTURE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/AGENT_ARCHITECTURE.md) (en alemán)

## Límites on-chain: solo un borrador

> ⚠️ **No compilado, no desplegado, no integrado en el servidor.**

La idea: el saldo de la estación está en un objeto Move y la propia red aplica los límites. Una clave de servidor robada solo podría entonces retirar dentro de esos límites. Hoy solo el servidor comprueba los límites. Borrador: [docs/AGENT_STATION_ONCHAIN.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/AGENT_STATION_ONCHAIN.md) (en alemán), esbozo en [move/agent_station](https://github.com/lohegrimmig/Orange-Bar/blob/main/move/agent_station/sources/agent_station.move).
