🌐 [Deutsch](Wallet-Modi) · [English](Wallet-Modes) · **Español**

Orange-Bar tiene dos modos de funcionamiento. El operador los fija para toda la instancia.

| | Non-Custodial (estándar) | Custodial (opt-in) |
|---|---|---|
| Activación | no definir nada | `ORANGE_CUSTODIAL_MODE=1` |
| Quién firma | tu dispositivo | el servidor, tras confirmación con passkey |
| El servidor puede leer la clave del usuario | no | sí |
| Se requiere passkey PRF | sí | no |
| Firmas para [apps propias en popup](Integrar-tu-App#acceso-por-popup-para-tus-propias-apps) | sí | solo tras pasar a self-custody |

## Non-Custodial: self-custody con PRF

- Al crear la cuenta, tu dispositivo deriva la clave de la wallet a partir de la passkey mediante la extensión **PRF** de WebAuthn (o usa tu clave importada).
- En el servidor solo hay una copia **cifrada**, que no puede abrir sin tu passkey.
- Para enviar, el servidor construye la transacción y tu dispositivo la firma localmente.
- Si pierdes la passkey **y** la copia de la clave, el saldo se pierde.

## Custodial

- El servidor genera la clave y la guarda cifrada (AES-256-GCM con la clave maestra).
- La app muestra un banner de advertencia y el servidor avisa al arrancar.
- ⚠️ En la UE puede ser necesaria una **autorización CASP según MiCA**. Consulta [Legal y cumplimiento](Legal-y-Cumplimiento).

## Paso a self-custody

Es posible en el modo Custodial y para cuentas antiguas en una instancia Non-Custodial (allí el envío está bloqueado hasta hacer el cambio):

1. Activa *Más → Seguridad → Self-Custody* y confirma.
2. El servidor entrega la clave una sola vez y tu dispositivo la cifra con PRF.
3. El servidor **borra** su copia. Esto no se puede deshacer.

Las **Gas Stations** (proyectos Barkeeper y [estaciones de agente](Agentes-de-IA)) son wallets del lado del servidor en ambos modos. Pertenecen al proyecto o al titular de la cuenta y no son la wallet del usuario.

Detalles: [docs/CUSTODIAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CUSTODIAL.md) (en alemán)
