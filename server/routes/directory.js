// App-Liste: öffentlich lesbar, melden nur angemeldet, ausblenden nur Admins.
import { Router } from 'express';
import { clientIp } from '../client-ip.js';
import { rateLimit } from '../ratelimit.js';
import { requireAuth } from '../session.js';
import { isAdmin, requireAdmin } from '../admin.js';
import { listDirectory, reportListing, hideListing } from '../directory.js';

export const directoryRouter = Router();
directoryRouter.use(rateLimit({ max: 120, key: (req) => `directory:${clientIp(req)}` }));

directoryRouter.get('/', (req, res) => {
  const admin = isAdmin(req.user);
  res.json({ admin, apps: listDirectory({ admin }) });
});

directoryRouter.post('/:id/report', requireAuth, (req, res) => {
  if (!reportListing(req.params.id, req.user.id)) return res.status(404).json({ error: 'Eintrag nicht gefunden.' });
  res.json({ ok: true });
});

directoryRouter.post('/:id/hide', requireAuth, requireAdmin, (req, res) => {
  if (!hideListing(req.params.id, !!req.body?.hidden)) return res.status(404).json({ error: 'Eintrag nicht gefunden.' });
  res.json({ ok: true });
});
