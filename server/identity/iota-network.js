// Netzwerk-Hilfen für did:iota (ohne WASM / ohne DB).
import { config } from '../config.js';

export function mapIdentityNetwork(identityNetwork) {
  const n = String(identityNetwork || '').toLowerCase();
  const map = { testnet: 'testnet', devnet: 'devnet', mainnet: 'mainnet', smr: 'mainnet' };
  const network = map[n] || n;
  if (!config.iotaNetworks.includes(network)) {
    throw new Error(`Netzwerk „${network}“ ist auf dieser Instanz nicht freigegeben.`);
  }
  return network;
}

export function assertNetworkMatch(userNetwork, didNetwork) {
  if (userNetwork !== didNetwork) {
    throw new Error(`DID gehört zu „${didNetwork}“, dein Wallet steht auf „${userNetwork}“.`);
  }
}