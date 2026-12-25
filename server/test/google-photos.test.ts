import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { createApp, type LifelogAppContext } from '../src/app.ts';

async function makePng(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: { width: 400, height: 500, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
}

describe('Google Photos Picker Integration API', () => {
  let tmpDir: string;
  let ctx: LifelogAppContext;
  let baseUrl: string;
  let server: ReturnType<LifelogAppContext['app']['listen']>;

  let photo1Png: Buffer;
  let photo2Png: Buffer;
  let sessionPolls = 0;
  let tokenRefreshCount = 0;
  let sawBearerOnMediaDownload = false;

  before(async () => {
    photo1Png = await makePng(82, 118, 96);
    photo2Png = await makePng(44, 62, 80);

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);

      if (url === 'https://oauth2.googleapis.com/token' && method === 'POST') {
        const bodyStr = String(init?.body ?? '');
        if (bodyStr.includes('grant_type=refresh_token')) {
          tokenRefreshCount += 1;
          return new Response(
            JSON.stringify({ access_token: 'fresh-access-token', expires_in: 3600 }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            access_token: 'initial-access-token',
            refresh_token: 'mock-refresh-token',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return new Response(JSON.stringify({ email: 'gearhead@gmail.com' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url === 'https://oauth2.googleapis.com/revoke') {
        return new Response('', { status: 200 });
      }

      if (url === 'https://photospicker.googleapis.com/v1/sessions' && method === 'POST') {
        sessionPolls = 0;
        return new Response(
          JSON.stringify({
            id: 'sess-123',
            pickerUri: 'https://photospicker.google.com/picker/sess-123',
            mediaItemsSet: false,
            pollingConfig: { pollInterval: '2s', timeoutIn: '1800s' },
            expireTime: '2026-12-21T06:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url === 'https://photospicker.googleapis.com/v1/sessions/sess-123' && method === 'GET') {
        sessionPolls += 1;
        return new Response(
          JSON.stringify({
            id: 'sess-123',
            pickerUri: 'https://photospicker.google.com/picker/sess-123',
            mediaItemsSet: sessionPolls >= 2,
            pollingConfig: { pollInterval: '2s', timeoutIn: '1800s' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url === 'https://photospicker.googleapis.com/v1/sessions/sess-123' && method === 'DELETE') {
        return new Response('', { status: 200 });
      }

      if (url.startsWith('https://photospicker.googleapis.com/v1/mediaItems')) {
        return new Response(
          JSON.stringify({
            mediaItems: [
              {
                id: 'gp-1',
                type: 'PHOTO',
                createTime: '2026-12-10T10:00:00Z',
                mediaFile: {
                  baseUrl: 'https://lh3.googleusercontent.com/mock/gp-1',
                  mimeType: 'image/jpeg',
                  filename: 'trail_sun_hoodie.jpg',
                  mediaFileMetadata: { width: 400, height: 500 },
                },
              },
              {
                id: 'gp-2',
                type: 'PHOTO',
                createTime: '2026-12-11T12:00:00Z',
                mediaFile: {
                  baseUrl: 'https://lh3.googleusercontent.com/mock/gp-2',
                  mimeType: 'image/png',
                  filename: 'PXL_20261211_120000.jpg',
                  mediaFileMetadata: { width: 400, height: 500 },
                },
              },
              {
                id: 'gp-vid',
                type: 'VIDEO',
                mediaFile: {
                  baseUrl: 'https://lh3.googleusercontent.com/mock/gp-vid',
                  mimeType: 'video/mp4',
                  filename: 'clip.mp4',
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url === 'https://photos.app.goo.gl/abcWardrobe') {
        return new Response('', {
          status: 302,
          headers: { location: 'https://photos.google.com/share/AF1QipMockAlbum?key=mockkey123' },
        });
      }

      if (url === 'https://photos.app.goo.gl/privateLink') {
        return new Response('', {
          status: 302,
          headers: { location: 'https://accounts.google.com/ServiceLogin?continue=...' },
        });
      }

      if (url === 'https://photos.google.com/share/AF1QipMockAlbum?key=mockkey123') {
        const initPayload = [
          null,
          [
            [
              'AF1QipSharePhoto1',
              ['https://lh3.googleusercontent.com/pw/AP1GczSharePhotoOne111111111111111111', 1200, 1600],
              1734700000000,
              'u1',
              null,
              1734700000000,
            ],
            [
              'AF1QipSharePhoto2',
              ['https://lh3.googleusercontent.com/pw/AP1GczSharePhotoTwo222222222222222222', 1000, 1400],
              1734700500000,
              'u1',
            ],
            [
              'AF1QipShareVideo1',
              ['https://lh3.googleusercontent.com/pw/AP1GczShareVideoThree33333333333333', 1920, 1080],
              1734700900000,
              'u1',
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              null,
              { '76647426': [15000, 1920, 1080] },
            ],
            [
              'avatar-ignored',
              ['https://lh3.googleusercontent.com/a/ACg8ocAvatarUrlShouldBeIgnored', 96, 96],
            ],
          ],
          'AF1QipMockAlbum',
        ];
        const html = `<!doctype html><html><head>
          <meta property="og:title" content="Fall Wardrobe - Google Photos" />
          <title>Fall Wardrobe - Google Photos</title>
        </head><body>
          <script>AF_initDataCallback({key: 'ds:1', hash: '2', data:${JSON.stringify(initPayload)}, sideChannel: {}});</script>
        </body></html>`;
        return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
      }

      if (url.startsWith('https://lh3.googleusercontent.com/pw/AP1GczSharePhotoOne')) {
        assert.equal(headers.get('authorization'), null, 'Share link downloads must not send Bearer auth');
        return new Response(photo1Png, { status: 200, headers: { 'content-type': 'image/png' } });
      }

      if (url.startsWith('https://lh3.googleusercontent.com/pw/AP1GczSharePhotoTwo')) {
        assert.equal(headers.get('authorization'), null, 'Share link downloads must not send Bearer auth');
        return new Response(photo2Png, { status: 200, headers: { 'content-type': 'image/png' } });
      }

      if (url.startsWith('https://lh3.googleusercontent.com/mock/gp-1')) {
        if (headers.get('authorization')?.startsWith('Bearer ')) {
          sawBearerOnMediaDownload = true;
        }
        return new Response(photo1Png, { status: 200, headers: { 'content-type': 'image/png' } });
      }

      if (url.startsWith('https://lh3.googleusercontent.com/mock/gp-2')) {
        return new Response(photo2Png, { status: 200, headers: { 'content-type': 'image/png' } });
      }

      return new Response('Not mocked: ' + url, { status: 404 });
    };

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifelog-gphotos-test-'));
    ctx = createApp({
      dataDir: tmpDir,
      dbPath: path.join(tmpDir, 'test.db'),
      autoSeed: false,
      claudeBin: '',
      googleClientId: '',
      googleClientSecret: '',
      fetchImpl: mockFetch,
    });
    await ctx.ready;

    await new Promise<void>((resolve) => {
      server = ctx.app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    ctx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('configures OAuth, completes PKCE callback, picks photos, proxies preview, and imports into Lifelog', async () => {
    // 1. Initially unconfigured
    const initialStatus = await (await fetch(`${baseUrl}/api/v1/integrations/google-photos/status`)).json();
    assert.equal(initialStatus.configured, false);
    assert.equal(initialStatus.connected, false);
    assert.match(initialStatus.redirectUri, /\/api\/v1\/integrations\/google-photos\/callback$/);

    // 2. Save Client ID + Secret
    const cfgRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/config`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        clientId: '1234567890-abcdefg.apps.googleusercontent.com',
        clientSecret: 'GOCSPX-mock-secret',
      }),
    });
    assert.equal(cfgRes.status, 200);
    const cfgStatus = await cfgRes.json();
    assert.equal(cfgStatus.configured, true);
    assert.equal(cfgStatus.connected, false);

    // 3. Generate PKCE auth URL & simulate Google redirect back to callback
    const authRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/auth-url`);
    assert.equal(authRes.status, 200);
    const { url: authUrl } = (await authRes.json()) as { url: string };
    const parsedAuth = new URL(authUrl);
    assert.equal(parsedAuth.searchParams.get('code_challenge_method'), 'S256');
    const state = parsedAuth.searchParams.get('state')!;
    assert.ok(state);

    const cbRes = await fetch(
      `${baseUrl}/api/v1/integrations/google-photos/callback?code=mock-code&state=${encodeURIComponent(state)}`,
    );
    assert.equal(cbRes.status, 200);
    const cbHtml = await cbRes.text();
    assert.ok(cbHtml.includes('lifelog:google-photos-auth'));
    assert.ok(cbHtml.includes('gearhead@gmail.com'));

    // 4. Connected status now shows user email
    const connectedStatus = await (await fetch(`${baseUrl}/api/v1/integrations/google-photos/status`)).json();
    assert.equal(connectedStatus.connected, true);
    assert.equal(connectedStatus.accountEmail, 'gearhead@gmail.com');

    // 5. Create Picker session & poll until mediaItemsSet flips to true
    const createSessRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ maxItemCount: 20 }),
    });
    assert.equal(createSessRes.status, 201);
    const { session } = await createSessRes.json();
    assert.equal(session.sessionId, 'sess-123');
    assert.equal(session.autocloseUri, 'https://photospicker.google.com/picker/sess-123/autoclose');
    assert.equal(session.pollIntervalMs, 2000);

    const poll1 = await (await fetch(`${baseUrl}/api/v1/integrations/google-photos/sessions/sess-123`)).json();
    assert.equal(poll1.session.mediaItemsSet, false);

    const poll2 = await (await fetch(`${baseUrl}/api/v1/integrations/google-photos/sessions/sess-123`)).json();
    assert.equal(poll2.session.mediaItemsSet, true);

    // 6. List selected media (2 photos, 1 skipped video)
    const mediaRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/sessions/sess-123/media`);
    assert.equal(mediaRes.status, 200);
    const mediaData = await mediaRes.json();
    assert.equal(mediaData.mediaItems.length, 2);
    assert.equal(mediaData.skippedVideosCount, 1);
    assert.equal(mediaData.mediaItems[0].id, 'gp-1');

    // 7. Authenticated preview proxy works
    const previewRes = await fetch(`${baseUrl}${mediaData.mediaItems[0].previewUrl}`);
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get('content-type'), 'image/png');
    assert.equal(sawBearerOnMediaDownload, true);

    // 8. Import as separate items into Hiking + Fishing
    const importRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/sessions/sess-123/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mode: 'separate_items',
        sectionIds: ['hiking', 'fishing'],
        tags: ['google-photos'],
        mediaItems: [
          { id: 'gp-1', title: 'River Sun Hoodie' },
          { id: 'gp-2', title: 'Backcountry Headlamp' },
        ],
      }),
    });
    assert.equal(importRes.status, 201);
    const importData = await importRes.json();
    assert.equal(importData.importedCount, 2);
    assert.equal(importData.items.length, 2);
    assert.equal(importData.items[0].title, 'River Sun Hoodie');
    assert.equal(importData.items[0].photos.length, 1);
    assert.deepEqual(
      importData.items[0].sections.map((s: { slug: string }) => s.slug).sort(),
      ['fishing', 'hiking'],
    );

    // Verify converted WebP thumbnail is served cleanly from /uploads
    const thumbRes = await fetch(`${baseUrl}${importData.items[0].primaryPhoto.thumbUrl}`);
    assert.equal(thumbRes.status, 200);
    assert.equal(thumbRes.headers.get('content-type'), 'image/webp');

    // 9. Test attach_to_item mode + automatic token refresh when expired
    // Force token expiry in DB
    ctx.db
      .prepare("UPDATE app_meta SET value = ? WHERE key = 'google_photos_tokens'")
      .run(
        JSON.stringify({
          accessToken: 'expired-token',
          refreshToken: 'mock-refresh-token',
          expiresAt: Date.now() - 10_000,
          accountEmail: 'gearhead@gmail.com',
        }),
      );

    const existingItemId = importData.items[0].id;
    const attachRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/sessions/sess-123/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        mode: 'attach_to_item',
        itemId: existingItemId,
        mediaItems: [{ id: 'gp-2' }],
      }),
    });
    assert.equal(attachRes.status, 201);
    assert.equal(tokenRefreshCount, 1);
    const attachData = await attachRes.json();
    assert.equal(attachData.items[0].photos.length, 2);

    // 10. Disconnect cleanly
    const discRes = await fetch(
      `${baseUrl}/api/v1/integrations/google-photos/connection?clearConfig=true`,
      { method: 'DELETE' },
    );
    assert.equal(discRes.status, 200);
    const discStatus = await discRes.json();
    assert.equal(discStatus.connected, false);
    assert.equal(discStatus.configured, false);
  });

  it('imports photos directly from a Google Photos share link without OAuth, saves album, and tracks already-imported items', async () => {
    // Reject non-Google links (SSRF guard)
    const badHostRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/share-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/photos/123' }),
    });
    assert.equal(badHostRes.status, 400);

    // Helpful error when a link redirects to Google Sign-In
    const privateRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/share-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://photos.app.goo.gl/privateLink' }),
    });
    assert.equal(privateRes.status, 400);
    const privateErr = await privateRes.json();
    assert.match(privateErr.error.message, /Share → Create link/i);

    // Load a valid shared album without any OAuth config
    const loadRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/share-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://photos.app.goo.gl/abcWardrobe', saveAlbum: true }),
    });
    assert.equal(loadRes.status, 201);
    const loaded = await loadRes.json();
    assert.equal(loaded.title, 'Fall Wardrobe');
    assert.equal(loaded.mediaItems.length, 2);
    assert.equal(loaded.skippedVideosCount, 1);
    assert.equal(loaded.newCount, 2);
    assert.ok(loaded.savedAlbum);
    assert.equal(loaded.savedAlbum.title, 'Fall Wardrobe');
    assert.equal(loaded.mediaItems[0].id, 'AF1QipSharePhoto1');
    assert.equal(loaded.mediaItems[0].alreadyImported, false);

    // Saved album appears in status
    const status1 = await (await fetch(`${baseUrl}/api/v1/integrations/google-photos/status`)).json();
    assert.equal(status1.savedAlbums.length, 1);
    assert.equal(status1.savedAlbums[0].title, 'Fall Wardrobe');

    // Preview proxy works without OAuth
    const previewRes = await fetch(`${baseUrl}${loaded.mediaItems[0].previewUrl}`);
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get('content-type'), 'image/png');

    // Import only the first photo
    const importRes = await fetch(
      `${baseUrl}/api/v1/integrations/google-photos/sessions/${encodeURIComponent(loaded.sessionId)}/import`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'one_item',
          title: 'Waxed Canvas Jacket',
          sectionIds: ['casual'],
          mediaItems: [{ id: 'AF1QipSharePhoto1' }],
        }),
      },
    );
    assert.equal(importRes.status, 201);
    const imported = await importRes.json();
    assert.equal(imported.importedCount, 1);
    assert.equal(imported.items[0].title, 'Waxed Canvas Jacket');

    // Re-sync the same album: first photo is now flagged as alreadyImported, second is still new
    const reloadRes = await fetch(`${baseUrl}/api/v1/integrations/google-photos/share-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://photos.app.goo.gl/abcWardrobe' }),
    });
    assert.equal(reloadRes.status, 201);
    const reloaded = await reloadRes.json();
    assert.equal(reloaded.newCount, 1);
    assert.equal(reloaded.mediaItems[0].alreadyImported, true);
    assert.equal(reloaded.mediaItems[1].alreadyImported, false);

    // Delete saved album
    const delRes = await fetch(
      `${baseUrl}/api/v1/integrations/google-photos/albums/${encodeURIComponent(loaded.savedAlbum.id)}`,
      { method: 'DELETE' },
    );
    assert.equal(delRes.status, 200);
    const statusAfterDel = await delRes.json();
    assert.equal(statusAfterDel.savedAlbums.length, 0);
  });
});
