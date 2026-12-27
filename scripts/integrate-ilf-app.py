#!/usr/bin/env python3
"""Merge ILF client blocks from fork snapshot into main public/app.js (ilf branch)."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "public" / "app.js"
SNIP = ROOT / "_ilf_app_snippet.js"
MARKET = ROOT / "_ilf_market_snippet.js"

MARKET.write_text(
    """// ---------- ILF Marktplatz (?ilf_market=…) ----------
async function maybeHandleIlfMarket() {
  const q = new URLSearchParams(location.search);
  if (q.get('ilf_market')) {
    sessionStorage.setItem('ob_ilf_market', JSON.stringify({
      stage: q.get('ilf_market'), engine: q.get('engine'), return: q.get('return'),
    }));
  }
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem('ob_ilf_market') || 'null'); } catch { return; }
  if (!pending?.stage || !state.address) return;
  goto('send');
  const banner = $('#pay-banner');
  banner.replaceChildren();
  show(banner, true);
  const text = document.createElement('p');
  text.textContent = 'Marktplatz-Anfrage wird geprüft…';
  banner.append(text);
  let payload;
  try { payload = await api('/api/ilf/market/payload', pending); }
  catch (e) { text.textContent = e.message; return; }
  const labels = {
    list: 'NFT zum Verkauf im Vertrag hinterlegen',
    buy: 'NFT kaufen — Zahlung und Übergabe gemeinsam',
    cancel: 'Angebot zurückziehen — NFT zurückerhalten',
  };
  text.textContent = `${labels[payload.action] || payload.action} (${payload.chain}). NFT: ${payload.nft_id}. Festpreis: ${Number(payload.price_nanos) / 1e9} IOTA.`;
  const button = document.createElement('button');
  button.className = 'primary';
  button.textContent = 'Mit Passkey bestätigen';
  banner.append(button);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      let result;
      if (state.selfCustody) {
        const { keys } = await api('/api/wallet/custody');
        const out = await getPrfOutput(keys.map((k) => k.credential_id));
        if (!out) throw new Error(t('sc.noprf'));
        const row = keys.find((k) => k.credential_id === out.credentialId);
        if (!row) throw new Error(t('sc.nokey'));
        const seed = await unwrapSeed(row.wrapped, out.prf);
        let signatureB64;
        try { signatureB64 = await signIotaTransactionBytes(b64ToU8(payload.tx_bytes_b64), seed); }
        finally { seed.fill(0); }
        result = await api('/api/wallet/tx/submit', {
          txBytesB64: payload.tx_bytes_b64, signatureB64,
          marketStage: pending.stage, engine: pending.engine,
        });
      } else {
        result = await confirmAndSend({ kind: 'marketplace', engine: pending.engine, stage: pending.stage }, $('#send-msg'));
      }
      if (result.status !== 'success' && !result.digest) throw new Error('Transaktion nicht erfolgreich.');
      const digest = result.digest;
      if (!digest) throw new Error('Transaktion nicht erfolgreich.');
      const url = new URL(pending.return);
      if (url.origin !== new URL(pending.engine).origin) throw new Error('Ungültiges Rückkehrziel.');
      url.searchParams.set('ob_market', pending.stage);
      url.searchParams.set('ob_market_digest', digest);
      sessionStorage.removeItem('ob_ilf_market');
      location.href = url.toString();
    } catch (e) {
      setMsg($('#send-msg'), e.message);
      button.disabled = false;
    }
  });
}

""",
    encoding="utf-8",
)

text = APP.read_text(encoding="utf-8")
snip = SNIP.read_text(encoding="utf-8")
# Only ILF mint, owner-sign, shop-link (drop duplicate identity from bad extract)
cut = snip.find("// ================= Identity")
if cut < 0:
    raise SystemExit("snippet cut marker missing")
ilf_core = snip[:cut].rstrip() + "\n"
ilf_core = ilf_core.replace("async function maybeHandleAppLogin()", "async function maybeHandleIlfShopLink()")

helper = """
function isIlfShopLinkApi(apiUrl) {
  try {
    return /\\/api\\/shop\\/orange-bar\\/link\\/[A-Za-z0-9_-]+$/.test(new URL(String(apiUrl)).pathname);
  } catch {
    return false;
  }
}

