🌐 [Deutsch](Facilitator) · [English](Facilitator-English) · **Español**

Para quien quiera aceptar pagos en IOTA de agentes. El Facilitator es **tipo x402** y un **prototipo mínimo**. Nunca mueve dinero: el pagador envía directamente a tu dirección y Orange-Bar solo comprueba el justificante.

## Funcionamiento

1. El agente llama a tu recurso.
2. Respondes con `402`: dirección, importe, red y un **nonce** de un solo uso (válido 10 minutos).
3. El agente paga directamente a tu dirección.
4. Vuelve a llamar, con `X-Payment-Digest`, `X-Payment-Nonce` y `X-Payment-Signature`.
5. Lo compruebas con `settle` y entregas el recurso.

La firma la hace el remitente de la transacción, sobre:

```text
Orange-Bar x402 payment
nonce:<nonce>
digest:<digest>
```

Así no basta con copiar un digest ajeno de la chain. Cada nonce y cada digest se consumen exactamente una vez.

## Proteger una ruta propia

```js
import { paywall } from './server/paywall.js';

app.get('/api/premium-data', paywall({
  network: 'testnet',
  payTo: '0x…',               // tu dirección
  amountNanos: '10000000',    // 0,01 IOTA
  resource: '/api/premium-data',
}), (req, res) => res.json({ data: '…' }));
```

El middleware se ejecuta en la misma instancia (usa su base de datos). Los servidores externos usan los endpoints HTTP `nonce`, `verify` y `settle` ([Referencia de la API](Referencia-API#facilitator)). `verify` comprueba sin consumir.

## Probar

Pon tu dirección en `ORANGE_FACILITATOR_DEMO_PAYTO`. Entonces existe `GET /api/facilitator/demo/resource`. Para ello, los agentes usan la herramienta MCP `pay_for_resource` ([Agentes de IA](Agentes-de-IA)).

## Límites

- Solo IOTA, ninguna stablecoin.
- El pagador y el destinatario deben estar en la misma red.
- Pensado para micropagos sueltos, no para suscripciones.
- Situación legal sin aclarar: hazlo revisar antes de usar valor real.

Detalles: [docs/FACILITATOR.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/FACILITATOR.md) (en alemán)
