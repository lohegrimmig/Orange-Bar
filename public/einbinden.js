// Anleitung „In App oder Spiel einbinden“: Sprache, fertiger Code mit eigenen Werten, Kopieren.
const $ = (s) => document.querySelector(s);
const ORIGIN = location.origin;

const TEXT = {
  de: {
    copy: 'Kopieren', copied: '✓ Kopiert', select: 'Bitte markieren und kopieren',
    login: 'Mit Orange-Bar anmelden', failed: 'Anmeldung fehlgeschlagen', buy: 'Schwert kaufen (1,5 IOTA)',
    item: 'Schwert', thanks: 'Danke! Dein Schwert ist da.', unpaid: 'Zahlung nicht bestätigt',
    session: 'Spieler merken: hier deine eigene Anmeldung/Session verwenden',
    once: 'Jede Zahlung nur einmal einlösen: Nummern in deiner Datenbank speichern',
    give: 'Hier dem Spieler die Ware geben',
    head: 'Baue die Orange-Bar-Wallet in mein Spiel ein. Passe den Code an mein Projekt an. Das Secret kommt nur als Umgebungsvariable ORANGE_BAR_SECRET auf den Server, nie in die Seite.',
    parts: ['Seite: einmal einfügen', 'Seite: Spieler anmelden', 'Server: Anmeldung prüfen', 'Seite: bezahlen', 'Server: Zahlung prüfen'],
  },
  en: {
    copy: 'Copy', copied: '✓ Copied', select: 'Please select and copy',
    login: 'Sign in with Orange-Bar', failed: 'Sign-in failed', buy: 'Buy sword (1.5 IOTA)',
    item: 'Sword', thanks: 'Thank you! Your sword is here.', unpaid: 'Payment not confirmed',
    session: 'Remember the player: use your own login/session here',
    once: 'Redeem every payment only once: store the IDs in your database',
    give: 'Give the player the item here',
    head: 'Add the Orange-Bar wallet to my game. Adapt the code to my project. The secret goes to the server only, as environment variable ORANGE_BAR_SECRET, never into the page.',
    parts: ['Page: add once', 'Page: sign players in', 'Server: check sign-in', 'Page: pay', 'Server: check payment'],
  },
};
const PARTS = ['base', 'login', 'loginServer', 'pay', 'payServer'];

// Eingaben landen in Code zum Kopieren: nur gültige Zeichen übernehmen.
const value = (id, pattern, fallback) => {
  const v = $(id).value.trim();
  return pattern.test(v) ? v : fallback;
};

function snippets(x) {
  const project = value('#project', /^proj_[A-Za-z0-9_-]{4,40}$/, 'proj_…');
  const address = value('#address', /^0x[0-9a-fA-F]{64}$/, '0x…');
  return {
    base: `<script src="${ORIGIN}/sdk/orange-bar-sdk.js"></script>
<script>
  const ob = new OrangeBar('${ORIGIN}', { projectId: '${project}' });
</script>`,

    login: `<button id="ob-login">${x.login}</button>
<script>
  document.getElementById('ob-login').onclick = () => ob.login();

  const back = ob.checkLogin();
  if (back && back.code) {
    fetch('/orange-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: back.code }),
    }).then((r) => (r.ok ? location.reload() : alert('${x.failed}')));
  }
</script>`,

    loginServer: `app.post('/orange-login', express.json(), async (req, res) => {
  const r = await fetch('${ORIGIN}/api/app-login/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectId: '${project}',
      secret: process.env.ORANGE_BAR_SECRET,
      code: req.body.code,
    }),
  });
  if (!r.ok) return res.sendStatus(401);
  const { address } = await r.json();
  req.session.wallet = address; // ${x.session}
  res.json({ ok: true });
});`,

    pay: `<button id="ob-buy">${x.buy}</button>
<script>
  document.getElementById('ob-buy').onclick = () => ob.requestPayment({
    to: '${address}',
    amountIota: '1.5',
    memo: '${x.item}',
    mode: 'redirect',
  });

  ob.checkReturn().then((paid) => {
    if (!paid || paid.status !== 'confirmed') return;
    fetch('/orange-paid', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: paid.id }),
    }).then((r) => alert(r.ok ? '${x.thanks}' : '${x.unpaid}'));
  });
</script>`,

    payServer: `const usedPayments = new Set(); // ${x.once}

app.post('/orange-paid', express.json(), async (req, res) => {
  const id = String(req.body.id);
  const r = await fetch('${ORIGIN}/api/pay/request/' + encodeURIComponent(id));
  const p = await r.json();
  const ok = r.ok
    && p.status === 'confirmed'
    && p.projectId === '${project}'
    && p.to === '${address}'
    && p.amountNanos === '1500000000' // 1.5 IOTA
    && !usedPayments.has(id);
  if (!ok) return res.sendStatus(402);
  usedPayments.add(id);
  // ${x.give}
  res.json({ ok: true });
});`,
  };
}

function initialLang() {
  let saved = null;
  try { saved = localStorage.getItem('ob_lang'); } catch { /* ohne Speicher */ }
  return (saved || navigator.language || '').startsWith('de') ? 'de' : 'en';
}
let lang = initialLang();

async function copy(button, text) {
  const x = TEXT[lang];
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = x.copied;
  } catch { button.textContent = x.select; }
  setTimeout(() => { button.textContent = label; }, 1500);
}

function render() {
  const x = TEXT[lang];
  document.documentElement.lang = lang;
  document.title = `Orange-Bar · ${$('h1').dataset[lang]}`;
  $('#lang').textContent = lang === 'de' ? 'English' : 'Deutsch';
  document.querySelectorAll('[data-de]').forEach((el) => { el.textContent = el.dataset[lang]; });
  const code = snippets(x);
  document.querySelectorAll('[data-code]').forEach((box) => {
    const text = code[box.dataset.code];
    const pre = document.createElement('pre');
    pre.textContent = text;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = x.copy;
    button.addEventListener('click', () => void copy(button, text));
    box.replaceChildren(pre, button);
  });
}

$('#project').value = new URLSearchParams(location.search).get('project') || '';
$('#project').addEventListener('input', render);
$('#address').addEventListener('input', render);
$('#lang').addEventListener('click', () => { lang = lang === 'de' ? 'en' : 'de'; render(); });
$('#copy-all').addEventListener('click', (e) => {
  const x = TEXT[lang];
  const code = snippets(x);
  void copy(e.currentTarget, [x.head, ...PARTS.map((k, i) => `## ${x.parts[i]}\n\n${code[k]}`)].join('\n\n'));
});
render();
