// Orange-Bar Server: statische PWA + JSON-API.
import express from 'express';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config } from './config.js';
import { sessionMiddleware } from './session.js';
import { rateLimit } from './ratelimit.js';
import { authRouter } from './routes/auth.js';
import { externalRouter } from './routes/external.js';
import { appLoginRouter } from './routes/app-login.js';
import { walletRouter } from './routes/wallet.js';
import { payRouter } from './routes/pay.js';
import { agentRouter } from './routes/agent.js';
import { twoFactorRouter } from './routes/twofactor.js';
import { pushRouter } from './routes/push.js';
import { projectsRouter } from './routes/projects.js';
import { directoryRouter } from './routes/directory.js';
import { recheckListings } from './directory.js';
import { identityRouter, verifyRouter } from './routes/identity.js';
import { didResolverRouter } from './routes/did-resolver.js';
import { facilitatorRouter } from './routes/facilitator.js';
import { ilfRouter } from './routes/ilf.js';
import { legalRouter } from './routes/legal.js';
import { loadLegalConfig } from './legal.js';
import { startBalanceWatcher } from './push.js';
import { cleanupExpired } from './db.js';
import { adminStatus } from './admin.js';
import { checkMasterKey } from './key-check.js';
import { issuerRouter } from './routes/issuer.js';
import { securityHeaders } from './security-headers.js';
import { trustProxyFromEnv, describeTrustProxy, proxyMisconfigWarning } from './client-ip.js';
import { mintlyLoginSecretFromEnv, appLoginStatus, trustedEngineOriginsFromEnv } from './lib/mintlyShopLink.js';
import { logWaltidIntegrationHints } from './identity/waltid-startup.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Falscher Master-Key → sofort abbrechen statt später überall Entschlüsselungsfehler.
const keyCheck = checkMasterKey();

const app = express();
app.disable('x-powered-by');
// Echte Client-IP hinter nginx/Caddy/Docker – sonst teilen sich alle Nutzer ein Rate-Limit.
const trustProxy = trustProxyFromEnv();
app.set('trust proxy', trustProxy);
app.use(proxyMisconfigWarning());
app.use(securityHeaders({
  connectOrigins: config.trustedAppOrigins,
  frameAncestors: config.frameAncestors,
}));

app.use(express.json({ limit: '64kb' }));
app.use(cookieParser());
app.use(sessionMiddleware);

// CORS nur für die vom Spiel (fremde Origin) aufgerufenen APIs: Zahlungsanfragen
// und öffentliche Projekt-Infos. Bewusst OHNE credentials – session-gebundene
// Endpunkte (Wallet, Barkeeper, Gas-Bezug) bleiben damit same-origin.
const gameCors = (req, res, next) => {
  const origin = req.get('origin');
  if (origin) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
};
// Agent-API: Cross-Origin + Bearer (kein Cookie). Authorization-Header erlaubt.
const agentCors = (req, res, next) => {
  const origin = req.get('origin');
  if (origin) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
};
app.use('/api/pay', gameCors);
app.use('/api/projects', gameCors);
app.use('/api/verify', gameCors);
app.use('/api/agent', agentCors);
// Facilitator: fremde Merchants/Resource-Server rufen /verify und /settle auf;
// die Demo-Route wird direkt von Agenten (ohne Cookie) aufgerufen.
app.use('/api/facilitator', gameCors);

// Brute-Force-Schutz gezielt auf die sensiblen POST-Endpunkte (Login/Register).
// Bewusst NICHT auf GET /me & Co., die legitim häufig gepollt werden.
app.use('/api/auth/login', rateLimit({ windowMs: 60_000, max: 30 }));
app.use('/api/auth/register', rateLimit({ windowMs: 60_000, max: 30 }));
app.use('/api/auth', authRouter);
app.use('/api/auth/external', externalRouter);
app.use('/api/app-login', appLoginRouter);
app.use('/api/2fa', rateLimit({ windowMs: 60_000, max: 15 }), twoFactorRouter);
app.use('/api/wallet', walletRouter);
app.use('/api/push', pushRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/directory', directoryRouter);
app.use('/api/pay', payRouter);
app.use('/api/agent', agentRouter);
app.use('/api/identity', identityRouter);
app.use('/api/issuer', issuerRouter);
app.use('/api/did', didResolverRouter);
app.use('/api/verify', verifyRouter);
app.use('/api/ilf', ilfRouter);
app.use('/api/facilitator', facilitatorRouter);
app.use(legalRouter);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    version: config.version,
    rpId: config.rpId,
    networks: config.iotaNetworks,
    defaultNetwork: config.iotaNetwork,
    walletMode: config.walletMode,
    custodialMode: config.custodialMode,
  });
});

app.get('/api/config', (_req, res) => {
  res.json({
    walletMode: config.walletMode,
    custodialMode: config.custodialMode,
    version: config.version,
    rpName: config.rpName,
    rpId: config.rpId,
    networks: config.iotaNetworks,
    barkeeperMode: config.barkeeperMode,
    trustedApps: config.trustedAppOrigins,
  });
});

app.use(express.static(join(__dirname, '..', 'public')));

setInterval(cleanupExpired, 60_000).unref();
setInterval(() => void recheckListings(), 3_600_000).unref();

// Guthaben-Beobachter für Eingang-Benachrichtigungen (deaktivierbar für Tests).
if (process.env.ORANGE_DISABLE_WATCHER !== '1') {
  startBalanceWatcher(Number(process.env.ORANGE_WATCH_INTERVAL_MS || 30_000));
}

