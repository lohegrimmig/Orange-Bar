🌐 [Deutsch](Sicherheit) · [English](Security) · **Español**

## Modelo

| Área | Protección |
|---|---|
| Inicio de sesión | passkeys (WebAuthn con verificación del usuario), TOTP opcional |
| Wallet del usuario (estándar) | la clave está en el servidor solo cifrada con PRF; firma el dispositivo |
| Pagos desde juegos | confirmación con passkey; solo la transacción construida para la solicitud la cumple |
| Secretos del servidor | AES-256-GCM con la clave maestra |
| Agentes | tokens con hash, con scopes y límites |
| Navegador | CSP y otras cabeceras de seguridad, rate limits |

Orange-Bar **no es un producto auditado**. Usa solo importes pequeños.

## Lista de comprobación del operador

- [ ] `ORANGE_MASTER_KEY` definida como secret, `data/master.key` eliminado, `ORANGE_REQUIRE_MASTER_KEY=1`
- [ ] `ORANGE_TRUSTED_APPS` definida por ti
- [ ] HTTPS; el proxy añade `X-Forwarded-For` y no sobrescribe cabeceras de seguridad
- [ ] Node accesible solo a través del proxy (`ORANGE_BIND_HOST=127.0.0.1` o firewall)
- [ ] Cada app con su propio secret de inicio de sesión (`ORANGE_APP_LOGIN_SECRETS`); después, `ORANGE_APP_LOGIN_LEGACY=0` y borrar el secret compartido
- [ ] Apps migradas al modo fragmento (`ORANGE_APP_LOGIN_FRAGMENT`)
- [ ] Administradores revisados (`npm run admin -- list`)
- [ ] Los juegos comprueban además los pagos on-chain
- [ ] Secrets de despliegue definidos, incluido `DEPLOY_KNOWN_HOSTS`
- [ ] Ejecutar `npm audit` con regularidad
- [ ] Tras actualizar desde versiones antiguas: repasar la lista completa en [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) (en alemán)

## Rotar la clave maestra

Es necesario si la clave se ha compartido, ha estado sin cifrar en copias de seguridad o alguien con acceso ha dejado el equipo. **Detén antes el servidor.**

```bash
sudo systemctl stop orange-bar
ORANGE_MASTER_KEY=<clave-antigua> ORANGE_DB_PATH=<ruta-a-la-db> npm run rotate-master-key -- --generate
```

Define la clave nueva como `ORANGE_MASTER_KEY`, arranca y prueba. Solo entonces borra la copia de seguridad creada y la clave antigua.

## Puntos abiertos conocidos

- **Atestación de inicio de sesión en la URL:** sin modo fragmento puede acabar en los logs de la app. Hay que cambiarlo app por app.
- Los **nombres de usuario** se pueden detectar en el registro (intencionado).
- **Fork del juego:** antes de pasar a esta versión, guarda el estado en producción y compáralo.
- La **verificación de passkey** está en varios puntos del código; falta un helper común.
- La **CSP** aún permite estilos inline; el rate limit está solo en la memoria de una instancia.

Guías y brechas corregidas: [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) (en alemán)
