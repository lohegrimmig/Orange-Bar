// Nachweise von did:iota-Ausstellern prüfen: Signatur gegen das aktuelle DID-Dokument auf der
// Blockchain, stillgelegte Aussteller und Sperrung einzelner Nachweise (RevocationBitmap2022).
// Andere Sperrverfahren (z. B. StatusList2021) werden abgelehnt statt übergangen.
import { identityWasm, resolveIotaDocument } from './iota-did.js';

/** Austauschbar, damit Tests ohne Netzwerk laufen. */
export const issuerSource = { resolve: resolveIotaDocument };

const rejected = (message) => Object.assign(new Error(message), { code: 'credential-rejected' });

async function activeIssuer(did) {
  const { doc, deactivated } = await issuerSource.resolve(did);
  if (deactivated) throw rejected('Der Aussteller hat seine Identität stillgelegt.');
  // Die Blockchain liefert eine feste Schreibweise (did:iota:testnet:0x… statt der Chain-ID).
  const canonical = doc.id().toString();
  if (canonical !== did) throw rejected(`Aussteller-DID bitte als „${canonical}“ angeben, nicht als „${did}“.`);
  return doc;
}

function checkStatus(wasm, doc, credential) {
  try {
    wasm.JwtCredentialValidator.checkStatus(credential, [doc], wasm.StatusCheck.Strict);
  } catch (err) {
    throw rejected(/revoked/i.test(err.message)
      ? 'Der Aussteller hat diesen Nachweis gesperrt.'
      : 'Der Sperrstatus des Nachweises ist nicht prüfbar.');
  }
}

/** Signatur, Zeitfenster und Sperrstatus eines JWT-VC prüfen; wirft bei jedem Mangel. */
export async function verifyIotaCredential(jwt, issuerDid) {
  const wasm = await identityWasm();
  const doc = await activeIssuer(issuerDid);
  let credential;
  try {
    // Status separat prüfen, damit „gesperrt“ von „Signatur ungültig“ unterscheidbar bleibt.
    credential = new wasm.JwtCredentialValidator(new wasm.EdDSAJwsVerifier()).validate(
      new wasm.Jwt(jwt), doc,
      new wasm.JwtCredentialValidationOptions({ status: wasm.StatusCheck.SkipAll }),
      wasm.FailFast.FirstError,
    ).credential();
  } catch (err) {
    throw rejected(`Signatur oder Gültigkeit nicht bestätigt (${err.message}).`);
  }
  checkStatus(wasm, doc, credential);
}

/** Was für spätere Nachprüfungen nötig ist – ohne Inhalte des Nachweises. */
export const statusRef = (header, vcPayload) =>
  JSON.stringify({ kid: header.kid, credentialStatus: vcPayload.vc.credentialStatus });

/** Nachprüfung: Aussteller aktiv, Signaturschlüssel noch im Dokument, Nachweis nicht gesperrt. */
export async function recheckIotaStatus(issuerDid, ref) {
  const wasm = await identityWasm();
  const doc = await activeIssuer(issuerDid);
  const { kid, credentialStatus } = JSON.parse(ref);
  if (!doc.resolveMethod(kid)) throw rejected('Der Aussteller hat den Signaturschlüssel entfernt.');
  if (!credentialStatus) return;
  checkStatus(wasm, doc, wasm.Credential.fromJSON({
    '@context': 'https://www.w3.org/2018/credentials/v1', type: ['VerifiableCredential'],
    issuer: issuerDid, issuanceDate: '2020-01-01T00:00:00Z', credentialSubject: { id: issuerDid }, credentialStatus,
  }));
}
