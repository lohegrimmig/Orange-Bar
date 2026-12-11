#!/usr/bin/env node
// Admin-Verwaltung direkt auf dem Server (Shell-Zugriff = Berechtigung).
//   npm run admin -- list
//   npm run admin -- grant <nutzername|user-id>
//   npm run admin -- revoke <nutzername|user-id>
// Nutzt dieselbe Datenbank wie der Server (ORANGE_DB_PATH bzw. data/orange-bar.db).
// Bei Docker: docker exec <container> npm run admin -- list
const { adminStatus, setAdmin } = await import('../server/admin.js');
const { config } = await import('../server/config.js');

const [cmd, ref] = process.argv.slice(2);

function printList() {
  const { admins, unclaimedNames, unknownIds } = adminStatus();
  if (!admins.length) console.log('Keine Admins.');
  for (const a of admins) {
    console.log(`${a.username}\t${a.id}\t${a.source === 'db' ? 'Datenbank' : 'ORANGE_ADMIN_USERS'}`);
  }
  for (const n of unclaimedNames) console.log(`⚠️  ORANGE_ADMIN_USERS: Nutzername "${n}" ist noch frei – wer ihn zuerst registriert, wird Admin.`);
  for (const id of unknownIds) console.log(`⚠️  ORANGE_ADMIN_USERS: User-ID ${id} existiert nicht.`);
}

try {
  if (cmd === 'list' || !cmd) {
    printList();
  } else if (cmd === 'grant' || cmd === 'revoke') {
    if (!ref) throw new Error(`Aufruf: npm run admin -- ${cmd} <nutzername|user-id>`);
    const u = setAdmin(ref, cmd === 'grant');
    console.log(`${cmd === 'grant' ? 'Admin gesetzt' : 'Admin entfernt'}: ${u.username} (${u.id})`);
    if (cmd === 'revoke' && config.adminUsers.some((e) => e === u.id || e === u.username)) {
      console.log('⚠️  Steht weiterhin in ORANGE_ADMIN_USERS und bleibt damit Admin – dort ebenfalls entfernen.');
    }
  } else {
    throw new Error('Befehle: list | grant <nutzer> | revoke <nutzer>');
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