function dropStaleNonIlfShopLink() {
  const pending = readIlfShopLinkPending();
  if (pending?.api && !isIlfShopLinkApi(pending.api)) clearIlfShopLinkPending();
}

"""
if "function isIlfShopLinkApi" not in ilf_core:
    ilf_core = ilf_core.replace("function stashAppLoginFromUrl()", helper + "function stashAppLoginFromUrl()", 1)

old_stash = "  if (!apiUrl || !ret) return;\n  writeIlfShopLinkPending({ api: apiUrl, return: ret });"
new_stash = "  if (!apiUrl || !ret) return;\n  if (!isIlfShopLinkApi(apiUrl)) return;\n  writeIlfShopLinkPending({ api: apiUrl, return: ret });"
ilf_core = ilf_core.replace(old_stash, new_stash, 1)

old_mh = "async function maybeHandleIlfShopLink() {\n  stashAppLoginFromUrl();\n  const pending = readIlfShopLinkPending();\n  if (!pending?.api) return;"
new_mh = (
    "async function maybeHandleIlfShopLink() {\n"
    "  dropStaleNonIlfShopLink();\n"
    "  stashAppLoginFromUrl();\n"
    "  const pending = readIlfShopLinkPending();\n"
    "  if (!pending?.api || !isIlfShopLinkApi(pending.api)) {\n"
    "    $('#ilf-link-banner')?.classList.add('hidden');\n"
    "    return;\n"
    "  }"
)
ilf_core = ilf_core.replace(old_mh, new_mh, 1)

anchor = "// ---------- Externe App-Anmeldung (?app_login=1&api=…&return=…) ----------"
if anchor not in text:
    raise SystemExit("app.js anchor missing")
if "// ---------- ILF Ei-NFT-Mint" in text:
    raise SystemExit("ILF blocks already present")

insert = ilf_core + "\n" + MARKET.read_text(encoding="utf-8") + "\n"
text = text.replace(anchor, insert + anchor, 1)

read_old = """function readAppLoginFromUrl() {
  const params = new URLSearchParams(location.search);
  if (params.get('app_login') !== '1') return null;
  const cfg = {
    return: params.get('return'),
    api: params.get('api'),
"""
read_new = """function readAppLoginFromUrl() {
  const params = new URLSearchParams(location.search);
  if (params.get('app_login') !== '1') return null;
  const apiParam = params.get('api');
  const retParam = params.get('return');
  if (apiParam && retParam && isIlfShopLinkApi(apiParam)) return null;
  const cfg = {
    return: retParam,
    api: apiParam,
"""
if read_old not in text:
    raise SystemExit("readAppLoginFromUrl block missing")
text = text.replace(read_old, read_new, 1)

enter_old = """  maybeHandlePayRequest();
  maybeShowAppLoginBanner();
  maybeHandleVerifyRequest();
}"""
enter_new = """  maybeHandlePayRequest();
  maybeShowAppLoginBanner();
  maybeHandleVerifyRequest();
  maybeHandleIlfMint();
  maybeHandleIlfOwnerSign();
  maybeHandleIlfShopLink();
  maybeHandleIlfMarket();
}"""
text = text.replace(enter_old, enter_new, 1)

init_old = """  readAppLoginFromUrl();

  try {
    const me = await api('/api/auth/me');"""
init_new = """  stashAppLoginFromUrl();
  readAppLoginFromUrl();
  maybeHandleIlfMint();
  maybeHandleIlfOwnerSign();

  try {
    const me = await api('/api/auth/me');"""
text = text.replace(init_old, init_new, 1)

guest_old = """  } catch { /* nicht angemeldet */ }
  show($('#view-auth'), true);
}"""
guest_new = """  } catch { /* nicht angemeldet */ }
  maybeHandleIlfShopLink();
  show($('#view-auth'), true);
}"""
text = text.replace(guest_old, guest_new, 1)

banner_old = """  show(banner, true);
  banner.querySelector('#btn-app-login-cancel').addEventListener('click', () => {"""
banner_new = """  show(banner, true);
  $('#ilf-link-banner')?.classList.add('hidden');
  banner.querySelector('#btn-app-login-cancel').addEventListener('click', () => {"""
text = text.replace(banner_old, banner_new, 1)

APP.write_text(text, encoding="utf-8")
print("integrated", APP)