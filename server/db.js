// SQLite-Persistenz: Nutzer, Passkey-Credentials, Sessions, Challenges,
// ausstehende Transaktionen, Zahlungsanfragen (In-Game-SDK) und Gas Station.
// Schema-Migrationen laufen über PRAGMA user_version.
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.js';

mkdirSync(dirname(config.dbPath), { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ---------- Migrationen ----------
const MIGRATIONS = [
  // v1: Grundschema
  `
  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,          -- UUID
    username      TEXT NOT NULL UNIQUE,
    display_name  TEXT NOT NULL,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS credentials (
    id              TEXT PRIMARY KEY,        -- Credential-ID (base64url)
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    public_key      BLOB NOT NULL,           -- COSE Public Key
    counter         INTEGER NOT NULL DEFAULT 0,
    transports      TEXT,                    -- JSON-Array
    device_type     TEXT,
    backed_up       INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS wallets (
    user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    address         TEXT NOT NULL UNIQUE,
    key_ciphertext  BLOB NOT NULL,           -- AES-256-GCM: iv || tag || ciphertext
    scheme          TEXT NOT NULL DEFAULT 'ed25519',
    created_at      INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token       TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS challenges (
    id          TEXT PRIMARY KEY,            -- UUID
    kind        TEXT NOT NULL,               -- register | login | tx | 2fa | totp-setup
    user_id     TEXT,
    challenge   TEXT NOT NULL,
    payload     TEXT,                        -- JSON
    expires_at  INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pay_requests (
    id          TEXT PRIMARY KEY,
    origin      TEXT NOT NULL,
    to_address  TEXT NOT NULL,
    amount      TEXT NOT NULL,               -- Nanos als String
    memo        TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    tx_digest   TEXT,
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
  `,
  // v2: Admin, Netzwerk-Präferenz, 2FA, Gas Station
  `
  ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN network TEXT NOT NULL DEFAULT 'testnet';
  ALTER TABLE users ADD COLUMN totp_secret BLOB;                -- verschlüsselt
  ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS gas_station (
    id              INTEGER PRIMARY KEY CHECK (id = 1),
    address         TEXT NOT NULL,
    key_ciphertext  BLOB NOT NULL,
    enabled         INTEGER NOT NULL DEFAULT 0,
    amount_nanos    TEXT NOT NULL DEFAULT '100000000',          -- 0,1 IOTA Startgas
    created_at      INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS gas_grants (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network     TEXT NOT NULL,
    amount      TEXT NOT NULL,
    kind        TEXT NOT NULL,               -- auto | manual
    tx_digest   TEXT,
    status      TEXT NOT NULL,               -- success | failed
    error       TEXT,
    created_at  INTEGER NOT NULL
  );
  `,
  // v3: benannte Passkeys (Geräte) – mehrere pro Konto
  `
  ALTER TABLE credentials ADD COLUMN label TEXT;
  `,
  // v4: Web-Push-Abonnements für eingehende-Zahlung-Benachrichtigungen
  `
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint    TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p256dh      TEXT NOT NULL,
    auth        TEXT NOT NULL,
    created_at  INTEGER NOT NULL
  );
  -- Zuletzt gesehener Kontostand je Nutzer/Netzwerk, um Eingänge zu erkennen.
  CREATE TABLE IF NOT EXISTS balance_watch (
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network       TEXT NOT NULL,
    last_balance  TEXT NOT NULL,
    PRIMARY KEY (user_id, network)
  );
  `,
  // v5: Multi-Tenant "Barkeeper"-Projekte mit eigener Gas Station und
  // Pro-Nutzer-Limit. Jeder eingebundene Betreiber = Barkeeper eines Projekts.
  `
  CREATE TABLE IF NOT EXISTS projects (
    id                    TEXT PRIMARY KEY,       -- öffentliche Projekt-ID (SDK)
    barkeeper_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name                  TEXT NOT NULL,
    secret_hash           TEXT NOT NULL,          -- SHA-256 des Projekt-Secrets
    station_address       TEXT NOT NULL,
    station_key_ciphertext BLOB NOT NULL,
    network               TEXT NOT NULL DEFAULT 'testnet',
    gas_per_grant         TEXT NOT NULL DEFAULT '50000000',  -- 0,05 IOTA
    max_grants_per_user   INTEGER NOT NULL DEFAULT 1,
    allowed_origins       TEXT NOT NULL DEFAULT '[]',        -- JSON-Array; [] = alle
    enabled               INTEGER NOT NULL DEFAULT 1,
    created_at            INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS project_grants (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network     TEXT NOT NULL,
    amount      TEXT NOT NULL,
    tx_digest   TEXT,
    status      TEXT NOT NULL,                    -- pending | success | failed
    error       TEXT,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_pgrants_pu ON project_grants(project_id, user_id, status);
  ALTER TABLE pay_requests ADD COLUMN project_id TEXT;
  `,
  // v6: Self-Custody (non-custodial via WebAuthn-PRF). Der Wallet-Seed liegt dann
  // NICHT mehr serverseitig, sondern nur per PRF verschlüsselt je Passkey.
  `
  ALTER TABLE wallets ADD COLUMN self_custody INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS self_custody_keys (
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL,
    wrapped       TEXT NOT NULL,   -- base64(iv||ciphertext), PRF-verschlüsselter Seed
    created_at    INTEGER NOT NULL,
    PRIMARY KEY (user_id, credential_id)
  );
  `,
  // v7: Identity Phase 1–2 (siehe docs/IDENTITY_ARCHITECTURE.md).
  // Credential Vault, Alters-Policies je Projekt, Entitlements, Trust-Registry,
  // Verifizierungsanfragen (SDK) und der Instanz-Aussteller (Demo, did:key).
  `
  ALTER TABLE wallets ADD COLUMN public_key BLOB;          -- Ed25519-Pubkey (für did:key)
  ALTER TABLE projects ADD COLUMN age_policy INTEGER NOT NULL DEFAULT 0;  -- 0 | 16 | 18

  -- Vault: verschlüsselte Verifiable Credentials des Nutzers.
  -- ("credentials" ist bereits die WebAuthn-Tabelle, daher eigener Name.)
  CREATE TABLE IF NOT EXISTS credentials_vault (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type         TEXT NOT NULL,            -- z. B. 'AgeCredential'
    issuer_did   TEXT NOT NULL,
    format       TEXT NOT NULL,            -- 'jwt-vc' (SD-JWT/BBS+ folgen mit Framework-Release)
    ciphertext   BLOB NOT NULL,            -- AES-256-GCM-verschlüsseltes VC
    demo         INTEGER NOT NULL DEFAULT 0,
    expires_at   INTEGER,
    created_at   INTEGER NOT NULL
  );

  -- Gecachte, datensparsame Prüf-Ergebnisse: KEINE Geburtsdaten/Namen,
  -- nur "Policy erfüllt / von wem / bis wann / Proof-Hash fürs Audit".
  CREATE TABLE IF NOT EXISTS entitlements (
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    policy_id    TEXT NOT NULL,            -- 'age16' | 'age18'
    issuer_did   TEXT NOT NULL,
    proof_hash   TEXT NOT NULL,
    verified_at  INTEGER NOT NULL,
    expires_at   INTEGER NOT NULL,
    PRIMARY KEY (user_id, project_id, policy_id)
  );

  -- Welche Aussteller-DIDs für welchen Credential-Typ akzeptiert werden.
  CREATE TABLE IF NOT EXISTS trusted_issuers (
    scope           TEXT NOT NULL,         -- 'instance' oder eine project_id
    credential_type TEXT NOT NULL,
    issuer_did      TEXT NOT NULL,
    demo            INTEGER NOT NULL DEFAULT 0,  -- Demo-Aussteller: auf Mainnet abgelehnt
    note            TEXT,
    PRIMARY KEY (scope, credential_type, issuer_did)
  );

  -- Verifizierungsanfragen aus dem SDK (Spiegelbild der pay_requests).
  CREATE TABLE IF NOT EXISTS verify_requests (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    policy_id   TEXT NOT NULL,
    origin      TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',  -- pending|verified|rejected|expired
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );

  -- Instanz-Aussteller (Demo): Ed25519-Keypair + did:key, wie die Gas Station verwahrt.
  CREATE TABLE IF NOT EXISTS instance_issuer (
    id             INTEGER PRIMARY KEY CHECK (id = 1),
    did            TEXT NOT NULL,
    key_ciphertext BLOB NOT NULL,
    created_at     INTEGER NOT NULL
  );
  `,
  // v8: KI-Agent-Tokens (Propose-only) – siehe docs/AGENT_ARCHITECTURE.md.
  // Klartext-Token wird nie gespeichert, nur SHA-256-Hash. Kein Signing.
  `
  CREATE TABLE IF NOT EXISTS agent_tokens (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash        TEXT NOT NULL UNIQUE,
    label             TEXT NOT NULL,
    scopes            TEXT NOT NULL DEFAULT '["read","pay_request"]',
    max_amount_nanos  TEXT,
    allowed_to        TEXT NOT NULL DEFAULT '[]',
    expires_at        INTEGER NOT NULL,
    last_used_at      INTEGER,
    revoked_at        INTEGER,
    created_at        INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_tokens_user ON agent_tokens(user_id);
  CREATE INDEX IF NOT EXISTS idx_agent_tokens_hash ON agent_tokens(token_hash);
  `,
  // v9: Agent Phase 2 – Tageslimit, Projekt-/Netzwerk-Bindung, Usage-Tracking.
  `
  ALTER TABLE agent_tokens ADD COLUMN daily_limit_nanos TEXT;
  ALTER TABLE agent_tokens ADD COLUMN project_id TEXT;
  ALTER TABLE agent_tokens ADD COLUMN network_lock TEXT;
  CREATE TABLE IF NOT EXISTS agent_usage (
    token_id       TEXT NOT NULL REFERENCES agent_tokens(id) ON DELETE CASCADE,
    day            TEXT NOT NULL,
    amount_nanos   TEXT NOT NULL DEFAULT '0',
    request_count  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (token_id, day)
  );
  `,
  // v10: Agent Phase 3 – separates Stations-Float (Barkeeper-ähnlich).
  // Schlüssel = Betriebs-Wallet des Kontoinhabers, nicht User-PRF-Wallet.
  `
  CREATE TABLE IF NOT EXISTS agent_stations (
    id                 TEXT PRIMARY KEY,
    user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label              TEXT NOT NULL,
    address            TEXT NOT NULL UNIQUE,
    key_ciphertext     BLOB NOT NULL,
    network            TEXT NOT NULL DEFAULT 'testnet',
    max_amount_nanos   TEXT,
    daily_limit_nanos  TEXT,
    allowed_to         TEXT NOT NULL DEFAULT '[]',
    enabled            INTEGER NOT NULL DEFAULT 1,
    created_at         INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agent_stations_user ON agent_stations(user_id);
  CREATE TABLE IF NOT EXISTS agent_station_payments (
    id           TEXT PRIMARY KEY,
    station_id   TEXT NOT NULL REFERENCES agent_stations(id) ON DELETE CASCADE,
    token_id     TEXT,
    to_address   TEXT NOT NULL,
    amount       TEXT NOT NULL,
    memo         TEXT,
    tx_digest    TEXT,
    status       TEXT NOT NULL,
    error        TEXT,
    created_at   INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_asp_station ON agent_station_payments(station_id, created_at);
  CREATE TABLE IF NOT EXISTS agent_station_usage (
    station_id     TEXT NOT NULL REFERENCES agent_stations(id) ON DELETE CASCADE,
    day            TEXT NOT NULL,
    amount_nanos   TEXT NOT NULL DEFAULT '0',
    request_count  INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (station_id, day)
  );
  ALTER TABLE agent_tokens ADD COLUMN station_id TEXT;
  `,
  // v11: Idempotenz für Stations-Zahlungen (Agent-Retries dürfen nicht doppelt auszahlen).
  `
  ALTER TABLE agent_station_payments ADD COLUMN idempotency_key TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_asp_idem
    ON agent_station_payments(station_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;
  `,
  // v12: Minimaler x402-artiger Facilitator (verify-only, keine Custody).
  // Ein Tx-Digest verbraucht seinen Zahlungsbeweis genau einmal (Replay-Schutz
  // über den PRIMARY KEY) – siehe docs/FACILITATOR.md.
  `
  CREATE TABLE IF NOT EXISTS facilitator_receipts (
    digest        TEXT PRIMARY KEY,
    network       TEXT NOT NULL,
    pay_to        TEXT NOT NULL,
    amount_nanos  TEXT NOT NULL,
    resource      TEXT,
    settled_at    INTEGER NOT NULL
  );
  `,
  // v13: Facilitator-Nonces. Jede 402-Antwort bekommt eine Einmal-Nonce; ein
  // Zahlungsbeweis gilt nur mit Signatur des Tx-Absenders über Nonce + Digest und
  // nur für Transaktionen nach Ausgabe der Nonce (gegen Front-Running/Fremd-Digests).
  `
  CREATE TABLE IF NOT EXISTS facilitator_nonces (
    nonce         TEXT PRIMARY KEY,
    network       TEXT NOT NULL,
    pay_to        TEXT NOT NULL,
    amount_nanos  TEXT NOT NULL,
    resource      TEXT,
    issued_at     INTEGER NOT NULL,              -- ms
    expires_at    INTEGER NOT NULL,              -- s (wie challenges)
    used_at       INTEGER
  );
  ALTER TABLE facilitator_receipts ADD COLUMN nonce TEXT;
  ALTER TABLE facilitator_receipts ADD COLUMN payer TEXT;
  `,
  // v14: TOTP-Replay-Schutz – zuletzt akzeptierter Zeitschritt; ein Code gilt nur einmal.
  `
  ALTER TABLE users ADD COLUMN totp_last_step INTEGER;
  `,
  // v15: Instanz-Metadaten, u. a. Fingerabdruck des Master-Keys (falscher Key → Start bricht ab).
  `
  CREATE TABLE IF NOT EXISTS instance_meta (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL
  );
  `,
  // v16: App-Liste – Projekte tragen sich selbst ein (server/directory.js).
  `
  ALTER TABLE projects ADD COLUMN login_count INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS project_listings (
    project_id   TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    url          TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    verified_at  INTEGER NOT NULL,               -- 0 = vom Betreiber entfernt
    checked_at   INTEGER NOT NULL,
    hidden       INTEGER NOT NULL DEFAULT 0,     -- vom Admin ausgeblendet
    created_at   INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS project_reports (
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (project_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_pay_project ON pay_requests(project_id, status);
  `,
  // v17: On-Chain did:iota je Nutzer und Netzwerk (eine aktive Identität pro Netz).
  `
  CREATE TABLE IF NOT EXISTS user_iota_dids (
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network     TEXT NOT NULL,
    did         TEXT NOT NULL,
    object_id   TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',  -- pending | active | deactivated
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (user_id, network)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_user_iota_dids_did ON user_iota_dids(did);
  `,
  // v18: v1.8.0 trug Aussteller hochgeladener Nachweise ungeprüft als vertrauenswürdig
  // ein. Diese Einträge und die darauf beruhenden Entitlements entfernen.
  `
  DELETE FROM entitlements WHERE EXISTS (
    SELECT 1 FROM trusted_issuers t
    WHERE t.issuer_did = entitlements.issuer_did AND t.scope = 'instance' AND t.demo = 0
      AND (t.note LIKE 'walt.id OID4VCI (%' OR t.note = 'OID4VCI external issuer'));
  DELETE FROM trusted_issuers
  WHERE scope = 'instance' AND demo = 0
    AND (note LIKE 'walt.id OID4VCI (%' OR note = 'OID4VCI external issuer');
  `,
  // v19: Altersprüfung mit Ausweis. Eigener Aussteller-Schlüssel für geprüfte Nachweise
  // (getrennt vom Demo-Aussteller); age_checks enthält bewusst keine Ausweisdaten.
  `
  CREATE TABLE IF NOT EXISTS verified_issuer (
    id             INTEGER PRIMARY KEY CHECK (id = 1),
    did            TEXT NOT NULL,
    key_ciphertext BLOB NOT NULL,
    created_at     INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS age_checks (
    id          TEXT PRIMARY KEY,           -- zufällig, zugleich vendor_data beim Prüfdienst
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id  TEXT NOT NULL UNIQUE,       -- Sitzung beim Prüfdienst
    workflow_id TEXT NOT NULL,
    url         TEXT,                       -- nur solange offen
    status      TEXT NOT NULL DEFAULT 'pending',  -- pending|issued|declined|expired|underage
    created_at  INTEGER NOT NULL,
    expires_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_age_checks_user ON age_checks(user_id, created_at);
  `,
  // v20: Altersprüfung gegen weitergeleitete Links. return_hash = SHA-256 des Einmal-Codes in der
  // Rückkehr-Adresse, confirmed_at = Inhaber hat auf dem Scan-Gerät per Passkey bestätigt.
  // Neue Status: 'unconfirmed' (Bestätigung fehlt), 'foreign' (Rückkehr in ein anderes Konto).
  `
  ALTER TABLE age_checks ADD COLUMN return_hash TEXT;
  ALTER TABLE age_checks ADD COLUMN confirmed_at INTEGER;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_age_checks_return ON age_checks(return_hash);
  `,
  // v21: Nachprüfung auf Sperrung bei did:iota-Ausstellern. status_ref = Schlüssel-ID und
  // Sperrlisten-Eintrag (JSON, keine Inhalte), status_checked_at = letzte erfolgreiche Prüfung.
  `
  ALTER TABLE entitlements ADD COLUMN status_ref TEXT;
  ALTER TABLE entitlements ADD COLUMN status_checked_at INTEGER;
  `,
  // v22: Aussteller-Seite für Vereine. Der Signaturschlüssel bleibt beim Verein (Passkey);
  // gespeichert werden nur öffentliche Angaben und der verschlüsselte Name, den das Mitglied angibt.
  `
  CREATE TABLE IF NOT EXISTS issuers (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network     TEXT NOT NULL,
    did         TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    join_code   TEXT NOT NULL UNIQUE,
    created_at  INTEGER NOT NULL,
    UNIQUE (user_id, network)
  );
  CREATE TABLE IF NOT EXISTS issuer_members (
    id               TEXT PRIMARY KEY,
    issuer_id        TEXT NOT NULL REFERENCES issuers(id) ON DELETE CASCADE,
    user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label_ciphertext BLOB NOT NULL,
    status           TEXT NOT NULL DEFAULT 'requested',  -- requested | issued | revoked
    status_index     INTEGER,                            -- Platz in der Sperrliste
    credential_id    TEXT,
    expires_at       INTEGER,
    created_at       INTEGER NOT NULL,
    UNIQUE (issuer_id, user_id),
    UNIQUE (issuer_id, status_index)
  );
  `,
];

function migrate() {
  let version = db.pragma('user_version', { simple: true });
  while (version < MIGRATIONS.length) {
    db.transaction(() => {
      db.exec(MIGRATIONS[version]);
      db.pragma(`user_version = ${version + 1}`);
    })();
    version++;
  }
}
migrate();

export const now = () => Math.floor(Date.now() / 1000);

// --- Nutzer ---
export const insertUser = db.prepare(
  'INSERT INTO users (id, username, display_name, created_at, is_admin) VALUES (?, ?, ?, ?, ?)'
);
export const getUserById = db.prepare('SELECT * FROM users WHERE id = ?');
export const getUserByName = db.prepare('SELECT * FROM users WHERE username = ?');
export const countUsers = db.prepare('SELECT COUNT(*) AS n FROM users');
export const listUsers = db.prepare(`
  SELECT u.id, u.username, u.is_admin, u.network, u.totp_enabled, u.created_at, w.address
  FROM users u LEFT JOIN wallets w ON w.user_id = u.id
  ORDER BY u.created_at DESC LIMIT 200`);
export const setUserNetwork = db.prepare('UPDATE users SET network = ? WHERE id = ?');
export const setUserTotp = db.prepare('UPDATE users SET totp_secret = ?, totp_enabled = ?, totp_last_step = NULL WHERE id = ?');
// Atomar: nur ein Zeitschritt NACH dem zuletzt akzeptierten zählt (changes === 1).
export const consumeTotpStep = db.prepare(
  'UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)'
);

// --- Credentials ---
export const insertCredential = db.prepare(`
  INSERT INTO credentials (id, user_id, public_key, counter, transports, device_type, backed_up, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
export const getCredentialById = db.prepare('SELECT * FROM credentials WHERE id = ?');
export const getCredentialsByUser = db.prepare('SELECT * FROM credentials WHERE user_id = ?');
export const updateCredentialCounter = db.prepare('UPDATE credentials SET counter = ? WHERE id = ?');
export const countCredentialsByUser = db.prepare('SELECT COUNT(*) AS n FROM credentials WHERE user_id = ?');
export const deleteCredential = db.prepare('DELETE FROM credentials WHERE id = ? AND user_id = ?');
export const renameCredential = db.prepare('UPDATE credentials SET label = ? WHERE id = ? AND user_id = ?');

// --- Wallets ---
export const insertWallet = db.prepare(
  'INSERT INTO wallets (user_id, address, key_ciphertext, scheme, created_at) VALUES (?, ?, ?, ?, ?)'
);
export const getWalletByUser = db.prepare('SELECT * FROM wallets WHERE user_id = ?');

// --- Self-Custody (WebAuthn-PRF) ---
export const setWalletSelfCustody = db.prepare(
  'UPDATE wallets SET self_custody = ?, key_ciphertext = ? WHERE user_id = ?'
);
export const upsertSelfCustodyKey = db.prepare(`
  INSERT INTO self_custody_keys (user_id, credential_id, wrapped, created_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(user_id, credential_id) DO UPDATE SET wrapped = excluded.wrapped`);
export const getSelfCustodyKeys = db.prepare(
  'SELECT credential_id, wrapped FROM self_custody_keys WHERE user_id = ?');
export const getSelfCustodyKey = db.prepare(
  'SELECT wrapped FROM self_custody_keys WHERE user_id = ? AND credential_id = ?');
export const deleteSelfCustodyKey = db.prepare(
  'DELETE FROM self_custody_keys WHERE user_id = ? AND credential_id = ?');
// Andere, noch hinterlegte Passkeys, die den Wallet-Schlüssel öffnen können.
export const countOtherSelfCustodyKeys = db.prepare(`
  SELECT COUNT(*) AS n FROM self_custody_keys k
  JOIN credentials c ON c.id = k.credential_id AND c.user_id = k.user_id
  WHERE k.user_id = ? AND k.credential_id <> ?`);

// --- Sessions ---
export const insertSession = db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)');
export const getSession = db.prepare('SELECT * FROM sessions WHERE token = ?');
export const deleteSession = db.prepare('DELETE FROM sessions WHERE token = ?');

// --- Challenges ---
export const insertChallenge = db.prepare(
  'INSERT INTO challenges (id, kind, user_id, challenge, payload, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
);
export const getChallenge = db.prepare('SELECT * FROM challenges WHERE id = ?');
export const deleteChallenge = db.prepare('DELETE FROM challenges WHERE id = ?');

// --- Zahlungsanfragen ---
export const insertPayRequest = db.prepare(`
  INSERT INTO pay_requests (id, origin, to_address, amount, memo, status, created_at, expires_at, project_id)
  VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`);
export const getPayRequest = db.prepare('SELECT * FROM pay_requests WHERE id = ?');
// Nur ausstehende Anfragen dürfen ihren Status wechseln – ein einmal gesetzter
// Endzustand (confirmed/failed/rejected/expired) wird nie überschrieben.
export const updatePayRequestStatus = db.prepare(
  "UPDATE pay_requests SET status = ?, tx_digest = ? WHERE id = ? AND status = 'pending'"
);

// --- Gas Station ---
export const getStation = db.prepare('SELECT * FROM gas_station WHERE id = 1');
export const insertStation = db.prepare(
  'INSERT INTO gas_station (id, address, key_ciphertext, enabled, amount_nanos, created_at) VALUES (1, ?, ?, 0, ?, ?)'
);
export const updateStationConfig = db.prepare(
  'UPDATE gas_station SET enabled = ?, amount_nanos = ? WHERE id = 1'
);
export const insertGasGrant = db.prepare(`
  INSERT INTO gas_grants (id, user_id, network, amount, kind, tx_digest, status, error, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
export const listGasGrants = db.prepare(`
  SELECT g.*, u.username FROM gas_grants g JOIN users u ON u.id = g.user_id
  ORDER BY g.created_at DESC LIMIT 50`);

// --- Web-Push ---
export const insertPushSub = db.prepare(`
  INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id,
    p256dh = excluded.p256dh, auth = excluded.auth`);
export const getPushSubsByUser = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?');
export const deletePushSub = db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?');
export const getAllUsersWithPush = db.prepare(
  'SELECT DISTINCT user_id FROM push_subscriptions');

// --- Balance-Watcher ---
export const getBalanceWatch = db.prepare('SELECT * FROM balance_watch WHERE user_id = ? AND network = ?');
export const upsertBalanceWatch = db.prepare(`
  INSERT INTO balance_watch (user_id, network, last_balance) VALUES (?, ?, ?)
  ON CONFLICT(user_id, network) DO UPDATE SET last_balance = excluded.last_balance`);

// --- Barkeeper-Projekte ---
export const insertProject = db.prepare(`
  INSERT INTO projects (id, barkeeper_id, name, secret_hash, station_address,
    station_key_ciphertext, network, gas_per_grant, max_grants_per_user, allowed_origins, enabled, created_at)
  VALUES (@id, @barkeeper_id, @name, @secret_hash, @station_address, @station_key_ciphertext,
    @network, @gas_per_grant, @max_grants_per_user, @allowed_origins, 1, @created_at)`);
export const getProject = db.prepare('SELECT * FROM projects WHERE id = ?');
export const getProjectsByBarkeeper = db.prepare(
  'SELECT * FROM projects WHERE barkeeper_id = ? ORDER BY created_at DESC');
export const updateProjectPolicy = db.prepare(`
  UPDATE projects SET gas_per_grant = @gas_per_grant, max_grants_per_user = @max_grants_per_user,
    allowed_origins = @allowed_origins, enabled = @enabled, network = @network,
    age_policy = @age_policy
  WHERE id = @id AND barkeeper_id = @barkeeper_id`);
export const countProjectLogin = db.prepare('UPDATE projects SET login_count = login_count + 1 WHERE id = ?');
export const updateProjectSecret = db.prepare(
  'UPDATE projects SET secret_hash = ? WHERE id = ? AND barkeeper_id = ?');
export const deleteProject = db.prepare('DELETE FROM projects WHERE id = ? AND barkeeper_id = ?');

// Grant-Zählung & -Protokoll (pending zählt mit → race-sicher).
export const countProjectGrantsForUser = db.prepare(
  "SELECT COUNT(*) AS n FROM project_grants WHERE project_id = ? AND user_id = ? AND status IN ('success','pending')");
export const insertProjectGrant = db.prepare(`
  INSERT INTO project_grants (id, project_id, user_id, network, amount, tx_digest, status, error, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
export const updateProjectGrant = db.prepare(
  'UPDATE project_grants SET status = ?, tx_digest = ?, error = ? WHERE id = ?');
export const listProjectGrants = db.prepare(`
  SELECT g.*, u.username FROM project_grants g JOIN users u ON u.id = g.user_id
  WHERE g.project_id = ? ORDER BY g.created_at DESC LIMIT 50`);

// --- Identity: Wallet-Pubkey (für did:key) ---
export const setWalletPublicKey = db.prepare('UPDATE wallets SET public_key = ? WHERE user_id = ?');

// --- Identity: Credential Vault ---
export const insertVaultCredential = db.prepare(`
  INSERT INTO credentials_vault (id, user_id, type, issuer_did, format, ciphertext, demo, expires_at, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
export const getVaultCredential = db.prepare('SELECT * FROM credentials_vault WHERE id = ? AND user_id = ?');
export const listVaultCredentials = db.prepare(
  'SELECT id, type, issuer_did, format, demo, expires_at, created_at FROM credentials_vault WHERE user_id = ? ORDER BY created_at DESC');
export const deleteVaultCredential = db.prepare('DELETE FROM credentials_vault WHERE id = ? AND user_id = ?');

// --- Identity: Entitlements ---
export const upsertEntitlement = db.prepare(`
  INSERT INTO entitlements (user_id, project_id, policy_id, issuer_did, proof_hash, verified_at, expires_at,
    status_ref, status_checked_at)
  VALUES (@userId, @projectId, @policyId, @issuerDid, @proofHash, @verifiedAt, @expiresAt, @statusRef, @verifiedAt)
  ON CONFLICT(user_id, project_id, policy_id) DO UPDATE SET
    issuer_did = excluded.issuer_did, proof_hash = excluded.proof_hash,
    verified_at = excluded.verified_at, expires_at = excluded.expires_at,
    status_ref = excluded.status_ref, status_checked_at = excluded.status_checked_at`);
// proof_hash: ein inzwischen neu vorgelegter Nachweis bleibt unberührt.
export const markEntitlementChecked = db.prepare(
  'UPDATE entitlements SET status_checked_at = ? WHERE user_id = ? AND project_id = ? AND policy_id = ? AND proof_hash = ?');
export const deleteEntitlement = db.prepare(
  'DELETE FROM entitlements WHERE user_id = ? AND project_id = ? AND policy_id = ? AND proof_hash = ?');
export const getEntitlement = db.prepare(
  'SELECT * FROM entitlements WHERE user_id = ? AND project_id = ? AND policy_id = ?');
export const listEntitlements = db.prepare(
  'SELECT project_id, policy_id, issuer_did, verified_at, expires_at FROM entitlements WHERE user_id = ?');

// --- Identity: Aussteller-Seite (Vereine) ---
export const insertIssuer = db.prepare(`
  INSERT INTO issuers (id, user_id, network, did, name, join_code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
export const getIssuerByUser = db.prepare('SELECT * FROM issuers WHERE user_id = ? AND network = ?');
export const getIssuerByJoinCode = db.prepare('SELECT * FROM issuers WHERE join_code = ?');
export const issuerOwnedBy = db.prepare('SELECT 1 FROM issuers WHERE did = ? AND user_id = ?');
export const setIssuerJoinCode = db.prepare('UPDATE issuers SET join_code = ? WHERE id = ?');
export const requestMembership = db.prepare(`
  INSERT INTO issuer_members (id, issuer_id, user_id, label_ciphertext, created_at) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(issuer_id, user_id) DO UPDATE SET status = 'requested', label_ciphertext = excluded.label_ciphertext,
    status_index = NULL, expires_at = NULL, created_at = excluded.created_at
  WHERE status = 'revoked'`);
export const listIssuerMembers = db.prepare(
  'SELECT * FROM issuer_members WHERE issuer_id = ? ORDER BY created_at DESC, rowid DESC');
export const getIssuerMember = db.prepare('SELECT * FROM issuer_members WHERE id = ? AND issuer_id = ?');
export const getMembership = db.prepare('SELECT * FROM issuer_members WHERE issuer_id = ? AND user_id = ?');
export const setMemberStatusIndex = db.prepare('UPDATE issuer_members SET status_index = ? WHERE id = ?');
export const markMemberIssued = db.prepare(
  "UPDATE issuer_members SET status = 'issued', credential_id = ?, expires_at = ? WHERE id = ?");
export const markMemberRevoked = db.prepare("UPDATE issuer_members SET status = 'revoked' WHERE id = ? AND status = 'issued'");
export const deleteIssuerMember = db.prepare('DELETE FROM issuer_members WHERE id = ?');
export const deleteEntitlementsOfIssuer = db.prepare('DELETE FROM entitlements WHERE user_id = ? AND issuer_did = ?');

// --- Identity: Trust-Registry ---
export const insertTrustedIssuer = db.prepare(`
  INSERT OR IGNORE INTO trusted_issuers (scope, credential_type, issuer_did, demo, note)
  VALUES (?, ?, ?, ?, ?)`);
export const findTrustedIssuer = db.prepare(`
  SELECT * FROM trusted_issuers
  WHERE credential_type = ? AND issuer_did = ? AND scope IN ('instance', ?)`);

// --- Identity: Verifizierungsanfragen (SDK) ---
export const insertVerifyRequest = db.prepare(`
  INSERT INTO verify_requests (id, project_id, policy_id, origin, status, created_at, expires_at)
  VALUES (?, ?, ?, ?, 'pending', ?, ?)`);
export const getVerifyRequest = db.prepare('SELECT * FROM verify_requests WHERE id = ?');
export const updateVerifyRequestStatus = db.prepare('UPDATE verify_requests SET status = ? WHERE id = ?');

// --- Identity: Instanz-Aussteller (Demo) ---
export const getInstanceIssuer = db.prepare('SELECT * FROM instance_issuer WHERE id = 1');
export const insertInstanceIssuer = db.prepare(
  'INSERT INTO instance_issuer (id, did, key_ciphertext, created_at) VALUES (1, ?, ?, ?)');

// --- Identity: Projekt-Policy ---
export const getVerifiedIssuer = db.prepare('SELECT * FROM verified_issuer WHERE id = 1');
export const insertVerifiedIssuer = db.prepare(
  'INSERT INTO verified_issuer (id, did, key_ciphertext, created_at) VALUES (1, ?, ?, ?)');

// --- Identity: Altersprüfung mit Ausweis ---
export const insertAgeCheck = db.prepare(`
  INSERT INTO age_checks (id, user_id, session_id, workflow_id, url, return_hash, created_at, expires_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
export const ageCheckByReturnHash = db.prepare('SELECT * FROM age_checks WHERE return_hash = ?');
export const confirmAgeCheck = db.prepare(
  "UPDATE age_checks SET confirmed_at = ? WHERE id = ? AND user_id = ? AND status = 'pending'");
export const latestAgeCheck = db.prepare(
  'SELECT * FROM age_checks WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1');
export const countAgeChecksSince = db.prepare(
  'SELECT COUNT(*) AS n FROM age_checks WHERE user_id = ? AND created_at > ?');
// Nur offene Prüfungen wechseln den Status – verhindert doppeltes Ausstellen.
export const finishAgeCheck = db.prepare(
  "UPDATE age_checks SET status = ?, url = NULL WHERE id = ? AND status = 'pending'");
export const reopenAgeCheck = db.prepare("UPDATE age_checks SET status = 'pending' WHERE id = ? AND status = 'issued'");
export const setProjectAgePolicy = db.prepare(
  'UPDATE projects SET age_policy = ? WHERE id = ? AND barkeeper_id = ?');

// --- IOTA on-chain DIDs ---
export const upsertUserIotaDid = db.prepare(`
  INSERT INTO user_iota_dids (user_id, network, did, object_id, status, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(user_id, network) DO UPDATE SET
    did = excluded.did, object_id = excluded.object_id,
    status = excluded.status, updated_at = excluded.updated_at`);
export const getUserIotaDid = db.prepare(
  'SELECT * FROM user_iota_dids WHERE user_id = ? AND network = ?');
export const getUserIotaDidByDid = db.prepare('SELECT * FROM user_iota_dids WHERE did = ?');

// --- Agent-Tokens (KI, Propose-only) ---
export const insertAgentToken = db.prepare(`
  INSERT INTO agent_tokens
    (id, user_id, token_hash, label, scopes, max_amount_nanos, allowed_to,
     expires_at, created_at, daily_limit_nanos, project_id, network_lock, station_id)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
export const getAgentTokenByHash = db.prepare(
  'SELECT * FROM agent_tokens WHERE token_hash = ?');
export const getAgentTokenById = db.prepare(
  'SELECT * FROM agent_tokens WHERE id = ?');
export const listAgentTokensByUser = db.prepare(`
  SELECT id, label, scopes, max_amount_nanos, allowed_to, expires_at, last_used_at,
         revoked_at, created_at, daily_limit_nanos, project_id, network_lock, station_id
  FROM agent_tokens WHERE user_id = ? ORDER BY created_at DESC`);
export const revokeAgentToken = db.prepare(
  'UPDATE agent_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL');
export const touchAgentToken = db.prepare(
  'UPDATE agent_tokens SET last_used_at = ? WHERE id = ?');
export const getAgentUsage = db.prepare(
  'SELECT * FROM agent_usage WHERE token_id = ? AND day = ?');
export const insertAgentUsage = db.prepare(`
  INSERT INTO agent_usage (token_id, day, amount_nanos, request_count)
  VALUES (?, ?, ?, 1)`);
export const updateAgentUsage = db.prepare(`
  UPDATE agent_usage SET amount_nanos = ?, request_count = request_count + 1
  WHERE token_id = ? AND day = ?`);

/** Tages-Usage erhöhen (BigInt-sicher, kein SQL-INTEGER-Overflow). */
export function addAgentUsage(tokenId, day, amountNanos) {
  const row = getAgentUsage.get(tokenId, day);
  if (!row) {
    insertAgentUsage.run(tokenId, day, String(amountNanos));
    return;
  }
  const next = (BigInt(row.amount_nanos || '0') + BigInt(amountNanos)).toString();
  updateAgentUsage.run(next, tokenId, day);
}

export const releaseAgentUsageRow = db.prepare(`
  UPDATE agent_usage SET amount_nanos = ?, request_count = MAX(request_count - 1, 0)
  WHERE token_id = ? AND day = ?`);

/** Rückbuchung, wenn eine reservierte Zahlung on-chain fehlschlägt. */
export function subAgentUsage(tokenId, day, amountNanos) {
  const row = getAgentUsage.get(tokenId, day);
  if (!row) return;
  const next = BigInt(row.amount_nanos || '0') - BigInt(amountNanos);
  releaseAgentUsageRow.run(next < 0n ? '0' : next.toString(), tokenId, day);
}

// --- Agent-Stations (Phase 3) ---
export const insertAgentStation = db.prepare(`
  INSERT INTO agent_stations
    (id, user_id, label, address, key_ciphertext, network,
     max_amount_nanos, daily_limit_nanos, allowed_to, enabled, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`);
export const getAgentStation = db.prepare('SELECT * FROM agent_stations WHERE id = ?');
export const listAgentStationsByUser = db.prepare(
  'SELECT * FROM agent_stations WHERE user_id = ? ORDER BY created_at DESC');
export const countAgentStationsByUser = db.prepare(
  'SELECT COUNT(*) AS n FROM agent_stations WHERE user_id = ?');
export const updateAgentStationPolicy = db.prepare(`
  UPDATE agent_stations SET label = ?, network = ?, max_amount_nanos = ?,
    daily_limit_nanos = ?, allowed_to = ?, enabled = ?
  WHERE id = ? AND user_id = ?`);
export const deleteAgentStation = db.prepare(
  'DELETE FROM agent_stations WHERE id = ? AND user_id = ?');
export const insertAgentStationPayment = db.prepare(`
  INSERT INTO agent_station_payments
    (id, station_id, token_id, to_address, amount, memo, tx_digest, status, error, created_at, idempotency_key)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
export const updateAgentStationPayment = db.prepare(
  'UPDATE agent_station_payments SET status = ?, tx_digest = ?, error = ? WHERE id = ?');
export const getAgentStationPaymentByIdemKey = db.prepare(
  'SELECT * FROM agent_station_payments WHERE station_id = ? AND idempotency_key = ?');
export const listAgentStationPayments = db.prepare(`
  SELECT * FROM agent_station_payments WHERE station_id = ?
  ORDER BY created_at DESC LIMIT 30`);
export const getAgentStationUsage = db.prepare(
  'SELECT * FROM agent_station_usage WHERE station_id = ? AND day = ?');
export const insertAgentStationUsage = db.prepare(`
  INSERT INTO agent_station_usage (station_id, day, amount_nanos, request_count)
  VALUES (?, ?, ?, 1)`);
export const updateAgentStationUsage = db.prepare(`
  UPDATE agent_station_usage SET amount_nanos = ?, request_count = request_count + 1
  WHERE station_id = ? AND day = ?`);

export function addAgentStationUsage(stationId, day, amountNanos) {
  const row = getAgentStationUsage.get(stationId, day);
  if (!row) {
    insertAgentStationUsage.run(stationId, day, String(amountNanos));
    return;
  }
  const next = (BigInt(row.amount_nanos || '0') + BigInt(amountNanos)).toString();
  updateAgentStationUsage.run(next, stationId, day);
}

export const releaseAgentStationUsageRow = db.prepare(`
  UPDATE agent_station_usage SET amount_nanos = ?, request_count = MAX(request_count - 1, 0)
  WHERE station_id = ? AND day = ?`);

/** Rückbuchung, wenn eine reservierte Stations-Zahlung on-chain fehlschlägt. */
export function subAgentStationUsage(stationId, day, amountNanos) {
  const row = getAgentStationUsage.get(stationId, day);
  if (!row) return;
  const next = BigInt(row.amount_nanos || '0') - BigInt(amountNanos);
  releaseAgentStationUsageRow.run(next < 0n ? '0' : next.toString(), stationId, day);
}

// --- Facilitator (x402-artig, verify-only) ---
export const insertFacilitatorReceipt = db.prepare(`
  INSERT INTO facilitator_receipts (digest, network, pay_to, amount_nanos, resource, settled_at, nonce, payer)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
export const insertFacilitatorNonce = db.prepare(`
  INSERT INTO facilitator_nonces (nonce, network, pay_to, amount_nanos, resource, issued_at, expires_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)`);
export const getFacilitatorNonce = db.prepare('SELECT * FROM facilitator_nonces WHERE nonce = ?');
export const markFacilitatorNonceUsed = db.prepare(
  'UPDATE facilitator_nonces SET used_at = ? WHERE nonce = ? AND used_at IS NULL'
);
export const getFacilitatorReceipt = db.prepare('SELECT * FROM facilitator_receipts WHERE digest = ?');

// Abgelaufene Einträge regelmäßig entsorgen.
export function cleanupExpired() {
  const t = now();
  db.prepare('DELETE FROM challenges WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM facilitator_nonces WHERE expires_at < ?').run(t);
  db.prepare("UPDATE pay_requests SET status = 'expired' WHERE status = 'pending' AND expires_at < ?").run(t);
  db.prepare("UPDATE verify_requests SET status = 'expired' WHERE status = 'pending' AND expires_at < ?").run(t);
  db.prepare('DELETE FROM entitlements WHERE expires_at < ?').run(t);
  db.prepare("UPDATE age_checks SET status = 'expired', url = NULL WHERE status = 'pending' AND expires_at < ?").run(t);
  db.prepare('DELETE FROM age_checks WHERE expires_at < ?').run(t - 30 * 24 * 3600);
  // Abgelaufene Agent-Tokens soft-revoken (Audit bleibt).
  db.prepare('UPDATE agent_tokens SET revoked_at = ? WHERE revoked_at IS NULL AND expires_at < ?').run(t, t);
}

// --- Instanz-Metadaten ---
export const getMeta = db.prepare('SELECT v FROM instance_meta WHERE k = ?');
export const setMeta = db.prepare('INSERT INTO instance_meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v');
