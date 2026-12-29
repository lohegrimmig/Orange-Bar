🌐 **Deutsch** · [English](Facilitator-English) · [Español](Facilitator-Espanol)

Für alle, die IOTA-Zahlungen von Agenten annehmen wollen. Der Facilitator ist **x402-artig** und ein **minimaler Prototyp**. Er bewegt nie Geld: Der Zahler sendet direkt an deine Adresse, Orange-Bar prüft nur den Beleg.

## Ablauf

1. Der Agent ruft deine Ressource auf.
2. Du antwortest mit `402`: Adresse, Betrag, Netzwerk und eine Einmal-**Nonce** (10 Minuten gültig).
3. Der Agent zahlt direkt an deine Adresse.
4. Er ruft erneut auf, mit `X-Payment-Digest`, `X-Payment-Nonce` und `X-Payment-Signature`.
5. Du prüfst mit `settle` und lieferst aus.

Die Signatur stammt vom Absender der Transaktion, über:

```text
Orange-Bar x402 payment
nonce:<nonce>
digest:<digest>
```

So reicht es nicht, einen fremden Digest aus der Chain abzuschreiben. Jede Nonce und jeder Digest wird genau einmal verbraucht.

## Eigene Route schützen

```js
import { paywall } from './server/paywall.js';

app.get('/api/premium-data', paywall({
  network: 'testnet',
  payTo: '0x…',               // deine Adresse
  amountNanos: '10000000',    // 0,01 IOTA
  resource: '/api/premium-data',
}), (req, res) => res.json({ data: '…' }));
```

Die Middleware läuft auf derselben Instanz (sie nutzt deren Datenbank). Fremde Server nutzen die HTTP-Endpunkte `nonce`, `verify` und `settle` ([API-Referenz](API-Referenz#facilitator)). `verify` prüft ohne zu verbrauchen.

## Ausprobieren

Setze `ORANGE_FACILITATOR_DEMO_PAYTO` auf deine Adresse. Dann gibt es `GET /api/facilitator/demo/resource`. Agenten nutzen dafür das MCP-Tool `pay_for_resource` ([KI-Agenten](KI-Agenten)).

## Grenzen

- Nur IOTA, kein Stablecoin.
- Zahler und Empfänger müssen im selben Netzwerk sein.
- Für einzelne Kleinzahlungen gedacht, nicht für Abos.
- Rechtlich ungeklärt: Vor echtem Wert prüfen lassen.

Details: [docs/FACILITATOR.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/FACILITATOR.md)
