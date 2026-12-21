import { Router, type Request } from 'express';
import { z } from 'zod';
import type { GooglePhotosService } from '../services/googlePhotos.js';
import type { IntakeService } from '../services/intake.js';
import type { ItemService } from '../services/items.js';
import type { MediaService } from '../services/media.js';
import { SEASONS } from '../types.js';

const SaveConfigSchema = z.object({
  clientId: z.string().trim().min(1, 'Client ID is required').max(300),
  clientSecret: z.string().trim().min(1, 'Client Secret is required').max(300),
});

const CreateSessionSchema = z.object({
  maxItemCount: z.number().int().min(1).max(50).optional(),
});

const ShareLinkSchema = z.object({
  url: z.string().trim().min(1, 'Paste a Google Photos share link').max(2048),
  saveAlbum: z.boolean().optional(),
  albumTitle: z.string().trim().max(120).optional(),
});

const ImportMediaSchema = z.object({
  mode: z.enum(['one_item', 'separate_items', 'attach_to_item']).default('separate_items'),
  itemId: z.string().trim().min(1).optional(),
  title: z.string().trim().max(140).optional(),
  notes: z.string().trim().max(4000).optional(),
  brand: z.string().trim().max(100).optional(),
  color: z.string().trim().max(60).optional(),
  size: z.string().trim().max(40).optional(),
  weightGrams: z.number().min(0).max(500000).nullable().optional(),
  season: z.enum(SEASONS).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  sectionIds: z.array(z.string().min(1)).optional(),
  mediaItems: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().trim().max(140).optional(),
      }),
    )
    .min(1, 'Select at least one photo to import')
    .max(100),
});

function resolveRequestOrigin(req: Request): string {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = forwardedHost || req.get('host') || 'localhost:3001';
  return `${proto}://${host}`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCallbackPage(result: { ok: boolean; email?: string | null; error?: string }): string {
  const payload = JSON.stringify({
    type: 'lifelog:google-photos-auth',
    ok: result.ok,
    email: result.email ?? null,
    error: result.error ?? null,
  });
  const redirectPath = result.ok
    ? '/?googlePhotos=connected'
    : `/?googlePhotos=error&message=${encodeURIComponent(result.error ?? 'Connection failed')}`;

  const heading = result.ok ? 'Google Photos connected' : 'Couldn’t connect Google Photos';
  const detail = result.ok
    ? result.email
      ? `Signed in as ${escapeHtml(result.email)}. Returning to Lifelog…`
      : 'Returning to Lifelog…'
    : escapeHtml(result.error ?? 'Something went wrong during sign-in.');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${heading} — Lifelog</title>
  <style>
    body {
      margin: 0;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
      background: #fcfaf6;
      color: #13343b;
      padding: 24px;
    }
    @media (prefers-color-scheme: dark) {
      body { background: #191a1a; color: #ecece9; }
      .card { background: #242626; border-color: #2e3131; }
      p { color: #b4b9b7; }
    }
    .card {
      max-width: 380px;
      width: 100%;
      background: #fff;
      border: 1px solid #e8e8e2;
      border-radius: 18px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 8px 28px -12px rgba(19, 52, 59, 0.16);
    }
    h1 { font-size: 1.15rem; font-weight: 600; margin: 0 0 8px; }
    p { font-size: 0.9rem; line-height: 1.5; margin: 0 0 18px; color: #48595c; }
    a {
      display: inline-block;
      padding: 9px 18px;
      border-radius: 999px;
      background: #20808d;
      color: #fff;
      text-decoration: none;
      font-size: 0.875rem;
      font-weight: 500;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${heading}</h1>
    <p>${detail}</p>
    <a href="${escapeHtml(redirectPath)}">Return to Lifelog</a>
  </div>
  <script>
    (function () {
      var msg = ${payload};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
          return;
        }
      } catch (e) {}
      setTimeout(function () {
        window.location.replace(${JSON.stringify(redirectPath)});
      }, msg.ok ? 400 : 1800);
    })();
  </script>
</body>
</html>`;
}

export function createGooglePhotosRouter(
  googlePhotos: GooglePhotosService,
  items: ItemService,
  media: MediaService,
  intake: IntakeService,
): Router {
  const router = Router();

  router.get('/status', (req, res) => {
    const status = googlePhotos.getStatus(resolveRequestOrigin(req));
    res.json(status);
  });

  router.put('/config', (req, res) => {
    const parsed = SaveConfigSchema.parse(req.body);
    googlePhotos.saveConfig(parsed);
    res.json(googlePhotos.getStatus(resolveRequestOrigin(req)));
  });

  router.get('/auth-url', (req, res) => {
    const result = googlePhotos.createAuthUrl(resolveRequestOrigin(req));
    res.json(result);
  });

  router.get('/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : undefined;
    const state = typeof req.query.state === 'string' ? req.query.state : undefined;
    const error = typeof req.query.error === 'string' ? req.query.error : undefined;

    try {
      const { accountEmail } = await googlePhotos.handleCallback({ code, state, error });
      res.status(200).type('html').send(renderCallbackPage({ ok: true, email: accountEmail }));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google Photos sign-in failed';
      res.status(400).type('html').send(renderCallbackPage({ ok: false, error: message }));
    }
  });

  router.delete('/connection', async (req, res, next) => {
    try {
      const clearConfig = req.query.clearConfig === 'true' || req.query.clearConfig === '1';
      await googlePhotos.disconnect({ clearConfig });
      res.json(googlePhotos.getStatus(resolveRequestOrigin(req)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/share-link', async (req, res, next) => {
    try {
      const parsed = ShareLinkSchema.parse(req.body ?? {});
      const result = await googlePhotos.loadShareLink(parsed);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/albums/:albumId', (req, res, next) => {
    try {
      googlePhotos.deleteSavedAlbum(String(req.params.albumId));
      res.json(googlePhotos.getStatus(resolveRequestOrigin(req)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions', async (req, res, next) => {
    try {
      const parsed = CreateSessionSchema.parse(req.body ?? {});
      const session = await googlePhotos.createPickerSession(parsed);
      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions/:sessionId', async (req, res, next) => {
    try {
      const session = await googlePhotos.getPickerSession(String(req.params.sessionId));
      res.json({ session });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/sessions/:sessionId', async (req, res, next) => {
    try {
      await googlePhotos.deletePickerSession(String(req.params.sessionId));
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions/:sessionId/media', async (req, res, next) => {
    try {
      const result = await googlePhotos.listSessionMedia(String(req.params.sessionId));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions/:sessionId/preview/:mediaItemId', async (req, res, next) => {
    try {
      const { buffer, contentType } = await googlePhotos.fetchPreviewImage(
        String(req.params.sessionId),
        String(req.params.mediaItemId),
      );
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=1800');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:sessionId/import', async (req, res, next) => {
    try {
      const parsed = ImportMediaSchema.parse(req.body);
      const result = await googlePhotos.importSelectedPhotos(String(req.params.sessionId), parsed);
      if (parsed.mode === 'attach_to_item') {
        for (const photo of result.photos) await media.cleanUp(photo.id);
      } else {
        for (const item of result.items) intake.start(item.id);
      }
      res.status(201).json({
        ...result,
        items: result.items.map((item) => items.getById(item.id)),
        photos: result.photos.map((photo) => media.getById(photo.id)),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
