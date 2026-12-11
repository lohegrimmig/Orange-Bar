// Prüft beim Start, ob der Master-Key zur Datenbank passt.
// Ohne diese Prüfung startet der Server mit einem falschen/vertippten ORANGE_MASTER_KEY
// scheinbar normal – und jede Signatur, jeder 2FA-Login scheitert erst später.
import { getMeta, setMeta } from './db.js';
import { masterKeyFingerprint, dbHasEncryptedData } from './crypto.js';
import { config } from './config.js';

export const KEY_FP = 'master_key_fp';

export function checkMasterKey() {
  const fp = masterKeyFingerprint();
  const stored = getMeta.get(KEY_FP)?.v;
  if (!stored) {
    // Erststart oder Bestand aus der Zeit vor v1.2.5: Fingerabdruck festhalten.
    setMeta.run(KEY_FP, fp);
    return { status: dbHasEncryptedData(config.dbPath) ? 'recorded-existing' : 'recorded-new' };
  }
  if (stored !== fp) {
    throw new Error('Der Master-Key passt nicht zu dieser Datenbank (Fingerabdruck weicht ab). ' +
      'ORANGE_MASTER_KEY prüfen – nach einer Rotation den neuen Key verwenden (scripts/rotate-master-key.mjs).');
  }
  return { status: 'ok' };
}
