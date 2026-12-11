// Demo-Spiel – ausgelagert, damit die Content-Security-Policy ohne 'unsafe-inline' für Skripte auskommt.
  // Demo läuft auf derselben Origin wie Orange-Bar – in echt wäre das
  // die Domain deines Spiels und baseUrl die Orange-Bar-Domain.
  const ob = new OrangeBar(location.origin);
  const status = document.getElementById('status');
  const verifyStatus = document.getElementById('verify-status');

  // Redirect-Rückkehr: Zahlung / Verifizierung / Wallet-Login
  ob.checkReturn().then((res) => {
    if (!res) return;
    if (res.kind === 'verify') {
      verifyStatus.textContent = res.status === 'verified'
        ? '✅ Alter verifiziert (Demo) – Zugriff freigeschaltet.'
        : `Verifizierung nicht abgeschlossen (${res.status}).`;
      return;
    }
    status.textContent = res.status === 'confirmed'
      ? `✅ Gekauft! Tx: ${res.digest ? res.digest.slice(0, 12) + '…' : ''} – viel Spaß mit dem Schwert!`
      : `Kauf nicht abgeschlossen (${res.status}).`;
  });

  const loginRes = ob.checkLoginReturn();
  if (loginRes) {
    status.textContent = loginRes.kind === 'payout'
      ? `✅ Auszahlungs-Adresse: ${loginRes.address.slice(0, 12)}…`
      : `✅ Wallet verknüpft: ${loginRes.address.slice(0, 12)}… (Nonce an eure API senden)`;
  }

  function shopAddress() {
    const to = document.getElementById('shop-address').value.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(to)) {
      status.textContent = '⚠️ Bitte eine gültige Empfangsadresse (0x…) eintragen.';
      return null;
    }
    return to;
  }

  document.getElementById('buy').addEventListener('click', async () => {
    const to = shopAddress();
    if (!to) return;
    status.textContent = 'Warte auf Passkey-Bestätigung in Orange-Bar …';
    try {
      const result = await ob.requestPayment({ to, amountIota: '1.5', memo: 'Schwert des Feuers' });
      status.textContent = result.status === 'confirmed'
        ? `✅ Gekauft! Tx: ${result.digest ? result.digest.slice(0, 12) + '…' : ''} – viel Spaß mit dem Schwert!`
        : `Kauf nicht abgeschlossen (${result.status}).`;
    } catch (err) {
      status.textContent = '⚠️ ' + err.message;
    }
  });

  // Redirect-Modus: ganze Seite navigiert zu Orange-Bar und kehrt zurück.
  document.getElementById('buy-redirect').addEventListener('click', async () => {
    const to = shopAddress();
    if (!to) return;
    status.textContent = 'Weiterleitung zu Orange-Bar …';
    await ob.requestPayment({ to, amountIota: '1.5', memo: 'Schwert des Feuers', mode: 'redirect' });
  });

  // Verifizierung (Demo/Phase 1–2, siehe docs/IDENTITY_ARCHITECTURE.md).
  document.getElementById('verify').addEventListener('click', async () => {
    verifyStatus.textContent = 'Warte auf Bestätigung in Orange-Bar …';
    try {
      const result = await ob.requestVerification({ policy: 'age18' });
      verifyStatus.textContent = result.status === 'verified'
        ? '✅ Alter verifiziert (Demo) – Zugriff freigeschaltet.'
        : `Verifizierung nicht abgeschlossen (${result.status}).`;
    } catch (err) {
      verifyStatus.textContent = '⚠️ ' + err.message;
    }
  });
