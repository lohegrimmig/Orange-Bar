// App-Liste in der Wallet: Projekte tragen sich selbst ein, ohne Freigabe durch den Betreiber.
//
// Nachweis: https://<spiel>/.well-known/orange-bar.txt enthält die Projekt-ID. Die Wallet prüft
// das beim Eintragen und danach täglich. Klappt es 7 Tage lang nicht, verschwindet der Eintrag.
// Admins können Einträge ausblenden, Nutzer können sie melden.
import https from 'node:https';
import http from 'node:http';
import { lookup as dnsLookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { config } from './config.js';
import { db, getProject, now } from './db.js';
import { normalizeOrigin } from './projects.js';

export const PROOF_PATH = '/.well-known/orange-bar.txt';
const DAY = 86_400;
const VALID_FOR = 7 * DAY;
const MAX_BYTES = 2048;
const TIMEOUT_MS = 5000;

// Der Server ruft eine Adresse ab, die ein Fremder einträgt. Interne Ziele sind deshalb tabu.
const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) blocked.addSubnet(net, bits, 'ipv4');
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');
// Übergangsnetze, in denen eine interne IPv4-Adresse stecken kann, und Dokumentation.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) blocked.addSubnet(net, bits, 'ipv6');

export function isPublicIp(ip) {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, 'ipv4');
  if (family === 6) return publicV6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
  return false;
}

