"""Referenz-Prüfung des Orange-Bar-App-Logins für Python-Backends (nur Standardbibliothek).

In die eigene App kopieren. Ablauf und Hintergrund: docs/EXTERNAL_APP_LOGIN.md.

    r = verify_orange_bar_login(request.args, app_origin="https://bridge.example",
                                secret_v2=os.environ["ORANGE_BAR_LOGIN_SECRET_V2"],
                                secret_v1=os.environ.get("ORANGE_MINTLY_LOGIN_SECRET"))  # nur Übergang
    if not r["ok"]: -> 401

Danach SELBST prüfen: r["nonce"] wurde von dieser App für r["address"] ausgestellt,
ist noch nicht verbraucht und gehört zu dieser Login-Sitzung -> dann verbrauchen.
"""
import hashlib
import hmac
import re
import time
from urllib.parse import urlsplit, parse_qsl

APP_LOGIN_V2_PREFIX = "orange-bar-app-login-v2"


def params_from_url(url):
    """ob_*-Parameter aus Query UND Fragment (#…) einer vollständigen URL."""
    p = urlsplit(url)
    out = {}
    for part in (p.query, p.fragment):
        for k, v in parse_qsl(part, keep_blank_values=True):
            if k.startswith("ob_"):
                out[k] = v
    return out


def _origin(url):
    p = urlsplit(url)
    default = {"https": 443, "http": 80}.get(p.scheme)
    port = f":{p.port}" if p.port and p.port != default else ""
    return f"{p.scheme}://{p.hostname}{port}"


def _hmac_hex(secret, payload):
    return hmac.new(secret.encode(), payload.encode(), hashlib.sha256).hexdigest()


def verify_orange_bar_login(params, app_origin, secret_v2=None, secret_v1=None, now_sec=None):
    now_sec = int(time.time()) if now_sec is None else now_sec
    address = str(params.get("ob_address", "")).lower()
    nonce = str(params.get("ob_nonce", ""))
    exp = str(params.get("ob_exp", ""))
    attest = str(params.get("ob_attest", "")).lower()
    version = str(params.get("ob_attest_v", "1"))

    if params.get("ob_login") != "1":
        return {"ok": False, "error": "kein Orange-Bar-Login"}
    if not re.fullmatch(r"0x[0-9a-f]{64}", address):
        return {"ok": False, "error": "ungültige Adresse"}
    if not nonce:
        return {"ok": False, "error": "nonce fehlt"}
    if not exp.isdigit() or int(exp) < now_sec:
        return {"ok": False, "error": "abgelaufen"}
    if not re.fullmatch(r"[0-9a-f]{64}", attest):
        return {"ok": False, "error": "attest fehlt/ungültig"}

    if version == "2":
        if not secret_v2:
            return {"ok": False, "error": "v2 nicht konfiguriert"}
        expected_aud = _origin(app_origin)
        if params.get("ob_aud") != expected_aud:
            return {"ok": False, "error": "falsche Audience"}
        payload = "\n".join([APP_LOGIN_V2_PREFIX, expected_aud, address, nonce, exp])
        if not hmac.compare_digest(_hmac_hex(secret_v2, payload), attest):
            return {"ok": False, "error": "Signatur ungültig"}
        return {"ok": True, "version": 2, "address": address, "nonce": nonce}
    if version == "1":
        # Übergang: nur solange die Wallet diese App noch nicht auf v2 umgestellt hat.
        if not secret_v1:
            return {"ok": False, "error": "v1 nicht mehr akzeptiert"}
        payload = f"{address}:{nonce}:{exp}"
        if not hmac.compare_digest(_hmac_hex(secret_v1, payload), attest):
            return {"ok": False, "error": "Signatur ungültig"}
        return {"ok": True, "version": 1, "address": address, "nonce": nonce}
    return {"ok": False, "error": "unbekannte Version"}
