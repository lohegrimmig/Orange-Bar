/** Only fetch fixed marketplace paths on explicitly trusted engine origins. */
export async function marketPayload(engine, stage, address) {
  const origin = new URL(String(engine));
  const allowed = String(process.env.ORANGE_ILF_ENGINE_ORIGINS || process.env.ORANGE_TRUSTED_APPS || 'https://ilf.assistentenplanung.de')
    .split(',').map(s => s.trim()).filter(Boolean);
  if (!allowed.includes(origin.origin) || origin.href !== origin.origin + '/' || origin.username || origin.password || !/^https?:$/.test(origin.protocol)) {
    throw new Error('Marktplatz-Engine ist nicht freigegeben.');
  }
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(String(stage))) throw new Error('Ungültige Marktplatz-Anfrage.');
  const query = new URLSearchParams({ address });
  const response = await fetch(`${origin.origin}/api/marketplace/chain/stages/${encodeURIComponent(stage)}/payload?${query}`, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  const payload = await response.json();
  if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : 'Marktplatz-Anfrage nicht verfügbar.');
  if (payload.owner !== address || !['list', 'buy', 'cancel'].includes(payload.action) || !['iota:testnet', 'iota:mainnet', 'iota:devnet'].includes(payload.chain)) {
    throw new Error('Marktplatz-Wallet oder Netzwerk passt nicht.');
  }
  return payload;
}