/** DNS-Auflösung, die nur öffentliche Adressen liefert – geprüft wird genau die benutzte IP. */
function publicLookup(host, options, cb) {
  dnsLookup(host, { ...options, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.length || !list.every((a) => isPublicIp(a.address))) return cb(new Error('keine öffentliche Adresse'));
    return options.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
}

const localDev = (url) => config.rpId === 'localhost' && url.protocol === 'http:' && url.hostname === 'localhost';

function fetchProof(origin) {
  const url = new URL(PROOF_PATH, origin);
  const local = localDev(url);
  if (!local && (url.protocol !== 'https:' || url.port || isIP(url.hostname.replace(/^\[|\]$/g, '')))) {
    return Promise.reject(new Error('nur https mit Domain-Namen'));
  }
  return new Promise((resolve, reject) => {
    const req = (local ? http : https).get(url, {
      agent: false,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(local ? {} : { lookup: publicLookup }),
    }, (res) => {
      if (res.statusCode !== 200) { // Weiterleitungen bewusst nicht folgen
        res.destroy();
        return reject(new Error(`Antwort ${res.statusCode}`));
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        body += d;
        if (body.length > MAX_BYTES) { res.destroy(); reject(new Error('Datei zu groß')); }
      });
      res.on('end', () => resolve(body));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

const getListing = db.prepare('SELECT * FROM project_listings WHERE project_id = ?');
const saveRow = db.prepare(`
  INSERT INTO project_listings (project_id, url, description, verified_at, checked_at, created_at)
  VALUES (@id, @url, @description, @t, @t, @t)
  ON CONFLICT(project_id) DO UPDATE SET url = @url, description = @description, verified_at = @t, checked_at = @t`);
const removeRow = db.prepare('UPDATE project_listings SET verified_at = 0 WHERE project_id = ?');
const markChecked = db.prepare('UPDATE project_listings SET checked_at = ? WHERE project_id = ?');
const markVerified = db.prepare('UPDATE project_listings SET verified_at = ? WHERE project_id = ? AND url = ? AND verified_at > 0');
const setHidden = db.prepare('UPDATE project_listings SET hidden = ? WHERE project_id = ?');
const addReport = db.prepare('INSERT OR IGNORE INTO project_reports (project_id, user_id, created_at) VALUES (?, ?, ?)');
const clearReports = db.prepare('DELETE FROM project_reports WHERE project_id = ?');
const dueRows = db.prepare('SELECT * FROM project_listings WHERE verified_at > 0 AND checked_at < ? ORDER BY checked_at LIMIT 50');
const listRows = db.prepare(`
  SELECT l.*, p.name, p.network, p.allowed_origins, p.login_count,
    (SELECT COUNT(*) FROM pay_requests r WHERE r.project_id = p.id AND r.status = 'confirmed') AS payments,
    (SELECT COUNT(*) FROM project_reports x WHERE x.project_id = p.id) AS reports
  FROM project_listings l JOIN projects p ON p.id = l.project_id
  WHERE p.enabled = 1 AND l.verified_at > ?
  ORDER BY payments DESC, p.login_count DESC, l.created_at DESC LIMIT 200`);

const fail = (message) => Object.assign(new Error(message), { status: 400 });

function listingUrl(project, raw) {
  let url;
  try { url = new URL(String(raw || '')); } catch { throw fail('Bitte die vollständige Adresse mit https:// angeben.'); }
  if ((url.protocol !== 'https:' && !localDev(url)) || url.username || url.password || url.href.length > 300) {
    throw fail('Bitte die vollständige Adresse mit https:// angeben.');
  }
  if (!JSON.parse(project.allowed_origins || '[]').map(normalizeOrigin).includes(url.origin)) {
    throw fail(`${url.origin} fehlt in den erlaubten Herkünften des Projekts.`);
  }
  return url;
}

async function proves(origin, projectId, fetcher) {
  const body = await fetcher(origin);
  return body.split(/\s+/).includes(projectId);
}

/** Eintragen oder ändern. Prüft die Datei auf der Seite des Spiels. */
export async function saveListing(project, { url: rawUrl, description }, fetcher = fetchProof) {
  const url = listingUrl(project, rawUrl);
  let ok = false;
  let reason = 'die Projekt-ID steht nicht darin';
  try { ok = await proves(url.origin, project.id, fetcher); } catch (err) {
    console.warn(`[orange-bar] App-Liste: ${url.origin} nicht geprüft: ${err.message}`);
    reason = 'sie ist nicht erreichbar';
  }
  if (!ok) throw fail(`Prüfung fehlgeschlagen: Lege die Datei ${url.origin}${PROOF_PATH} mit dem Inhalt ${project.id} an (${reason}).`);
  saveRow.run({
    id: project.id, url: url.href, t: now(),
    description: String(description || '').replace(/\s+/g, ' ').trim().slice(0, 140),
  });
  return ownerListing(project.id);
}

export function ownerListing(projectId) {
  const l = getListing.get(projectId);
  return l
    ? { listed: l.verified_at > now() - VALID_FOR, hidden: !!l.hidden, url: l.url, description: l.description }
    : { listed: false, hidden: false, url: '', description: '' };
}

export function removeListing(projectId) { removeRow.run(projectId); } // hidden bleibt erhalten

/** Öffentliche Liste; Admins sehen zusätzlich Ausgeblendetes und die Zahl der Meldungen. */
export function listDirectory({ admin = false } = {}) {
  return listRows.all(now() - VALID_FOR).filter((l) => {
    const origins = JSON.parse(l.allowed_origins || '[]').map(normalizeOrigin);
    return origins.includes(new URL(l.url).origin) && (admin || !l.hidden);
  }).map((l) => ({
    id: l.project_id, name: l.name, url: l.url, host: new URL(l.url).host, description: l.description,
    network: l.network, payments: l.payments, logins: l.login_count,
    ...(admin ? { hidden: !!l.hidden, reports: l.reports } : {}),
  }));
}

export function reportListing(projectId, userId) {
  if (!getListing.get(projectId)) return false;
  addReport.run(projectId, userId, now());
  return true;
}

/** Admin: ausblenden oder wieder zeigen (dann sind die Meldungen erledigt). */
export function hideListing(projectId, hidden) {
  if (!setHidden.run(hidden ? 1 : 0, projectId).changes) return false;
  if (!hidden) clearReports.run(projectId);
  return true;
}

/** Tägliche Nachprüfung der Einträge. */
export async function recheckListings(fetcher = fetchProof) {
  for (const l of dueRows.all(now() - DAY)) {
    markChecked.run(now(), l.project_id);
    if (!getProject.get(l.project_id)) continue;
    try {
      if (await proves(new URL(l.url).origin, l.project_id, fetcher)) markVerified.run(now(), l.project_id, l.url);
    } catch { /* bleibt bis zum Ablauf der 7 Tage stehen */ }
  }
}
