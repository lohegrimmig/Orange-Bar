// Öffentliche Endpunkte für den App-Login per Projekt (Ablauf: server/project-login.js).
// Bewusst ohne CORS: /token gehört auf den Server des Spiels, nie in den Browser.
import { Router } from 'express';
import { clientIp } from '../client-ip.js';
import { rateLimit } from '../ratelimit.js';
import { checkProjectLogin, projectReturnUrl, redeemLoginCode } from '../project-login.js';

export const appLoginRouter = Router();
const limit = (name, max) => rateLimit({ max, key: (req) => `${name}:${clientIp(req)}` });

// Für die Bestätigungsseite: Wer fragt, und wohin geht es bei „Ablehnen“?
appLoginRouter.get('/info', limit('app-login-info', 120), (req, res) => {
  try {
    const request = checkProjectLogin({
      projectId: req.query.project, returnUrl: req.query.return, state: req.query.state,
    });
    res.json({
      name: request.project.name,
      host: request.url.host,
      cancelUrl: projectReturnUrl(request, { ob_error: 'cancelled' }),
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

appLoginRouter.post('/token', limit('app-login-token', 600), (req, res) => {
  try {
    res.json({ ok: true, ...redeemLoginCode(req.body || {}) });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});
