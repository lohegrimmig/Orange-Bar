// Orange-Bar Server: statische PWA + JSON-API.
import express from 'express';
import cookieParser from 'cookie-parser';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { config } from './config.js';
import { sessionMiddleware } from './session.js';
import { rateLimit } from './ratelimit.js';
import { authRouter } from './routes/auth.js';
import { walletRouter } from './routes/wallet.js';
import { payRouter } from './routes/pay.js';
import { twoFactorRouter } from './routes/twofactor.js';
import { pushRouter } from './routes/push.js';
import { projectsRouter } from './routes/projects.js';
import { identityRouter, verifyRouter } from './routes/identity.js';
import { ilfRouter } from './routes/ilf.js';
import { startBalanceWatcher } from './push.js';
import { cleanupExpired } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by');

const BASE = config.httpBase || '';
const p = (suffix) => (BASE ? `${BASE}${suffix}` : suffix);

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
app.use(p('/api/pay'), gameCors);
app.use(p('/api/projects'), gameCors);
app.use(p('/api/verify'), gameCors);

app.use(p('/api/auth/login'), rateLimit({ windowMs: 60_000, max: 30 }));
app.use(p('/api/auth/register'), rateLimit({ windowMs: 60_000, max: 30 }));
app.use(p('/api/auth'), authRouter);
app.use(p('/api/2fa'), rateLimit({ windowMs: 60_000, max: 15 }), twoFactorRouter);
app.use(p('/api/wallet'), walletRouter);
app.use(p('/api/push'), pushRouter);
app.use(p('/api/projects'), projectsRouter);
app.use(p('/api/pay'), payRouter);
app.use(p('/api/identity'), identityRouter);
app.use(p('/api/verify'), verifyRouter);
app.use(p('/api/ilf'), ilfRouter);

app.get(p('/api/health'), (_req, res) => {
  res.json({
    ok: true,
    rpId: config.rpId,
    networks: config.iotaNetworks,
    defaultNetwork: config.iotaNetwork,
    httpBase: BASE || null,
  });
});

const publicDir = join(__dirname, '..', 'public');
const indexTemplate = readFileSync(join(publicDir, 'index.html'), 'utf8');

function serveIndex(_req, res) {
  const html = indexTemplate.replace(/__ORANGE_BAR_HTTP_BASE__/g, BASE);
  res.type('html').send(html);
}

if (BASE) {
  app.get(BASE, serveIndex);
  app.get(`${BASE}/`, serveIndex);
} else {
  app.get('/', serveIndex);
}

app.use(BASE || '/', express.static(publicDir, { index: false }));

setInterval(cleanupExpired, 60_000).unref();

if (process.env.ORANGE_DISABLE_WATCHER !== '1') {
  startBalanceWatcher(Number(process.env.ORANGE_WATCH_INTERVAL_MS || 30_000));
}

app.listen(config.port, () => {
  const local = config.rpId === 'localhost';
  console.log(`[orange-bar] Server hört auf Port ${config.port}`);
  console.log(`[orange-bar] HTTP-Basis: ${BASE || '(root)'}`);
  console.log(`[orange-bar] RP-ID: ${config.rpId} | Origins: ${config.origins.join(', ')}`);
  console.log(`[orange-bar] IOTA-Standardnetzwerk: ${config.iotaNetwork}`);
  if (local) {
    console.log('[orange-bar] Lokaler Entwicklungsmodus – erreichbar auf DIESEM Rechner unter');
    console.log(`[orange-bar]   http://localhost:${config.port}${BASE || ''}`);
    console.log('[orange-bar] Für echte Nutzer/Handys: HTTPS + eigene Domain, ORANGE_RP_ID & ORANGE_ORIGINS setzen.');
  }
});
