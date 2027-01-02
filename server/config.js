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

// Externe Apps (z. B. Mintly Lab), die Orange-Bar für Login / Adressfreigabe nutzen dürfen.
// ORANGE_ILF_ENGINE_ORIGINS (Life-Forms-Engines) zählt immer mit dazu.
const originList = (raw) => [...new Set(String(raw || '').split(',')
  .map((o) => { try { const u = new URL(o.trim()); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; } })
  .filter(Boolean))];
export const TRUSTED_APP_ORIGINS = originList([
  process.env.ORANGE_TRUSTED_APPS || 'http://localhost:5173,http://localhost:4173,https://mintlylab.com',
  process.env.ORANGE_ILF_ENGINE_ORIGINS || '',
].join(','));

/** "Typ=did:key:…,Typ2=did:key:…" → [{ credentialType, issuerDid }]; Ungültiges → Startfehler. */
export function parseTrustedIssuers(raw) {
  return String(raw || '').split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
    const m = /^([^=\s]+)\s*=\s*(did:key:z[1-9A-HJ-NP-Za-km-z]+|did:iota:(?:[a-z0-9]+:)?0x[0-9a-f]{64})$/.exec(entry);
    if (!m) throw new Error(`ORANGE_TRUSTED_ISSUERS: ungültiger Eintrag „${entry}“ (erwartet: CredentialTyp=did:key:z… oder CredentialTyp=did:iota:…).`);
    return { credentialType: m[1], issuerDid: m[2] };
  });
}

export const config = {
  version: APP_VERSION,
  port: PORT,
  rpId: RP_ID,
  rpName: RP_NAME,
  origins: ORIGINS,
  trustedAppOrigins: TRUSTED_APP_ORIGINS,
  // Seiten, die die Wallet per iframe einbetten dürfen (Standard: keine, Clickjacking-Schutz).
  frameAncestors: originList(process.env.ORANGE_FRAME_ANCESTORS),
  // Zusätzliches Session-Cookie für das iframe (SameSite=None; Secure; Partitioned).
  sessionCrossSite: ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ORANGE_SESSION_CROSS_SITE || '').trim().toLowerCase(),
  ),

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

  // Admins per User-ID (empfohlen) oder Nutzername, kommagetrennt. Zusätzlich:
  // `npm run admin -- grant <nutzer>`. Der erste Nutzer wird NICHT mehr automatisch Admin.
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

  // Barkeeper: open = jeder Nutzer; allowlist = ORANGE_BARKEEPER_ALLOWLIST; disabled = kein Anlegen in der UI
  barkeeperMode: (() => {
    const m = (process.env.ORANGE_BARKEEPER_MODE || 'open').trim().toLowerCase();
    return ['open', 'allowlist', 'disabled'].includes(m) ? m : 'open';
  })(),
  barkeeperAllowlist: (process.env.ORANGE_BARKEEPER_ALLOWLIST || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),

  // Altersprüfung mit Ausweis über Didit (server/identity/didit.js) – beides nötig, sonst aus.
  diditApiKey: (process.env.ORANGE_DIDIT_API_KEY || '').trim(),
  diditWorkflowId: (process.env.ORANGE_DIDIT_WORKFLOW_ID || '').trim(),

  // IOTA Identity (did:iota) — standardmäßig aktiv; Mainnet-DID-Schreiboperationen extra absichern.
  identityIotaEnabled: process.env.ORANGE_IDENTITY_IOTA !== '0',
  identityAllowMainnetWrite: process.env.ORANGE_IDENTITY_ALLOW_MAINNET === '1',

  // walt.id Community Stack (Issuer2 / Verifier2) — leer = nicht angebunden.
  waltidIssuerBaseUrl: (process.env.ORANGE_WALTID_ISSUER_URL || '').replace(/\/+$/, ''),
  waltidVerifierBaseUrl: (process.env.ORANGE_WALTID_VERIFIER_URL || '').replace(/\/+$/, ''),
  // Test-Offers über Issuer2-Management-API (nur mit ORANGE_WALTID_DEV=1 oder localhost).
  waltidDevOffers: ['1', 'true', 'yes', 'on'].includes(
    String(process.env.ORANGE_WALTID_DEV || '').trim().toLowerCase(),
  ),
  // Externe Aussteller, deren Nachweise für Policies zählen – nur der Betreiber entscheidet das.
  trustedIssuers: parseTrustedIssuers(process.env.ORANGE_TRUSTED_ISSUERS),
  waltidDefaultProfile: (process.env.ORANGE_WALTID_PROFILE || 'openBadgeCredential').trim(),
};
