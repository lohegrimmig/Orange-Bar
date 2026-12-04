// Zentrale Konfiguration – alles per Umgebungsvariable überschreibbar.
// Passkeys (WebAuthn) funktionieren nur über HTTPS oder auf localhost.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __configDir = dirname(fileURLToPath(import.meta.url));
const { version: APP_VERSION } = JSON.parse(
  readFileSync(join(__configDir, '..', 'package.json'), 'utf8'),
);

const PORT = Number(process.env.PORT || 8787);

// Relying-Party-ID = Domain, unter der die App läuft (ohne Protokoll/Port).
// In Produktion z. B. "orange-bar.example.com".
export const RP_ID = process.env.ORANGE_RP_ID || 'localhost';
export const RP_NAME = process.env.ORANGE_RP_NAME || 'Orange-Bar';

// Erwartete Origin(s) für WebAuthn-Antworten. Kommagetrennt für mehrere.
export const ORIGINS = (process.env.ORANGE_ORIGINS || `http://localhost:${PORT}`)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

// Externe Apps, die Orange-Bar für Login / Adressfreigabe nutzen dürfen.
// Öffentliche Erstparteien bleiben auch dann erlaubt, wenn ORANGE_TRUSTED_APPS
// gesetzt ist und die Bridge-Origin dabei vergessen wurde.
const LOCAL_APP_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
];
const PUBLIC_APP_ORIGINS = [
  'https://mintlylab.com',
  'https://www.mintlylab.com',
  'https://iotabridge.mintlylab.com',
  'https://iotabridge.assistentenplanung.de',
];
const EXTRA_APP_ORIGINS = (process.env.ORANGE_TRUSTED_APPS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
const rpIdForApps = process.env.ORANGE_RP_ID || 'localhost';
const allowLocalApps = process.env.ORANGE_ALLOW_LOCAL_APPS === '1'
  || rpIdForApps === 'localhost'
  || rpIdForApps === '127.0.0.1';
export const TRUSTED_APP_ORIGINS = [...new Set([
  ...(allowLocalApps ? LOCAL_APP_ORIGINS : []),
  ...PUBLIC_APP_ORIGINS,
  ...EXTRA_APP_ORIGINS,
])];

export const config = {
  version: APP_VERSION,
  port: PORT,
  rpId: RP_ID,
  rpName: RP_NAME,
  origins: ORIGINS,
  trustedAppOrigins: TRUSTED_APP_ORIGINS,

  // Verfügbare IOTA-Netzwerke; Nutzer können in der App umschalten.
  iotaNetworks: ['testnet', 'devnet', 'mainnet'],
  // Standard-Netzwerk für neue Nutzer.
  iotaNetwork: process.env.ORANGE_IOTA_NETWORK || 'testnet',
  // Optionale eigene RPC-Endpunkte je Netzwerk, z. B.
  // ORANGE_IOTA_RPC_TESTNET=https://…  ORANGE_IOTA_RPC_MAINNET=https://…
  iotaRpcUrls: {
    testnet: process.env.ORANGE_IOTA_RPC_TESTNET || process.env.ORANGE_IOTA_RPC_URL || '',
    devnet: process.env.ORANGE_IOTA_RPC_DEVNET || '',
    mainnet: process.env.ORANGE_IOTA_RPC_MAINNET || '',
  },

  // Facilitator-Demo (x402-artig): nur registriert, wenn eine Empfänger-Adresse gesetzt ist.
  // Zeigt Merchants/Agenten den vollen Verify-Flow an einer echten Route. Siehe docs/FACILITATOR.md.
  facilitatorDemoPayTo: process.env.ORANGE_FACILITATOR_DEMO_PAYTO || '',
  facilitatorDemoAmountNanos: process.env.ORANGE_FACILITATOR_DEMO_AMOUNT_NANOS || '10000000', // 0,01 IOTA

  // Nutzernamen, die zusätzlich Admin-Rechte bekommen (kommagetrennt).
  // Unabhängig davon wird der allererste registrierte Nutzer Admin.
  adminUsers: (process.env.ORANGE_ADMIN_USERS || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),

  // Pfad zur SQLite-Datenbank.
  dbPath: process.env.ORANGE_DB_PATH || new URL('../data/orange-bar.db', import.meta.url).pathname,

  // Master-Key (hex, 32 Byte) zur Verschlüsselung der Wallet-Schlüssel.
  // Ohne Angabe wird beim ersten Start einer erzeugt und in data/ abgelegt.
  masterKeyHex: process.env.ORANGE_MASTER_KEY || '',

  // Session-Laufzeit in Sekunden (Standard: 7 Tage).
  sessionTtlSeconds: Number(process.env.ORANGE_SESSION_TTL || 7 * 24 * 3600),

  // Wie lange eine vorbereitete Transaktion auf ihre Passkey-Bestätigung
  // warten darf, bevor sie verfällt (Sekunden).
  txChallengeTtlSeconds: Number(process.env.ORANGE_TX_TTL || 120),

  // Wallet-Modus: Standard ist non-custodial (kein Server-Zugriff auf Nutzer-Schlüssel).
  // ORANGE_CUSTODIAL_MODE=1 aktiviert den Legacy-Modus (MiCA-relevant!) – siehe docs/CUSTODIAL.md.
  custodialMode: process.env.ORANGE_CUSTODIAL_MODE === '1',
  walletMode: process.env.ORANGE_CUSTODIAL_MODE === '1' ? 'custodial' : 'non-custodial',
};