/** Start-Log: welche vertrauten Apps nutzen schon ein eigenes Login-Secret (v2)? */
function logAppLoginStatus(trustedOrigins) {
  let status;
  try {
    status = appLoginStatus(trustedOrigins);
  } catch (err) {
    console.warn(`[orange-bar] ⚠️  ORANGE_APP_LOGIN_SECRETS ungültig – App-Login per eigenem Secret deaktiviert: ${err.message}`);
    return;
  }
  if (status.perApp.length) {
    console.log(`[orange-bar] App-Login v2 (eigenes Secret): ${status.perApp.join(', ')}`);
  }
  if (!status.legacy.length) return;
  if (!status.legacyAllowed) {
    console.warn(`[orange-bar] ⚠️  Kein eigenes Login-Secret, Legacy aus (ORANGE_APP_LOGIN_LEGACY=0) – Login gesperrt für: ${status.legacy.join(', ')}`);
    return;
  }
  try {
    mintlyLoginSecretFromEnv();
    console.warn(`[orange-bar] ⚠️  App-Login noch mit gemeinsamem Secret (v1, ohne Audience): ${status.legacy.join(', ')} – siehe docs/EXTERNAL_APP_LOGIN.md`);
  } catch (err) {
    console.warn(`[orange-bar] ⚠️  Externer App-Login (HMAC) deaktiviert für ${status.legacy.join(', ')}: ${err.message}`);
  }
}

function logAdminStatus() {
  const { admins, unclaimedNames, unknownIds } = adminStatus();
  console.log(`[orange-bar] Admins: ${admins.length ? admins.map((a) => a.username).join(', ') : 'keine (npm run admin -- grant <nutzer>)'}`);
  for (const n of unclaimedNames) {
    console.warn(`[orange-bar] ⚠️  ORANGE_ADMIN_USERS: "${n}" ist noch nicht registriert – wer den Namen zuerst wählt, wird Admin. Selbst registrieren oder User-ID eintragen.`);
  }
  for (const id of unknownIds) console.warn(`[orange-bar] ⚠️  ORANGE_ADMIN_USERS: User-ID ${id} existiert nicht.`);
}

// ORANGE_BIND_HOST=127.0.0.1: nur über den lokalen Reverse-Proxy erreichbar.
const listenArgs = process.env.ORANGE_BIND_HOST ? [config.port, process.env.ORANGE_BIND_HOST] : [config.port];
app.listen(...listenArgs, () => {
  const local = config.rpId === 'localhost';
  const legal = loadLegalConfig();
  console.log(`[orange-bar] Server hört auf ${process.env.ORANGE_BIND_HOST || '*'}:${config.port}`);
  console.log(`[orange-bar] Im Browser öffnen: ${config.origins[0]}`);
  console.log(`[orange-bar] Version ${config.version} | Wallet-Modus: ${config.walletMode}`);
  if (!legal.configured && !local) {
    console.warn('[orange-bar] ⚠️  Rechtstexte nicht konfiguriert (ORANGE_LEGAL_NAME, E-Mail, Adresse).');
    console.warn('[orange-bar] ⚠️  Impressum/Datenschutz zeigen Platzhalter – siehe docs/LEGAL.md');
  } else if (!legal.configured) {
    console.log('[orange-bar] Rechtstexte: Platzhalter (lokal ok) – für Produktion ORANGE_LEGAL_* setzen, siehe docs/LEGAL.md');
  } else {
    console.log(`[orange-bar] Rechtstexte: ${legal.displayName} (/legal/impressum)`);
  }
  if (config.custodialMode) {
    console.warn('[orange-bar] ⚠️  CUSTODIAL-MODUS AKTIV (ORANGE_CUSTODIAL_MODE=1)');
    console.warn('[orange-bar] ⚠️  Nutzer-Schlüssel liegen auf dem Server – MiCA-CASP-Pflicht in der EU möglich!');
    console.warn('[orange-bar] ⚠️  Siehe docs/CUSTODIAL.md – Standard ist Non-Custodial ohne diese Variable.');
  } else {
    console.log('[orange-bar] Non-Custodial-Modus (Standard): Server signiert keine Nutzer-Transaktionen.');
  }
  if (!config.custodialMode && config.trustedAppOrigins.length) {
    // Upstream-Apps (ORANGE_TRUSTED_APPS) + ILF-Engines (ORANGE_ILF_ENGINE_ORIGINS)
    logAppLoginStatus([...config.trustedAppOrigins, ...trustedEngineOriginsFromEnv()]);
  }
  logAdminStatus();
  logWaltidIntegrationHints();
  if (!config.diditApiKey !== !config.diditWorkflowId) {
    console.warn('[orange-bar] ⚠️  Altersprüfung aus: ORANGE_DIDIT_API_KEY und ORANGE_DIDIT_WORKFLOW_ID müssen beide gesetzt sein.');
  }
  if (keyCheck.status === 'recorded-existing') console.log('[orange-bar] Master-Key-Fingerabdruck gespeichert (Bestandsdaten) – ab jetzt wird ein falscher Key beim Start erkannt.');
  console.log(`[orange-bar] Trust proxy: ${describeTrustProxy(trustProxy)}`);
  console.log(`[orange-bar] RP-ID: ${config.rpId} | Origins: ${config.origins.join(', ')}`);
  console.log(`[orange-bar] IOTA-Standardnetzwerk: ${config.iotaNetwork}`);
  if (local) {
    console.log('[orange-bar] Lokaler Entwicklungsmodus – erreichbar auf DIESEM Rechner unter');
    console.log(`[orange-bar]   http://localhost:${config.port}`);
    console.log('[orange-bar] Für echte Nutzer/Handys: HTTPS + eigene Domain, ORANGE_RP_ID & ORANGE_ORIGINS setzen.');
  }
});
