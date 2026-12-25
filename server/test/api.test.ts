import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { createApp, type LifelogAppContext } from '../src/app.js';

async function makeTestImageBuffer(color: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({
    create: {
      width: 600,
      height: 800,
      channels: 3,
      background: color,
    },
  })
    .png()
    .toBuffer();
}

describe('Lifelog REST API v1', () => {
  let tmpDir: string;
  let ctx: LifelogAppContext;
  let baseUrl: string;
  let server: ReturnType<LifelogAppContext['app']['listen']>;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifelog-api-test-'));
    ctx = createApp({
      dataDir: tmpDir,
      dbPath: path.join(tmpDir, 'test.db'),
      autoSeed: false,
      claudeBin: '',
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

  it('keeps other websites out', async () => {
    const wants = `${baseUrl}/api/v1/wants`;
    const headers = { 'Content-Type': 'application/json' };
    const body = JSON.stringify({ name: 'Rain hat', why: 'For wet days' });

    const read = await fetch(wants, { headers: { Origin: 'https://evil.example' } });
    assert.equal(read.headers.get('access-control-allow-origin'), null);

    for (const origin of ['https://evil.example', 'http://127.0.0.1:1', 'null']) {
      const res = await fetch(wants, { method: 'POST', headers: { ...headers, Origin: origin }, body });
      assert.equal(res.status, 403, origin);
    }
    // A plain form post needs no permission from the server, so browsers send it straight away.
    const form = new FormData();
    form.append('photos', new Blob(['x'], { type: 'image/png' }), 'x.png');
    const upload = await fetch(`${baseUrl}/api/v1/intake`, { method: 'POST', headers: { Origin: 'https://evil.example' }, body: form });
    assert.equal(upload.status, 403);

    // Lifelog's own pages, and tools that aren't browsers.
    for (const extra of [{ Origin: baseUrl }, {}]) {
      const res = await fetch(wants, { method: 'POST', headers: { ...headers, ...extra }, body });
      assert.ok(res.ok, `got ${res.status}`);
      const { want } = (await res.json()) as { want: { id: string } };
      assert.ok((await fetch(`${wants}/${want.id}`, { method: 'DELETE' })).ok);
    }
  });

  it('seeds default sections and exposes health stats', async () => {
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as {
      status: string;
      counts: { sections: number; items: number };
    };
    assert.equal(health.status, 'ok');
    assert.ok(health.counts.sections >= 9);
    assert.equal(health.counts.items, 0);

    const secRes = await fetch(`${baseUrl}/api/v1/sections`);
    const secBody = (await secRes.json()) as { sections: Array<{ slug: string; name: string }> };
    const slugs = secBody.sections.map((s) => s.slug);
    for (const expected of [
      'clothes',
      'work',
      'going-out',
      'hiking',
      'backpacking',
      'camping',
      'hunting',
      'biking',
      'fishing',
    ]) {
      assert.ok(slugs.includes(expected), `Missing default section ${expected}`);
    }
  });

  it('supports photo upload, WebP processing, and one-shot multipart item creation with multiple sections', async () => {
    // 1. Standalone photo upload
    const img1 = await makeTestImageBuffer({ r: 100, g: 130, b: 110 });
    const photoForm = new FormData();
    photoForm.append('photo', new Blob([img1], { type: 'image/png' }), 'sun-hoodie.png');

    const uploadRes = await fetch(`${baseUrl}/api/v1/photos`, {
      method: 'POST',
      body: photoForm,
    });
    assert.equal(uploadRes.status, 201);
    const uploadData = (await uploadRes.json()) as {
      photo: { id: string; url: string; thumbUrl: string; width: number; height: number };
    };
    assert.equal(uploadData.photo.width, 600);
    assert.equal(uploadData.photo.height, 800);

    // Verify uploaded file is actually served
    const served = await fetch(`${baseUrl}${uploadData.photo.thumbUrl}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/webp');

    // 2. Create sunshirt in BOTH hiking & fishing via JSON
    const sunRes = await fetch(`${baseUrl}/api/v1/items`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'UPF 50+ Sun Hoodie',
        brand: 'Outdoor Research',
        weightGrams: 185,
        tags: ['upf50', 'Sun-Protection'],
        sectionIds: ['hiking', 'fishing'],
        photoIds: [uploadData.photo.id],
      }),
    });
    assert.equal(sunRes.status, 201);
    const { item: sunHoodie } = (await sunRes.json()) as {
      item: {
        id: string;
        tags: string[];
        primaryPhotoId: string;
        sections: Array<{ slug: string }>;
      };
    };
    assert.equal(sunHoodie.primaryPhotoId, uploadData.photo.id);
    assert.deepEqual(sunHoodie.tags, ['upf50', 'sun-protection']);
    assert.deepEqual(
      sunHoodie.sections.map((s) => s.slug).sort(),
      ['fishing', 'hiking'],
    );

    // 3. Create headlamp in hiking & hunting via single multipart request
    const img2 = await makeTestImageBuffer({ r: 30, g: 35, b: 40 });
    const itemForm = new FormData();
    itemForm.append('photo', new Blob([img2], { type: 'image/png' }), 'headlamp.png');
    itemForm.append('title', 'Rechargeable LED Headlamp');
    itemForm.append('brand', 'Petzl');
    itemForm.append('weightGrams', '75');
    itemForm.append('sectionIds', JSON.stringify(['hiking', 'hunting']));
    itemForm.append('tags', 'lighting,usb-c');
    itemForm.append('favorite', 'true');

    const headRes = await fetch(`${baseUrl}/api/v1/items`, {
      method: 'POST',
      body: itemForm,
    });
    assert.equal(headRes.status, 201);
    const { item: headlamp } = (await headRes.json()) as {
      item: {
        id: string;
        favorite: boolean;
        weightGrams: number;
        photos: Array<{ id: string }>;
        sections: Array<{ slug: string }>;
      };
    };
    assert.equal(headlamp.favorite, true);
    assert.equal(headlamp.weightGrams, 75);
    assert.equal(headlamp.photos.length, 1);
    assert.deepEqual(
      headlamp.sections.map((s) => s.slug).sort(),
      ['hiking', 'hunting'],
    );

    // 4. Multi-section query verification (ANY vs ALL)
    const hikingRes = await fetch(`${baseUrl}/api/v1/items?section=hiking`);
    const hikingData = (await hikingRes.json()) as { items: Array<{ id: string }> };
    assert.equal(hikingData.items.length, 2);

    const fishingRes = await fetch(`${baseUrl}/api/v1/items?section=fishing`);
    const fishingData = (await fishingRes.json()) as { items: Array<{ id: string }> };
    assert.equal(fishingData.items.length, 1);
    assert.equal(fishingData.items[0]?.id, sunHoodie.id);

    const bothHikingHunting = await fetch(
      `${baseUrl}/api/v1/items?section=hiking,hunting&sectionMatch=all`,
    );
    const intersection = (await bothHikingHunting.json()) as { items: Array<{ id: string }> };
    assert.equal(intersection.items.length, 1);
    assert.equal(intersection.items[0]?.id, headlamp.id);

    // 5. Search & weight sort
    const searchRes = await fetch(`${baseUrl}/api/v1/items?q=petzl&sort=weight_asc`);
    const searchData = (await searchRes.json()) as { items: Array<{ id: string }> };
    assert.equal(searchData.items.length, 1);
    assert.equal(searchData.items[0]?.id, headlamp.id);
  });

  it('supports kits/outfits with weight breakdown and interactive packing checklist', async () => {
    const listRes = await fetch(`${baseUrl}/api/v1/items`);
    const { items } = (await listRes.json()) as {
      items: Array<{ id: string; title: string; weightGrams: number }>;
    };
    assert.equal(items.length, 2);

    const sun = items.find((i) => i.title.includes('Sun Hoodie'))!;
    const lamp = items.find((i) => i.title.includes('Headlamp'))!;

    const kitRes = await fetch(`${baseUrl}/api/v1/kits`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Alpine Dawn Push',
        type: 'kit',
        occasion: 'Backcountry Trip',
        sectionId: 'backpacking',
        items: [
          { itemId: sun.id, worn: true, packed: true, quantity: 1 },
          { itemId: lamp.id, worn: false, packed: false, quantity: 2, note: 'Spare lamp' },
        ],
      }),
    });
    assert.equal(kitRes.status, 201);
    const { kit } = (await kitRes.json()) as {
      kit: {
        id: string;
        weight: {
          totalGrams: number;
          basePackGrams: number;
          wornGrams: number;
          packedCount: number;
          totalItemCount: number;
        };
      };
    };

    assert.equal(kit.weight.wornGrams, 185);
    assert.equal(kit.weight.basePackGrams, 150); // 75g * 2
    assert.equal(kit.weight.totalGrams, 335);
    assert.equal(kit.weight.packedCount, 1);
    assert.equal(kit.weight.totalItemCount, 2);

    // Toggle headlamp packed -> true
    const patchEntryRes = await fetch(`${baseUrl}/api/v1/kits/${kit.id}/items/${lamp.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ packed: true }),
    });
    assert.equal(patchEntryRes.status, 200);
    const { kit: updatedKit } = (await patchEntryRes.json()) as {
      kit: { weight: { packedCount: number } };
    };
    assert.equal(updatedKit.weight.packedCount, 2);

    // Reset checklist
    const resetRes = await fetch(`${baseUrl}/api/v1/kits/${kit.id}/reset-checklist`, {
      method: 'POST',
    });
    const { kit: resetKit } = (await resetRes.json()) as {
      kit: { weight: { packedCount: number } };
    };
    assert.equal(resetKit.weight.packedCount, 0);
  });

  it('supports demo seeding and clearing without deleting user-created items', async () => {
    const seedRes = await fetch(`${baseUrl}/api/v1/demo/seed`, { method: 'POST' });
    assert.equal(seedRes.status, 200);
    const seedStats = (await seedRes.json()) as { itemsCreated: number; kitsCreated: number };
    assert.equal(seedStats.itemsCreated, 12);
    assert.equal(seedStats.kitsCreated, 4);

    // Clear demo items
    const clearRes = await fetch(`${baseUrl}/api/v1/demo`, { method: 'DELETE' });
    assert.equal(clearRes.status, 200);
    const clearStats = (await clearRes.json()) as { itemsDeleted: number; kitsDeleted: number };
    assert.equal(clearStats.itemsDeleted, 12);
    assert.equal(clearStats.kitsDeleted, 4);

    // User-created 2 items must still be intact
    const remaining = await fetch(`${baseUrl}/api/v1/items`);
    const remainingData = (await remaining.json()) as { total: number };
    assert.equal(remainingData.total, 2);
  });

  it('supports custom section CRUD, bulk actions, and full export', async () => {
    const secRes = await fetch(`${baseUrl}/api/v1/sections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ski Touring', icon: 'snowflake', color: '#3A7CA5' }),
    });
    assert.equal(secRes.status, 201);
    const { section } = (await secRes.json()) as { section: { id: string; slug: string } };
    assert.equal(section.slug, 'ski-touring');

    const itemsRes = await fetch(`${baseUrl}/api/v1/items`);
    const { items } = (await itemsRes.json()) as { items: Array<{ id: string }> };

    const bulkRes = await fetch(`${baseUrl}/api/v1/items/bulk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        itemIds: items.map((i) => i.id),
        action: 'add_sections',
        sectionIds: [section.id],
      }),
    });
    assert.equal(bulkRes.status, 200);

    const skiRes = await fetch(`${baseUrl}/api/v1/items?section=ski-touring`);
    const skiData = (await skiRes.json()) as { total: number };
    assert.equal(skiData.total, 2);

    const exportRes = await fetch(`${baseUrl}/api/v1/export`);
    assert.equal(exportRes.status, 200);
    const backup = (await exportRes.json()) as {
      sections: unknown[];
      items: unknown[];
      kits: unknown[];
    };
    assert.ok(backup.sections.length >= 10);
    assert.equal(backup.items.length, 2);
    assert.equal(backup.kits.length, 1);
  });
});
