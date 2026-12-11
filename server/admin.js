// Admin-Rechte – bewusst ohne Selbstbedienung über das Netz.
//
// Wer Admin ist, entscheidet ausschließlich, wer Zugriff auf den Server hat:
//   1. `npm run admin -- grant <nutzername|user-id>` direkt auf dem Server (setzt users.is_admin)
//   2. ORANGE_ADMIN_USERS mit User-IDs (empfohlen) oder Nutzernamen
//
// Früher wurde der erste registrierte Nutzer automatisch Admin: Wer eine frisch
// deployte Instanz zuerst erreichte, bekam die Rechte. Das gibt es nicht mehr.
//
// Nutzernamen in ORANGE_ADMIN_USERS sind nur sicher, wenn das Konto schon existiert –
// sonst wird Admin, wer sich zuerst mit diesem Namen registriert. Der Server warnt
// deshalb beim Start (adminStatus().unclaimedNames).
//
// Hinweis: Seit dem Entfernen des Legacy-Admin-Routers (Juli 2026) schaltet das Flag
// keine Server-Funktion frei; es wird nur als `isAdmin` an die App gemeldet. Jede
// künftige Admin-Route muss `requireAdmin` verwenden.
import { config } from './config.js';
import { db, getUserById, getUserByName } from './db.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Admin laut Datenbank-Flag oder ORANGE_ADMIN_USERS (ID oder Nutzername). */
export function isAdmin(user) {
  if (!user?.id) return false;
  if (user.is_admin) return true;
  const entries = config.adminUsers;
  return entries.includes(String(user.id).toLowerCase())
    || entries.includes(String(user.username || '').toLowerCase());
}

/** Express-Middleware für künftige Admin-Routen (nach requireAuth einsetzen). */
export function requireAdmin(req, res, next) {
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Nur für Admins.' });
  next();
}

const listAdminRows = db.prepare('SELECT id, username, is_admin FROM users ORDER BY created_at');

/** Für Start-Log und CLI. */
export function adminStatus() {
  const admins = listAdminRows.all().filter(isAdmin).map((u) => ({
    id: u.id,
    username: u.username,
    source: u.is_admin ? 'db' : 'env',
  }));
  const unclaimedNames = config.adminUsers.filter((e) => !UUID_RE.test(e) && !getUserByName.get(e));
  const unknownIds = config.adminUsers.filter((e) => UUID_RE.test(e) && !getUserById.get(e));
  return { admins, unclaimedNames, unknownIds };
}

function findUser(ref) {
  const key = String(ref || '').trim().toLowerCase();
  return getUserById.get(key) || getUserByName.get(key) || null;
}

const setAdminFlag = db.prepare('UPDATE users SET is_admin = ? WHERE id = ?');

/** Setzt/entfernt das DB-Flag. Env-Einträge bleiben davon unberührt. */
export function setAdmin(ref, on) {
  const user = findUser(ref);
  if (!user) throw new Error(`Kein Nutzer "${ref}" gefunden (Nutzername oder User-ID).`);
  setAdminFlag.run(on ? 1 : 0, user.id);
  return { ...user, is_admin: on ? 1 : 0 };
}
