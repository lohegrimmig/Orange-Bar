// Steuert, wer auf dieser Instanz Barkeeper-Projekte anlegen darf.
import { config } from './config.js';

/**
 * @param {{ id: string, username?: string }} user
 * @returns {boolean}
 */
export function canCreateBarkeeper(user) {
  if (!user?.id) return false;
  const mode = config.barkeeperMode;
  if (mode === 'disabled') return false;
  if (mode === 'allowlist') {
    const uname = String(user.username || '').trim().toLowerCase();
    const id = String(user.id || '').trim();
    return config.barkeeperAllowlist.some((entry) => entry === uname || entry === id);
  }
  return true;
}