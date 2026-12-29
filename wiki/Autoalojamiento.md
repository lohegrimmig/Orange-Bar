🌐 [Deutsch](Selbst-hosten) · [English](Self-Hosting) · **Español**

## ¿Te conviene?

**Normalmente no.** Para usuarios y juegos, la wallet alojada en [wallet.mintlylab.com](https://wallet.mintlylab.com) es la opción más sencilla. Para tu juego basta allí con un [proyecto](Integrar-tu-App).

| Wallet alojada | Wallet propia |
|---|---|
| una cuenta para todas las apps de allí | cuenta propia y, normalmente, también dirección propia |
| nada que operar | actualizaciones, copias de seguridad, clave maestra, aviso legal y privacidad corren de tu cuenta |
| el operador decide las reglas y las apps autorizadas | las decides tú |
| confías en el operador y en su servidor | controlas el servidor, los datos y el código que se entrega |

Alojarla tú merece la pena si

- necesitas reglas propias, por ejemplo quién puede crear proyectos o qué apps pueden presentar transacciones y mensajes en el popup,
- no quieres depender de un servidor ajeno,
- quieres tener los datos de usuario y la marca bajo tu propio dominio,
- quieres probar o seguir desarrollando Orange-Bar (para eso basta con [ejecutarla en local](#arrancar-en-local)).

## Requisitos

- Node.js 20 o posterior
- Para usuarios reales: dominio propio con **HTTPS** detrás de un proxy inverso (p. ej., nginx o Caddy)
- Espacio para la base de datos SQLite (estándar: `data/orange-bar.db`)

## Arrancar en local

```bash
git clone https://github.com/lohegrimmig/Orange-Bar.git
cd Orange-Bar
npm install
npm start
```

Abre la dirección que aparece en el terminal (estándar: `http://localhost:8787`) **en el mismo equipo**. Para el móvil necesitas HTTPS, p. ej., mediante un túnel (Cloudflare Tunnel, ngrok, Tailscale), y `ORANGE_RP_ID` + `ORANGE_ORIGINS` apuntando a ese dominio.

## Funcionamiento en producción

Define como mínimo:

```bash
NODE_ENV=production
ORANGE_RP_ID=wallet.deineapp.com
ORANGE_ORIGINS=https://wallet.deineapp.com
ORANGE_MASTER_KEY=<64 caracteres hex, p. ej. openssl rand -hex 32>
ORANGE_TRUSTED_APPS=https://deineapp.com
ORANGE_BIND_HOST=127.0.0.1
```

- Las variables deben estar en el **entorno del proceso** (p. ej., `EnvironmentFile` de systemd).
- Fija `ORANGE_RP_ID` pronto: las passkeys están vinculadas a ese dominio.
- Guarda la clave maestra en un lugar seguro. Una clave errónea impide el arranque.
- El proxy debe añadir `X-Forwarded-For` (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`) y no debe sobrescribir las cabeceras de seguridad de la app.
- Configura el aviso legal y la privacidad: [Legal y cumplimiento](Legal-y-Cumplimiento).
- Haz primero una prueba completa en Testnet. Después, completa la [lista de comprobación del operador](Seguridad#lista-de-comprobación-del-operador).

Todas las variables: [Configuración](Configuracion).

## Administradores

Nadie se convierte en administrador automáticamente. Los administradores pueden ocultar entradas de la lista de apps.

```bash
npm run admin -- list
npm run admin -- grant <nombre-de-usuario|user-id>
npm run admin -- revoke <nombre-de-usuario|user-id>
```

## Actualizar

Haz antes una copia de seguridad de la base de datos.

```bash
cd /ruta/a/Orange-Bar
git pull origin main
npm ci
bash scripts/assert-repo-complete.sh
npm test                      # recomendado
sudo systemctl restart orange-bar
curl -sS https://wallet.deineapp.com/api/health
```

La respuesta debe mostrar `ok: true` y la nueva `version`. Las apps instaladas cargan el nuevo frontend tras cerrarlas por completo y volver a abrirlas.

## Despliegue automático

El workflow [.github/workflows/deploy.yml](https://github.com/lohegrimmig/Orange-Bar/blob/main/.github/workflows/deploy.yml) se ejecuta en **cada push a `main`** (o manualmente), pero necesita los secrets de abajo. Si faltan, se detiene y despliegas [a mano](#actualizar). Secuencia: tests → SSH → `git reset --hard origin/main` → reinicio → health check, con rollback en caso de error.

| Secret del repositorio | Finalidad |
|---|---|
| `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_PATH` | destino y acceso |
| `DEPLOY_KNOWN_HOSTS` | clave de host del servidor (obligatorio) |
| `DEPLOY_DB_PATH` | recomendado: copia de seguridad antes de cada despliegue |
| `DEPLOY_PORT`, `DEPLOY_SERVICE`, `DEPLOY_HEALTH_URL`, `DEPLOY_LOCAL_HEALTH_URL` | opcional |

⚠️ Pon en `DEPLOY_HEALTH_URL` tu propia dirección. Los cambios locales en el servidor se pierden al desplegar.

Guías: [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) (en alemán; secrets de despliegue) · [docs/DEPLOY.de.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/DEPLOY.de.md) (en alemán)
