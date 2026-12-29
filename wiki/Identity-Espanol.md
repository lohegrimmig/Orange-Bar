🌐 [Deutsch](Identity) · [English](Identity-English) · **Español**

Identity es una **demo** para restricciones de edad en proyectos Barkeeper.

> ⚠️ La prueba de edad se basa **únicamente en lo que tú declaras**. No es una verificación de edad real y se rechaza en proyectos de Mainnet.

## Implementado

- `did:key` a partir de la clave pública de la wallet (no on-chain)
- Almacén de credenciales (vault), cifrado en el servidor
- Emisor de demo de la instancia: prueba de edad como JWT-VC, válida 180 días. La fecha de nacimiento no se guarda, solo «mayor de 16» / «mayor de 18».
- Restricción de edad por proyecto: **desactivada, 16+ o 18+**. Se aplica en las solicitudes de pago del proyecto.
- Presentación con confirmación por passkey; solo se guarda el resultado por proyecto
- Solicitudes de verificación para juegos (`requestVerification` en el SDK, popup o redirección)

## Cómo usarlo

**Usuario:** *Más → Identity* → fecha de nacimiento → «(Demo) Create age proof» (crear prueba de edad de demo).

**Juego:**

```js
const ob = new OrangeBar('https://wallet.mintlylab.com', { projectId: 'proj_…' });
const r = await ob.requestVerification({ policy: 'age18' });
if (r.status === 'verified') { /* desbloquear contenido */ }
```

Endpoints: [Referencia de la API](Referencia-API#identity-y-verificación)

## Solo planificado (no implementado)

- Identidades on-chain (`did:iota`)
- Divulgación selectiva (SD-JWT, BBS+ Zero-Knowledge)
- Emisores reales de eID/KYC
- Revocación de credenciales por parte de los emisores
- Más reglas, como región, nivel KYC, membresía o control parental
- Barkeeper como emisor, barkeepers verificados, reputación entre juegos, comercio restringido por credenciales

El borrador [docs/IDENTITY_ARCHITECTURE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/IDENTITY_ARCHITECTURE.md) (en inglés) describe el objetivo. Su encabezado dice «nothing here is implemented yet»; eso está desactualizado para los puntos mencionados arriba.
