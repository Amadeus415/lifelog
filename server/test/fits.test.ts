import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp, type LifelogAppContext } from '../src/app.ts';
import type { FitDTO } from '../src/types.ts';

const photo = fs.readFileSync(path.join(import.meta.dirname, '..', 'seed-assets', 'chore-jacket.jpg'));

describe('Fits', () => {
  let tmpDir: string;
  let ctx: LifelogAppContext;
  let api: string;
  let server: ReturnType<LifelogAppContext['app']['listen']>;

  const send = (method: string, url: string, body?: object) =>
    fetch(`${api}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const upload = async (fields: Record<string, string> = {}) => {
    const form = new FormData();
    form.append('photo', new Blob([photo], { type: 'image/jpeg' }), 'mirror.jpg');
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return fetch(`${api}/fits`, { method: 'POST', body: form });
  };
  const add = async (fields?: Record<string, string>) => ((await (await upload(fields)).json()) as { fit: FitDTO }).fit;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifelog-fits-test-'));
    ctx = createApp({
      dataDir: tmpDir,
      dbPath: path.join(tmpDir, 'test.db'),
      autoSeed: false,
      claudeBin: path.join(import.meta.dirname, 'fixtures', 'fake-claude.mjs'),
    });
    await ctx.ready;
    await new Promise<void>((resolve) => {
      server = ctx.app.listen(0, '127.0.0.1', () => resolve());
    });
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    ctx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('keeps a photo with its day, apart from the catalogue, and sends nothing to Claude', async () => {
    const fit = await add({ wornOn: '2026-01-02' });
    assert.deepEqual([fit.wornOn, fit.note, fit.itemIds, fit.feedback, fit.feedbackState], ['2026-01-02', '', [], null, null]);
    const catalogue = (await (await fetch(`${api}/catalogue`)).json()) as { items: unknown[]; fits: FitDTO[] };
    assert.equal(catalogue.items.length, 0);
    assert.deepEqual(catalogue.fits.map((f) => f.id), [fit.id]);
    assert.equal(ctx.services.media.listUnattached().length, 0);
    assert.equal((await upload({ wornOn: 'yesterday' })).status, 400);
    ctx.services.fits.delete(fit.id);
  });

  it('gives feedback that knows the person, their note and their clothes', async () => {
    const jacket = ctx.services.items.create({ title: 'Chore jacket' });
    const jeans = ctx.services.items.create({ title: 'Jeans' });
    await send('PUT', '/about', { about: '183 cm, likes room in the shoulders' });
    const fit = await add({ note: 'Too boxy?' });
    await send('PATCH', `/fits/${fit.id}`, { itemIds: [jeans.id, 'gone'] });

    const res = await send('POST', `/fits/${fit.id}/feedback`);
    assert.equal(res.status, 202);
    assert.equal(((await res.json()) as { fit: FitDTO }).fit.feedbackState, 'working');
    await ctx.services.stylist.settled();

    const done = ctx.services.fits.getById(fit.id);
    assert.equal(done.feedbackState, null);
    assert.match(done.feedback!.summary, /183 cm.*They say they are wearing i\d.*Too boxy\?/s);
    assert.equal(done.feedback!.pieces[1]!.itemId, null, 'only real items are linked');
    const seen = done.feedback!.pieces[0]!.itemId!;
    assert.ok([jacket.id, jeans.id].includes(seen));
    assert.deepEqual(new Set(done.itemIds), new Set([jeans.id, seen]), 'keeps what they picked');
  });

  it('says why when AI is off, and keeps earlier feedback', async () => {
    const [fit] = ctx.services.fits.list();
    await send('PUT', '/ai', { enabled: false });
    await send('POST', `/fits/${fit!.id}/feedback`);
    await ctx.services.stylist.settled();
    const failed = ctx.services.fits.getById(fit!.id);
    assert.equal(failed.feedbackState, 'failed');
    assert.match(failed.feedbackError, /switched off/);
    assert.ok(failed.feedback);
    await send('PUT', '/ai', { enabled: true });
  });

  it('survives an item being deleted, and takes its photo along when deleted', async () => {
    const [fit] = ctx.services.fits.list();
    for (const id of fit!.itemIds) ctx.services.items.delete(id);
    assert.deepEqual(ctx.services.fits.getById(fit!.id).itemIds, []);
    assert.equal((await send('DELETE', `/fits/${fit!.id}`)).status, 204);
    assert.equal(ctx.services.fits.list().length, 0);
    assert.equal(fs.readdirSync(path.join(tmpDir, 'uploads', 'originals')).length, 0);
  });

  it('copes with a fit deleted while Claude is looking', async () => {
    const fit = await add();
    ctx.services.stylist.start(fit.id);
    ctx.services.fits.delete(fit.id);
    await ctx.services.stylist.settled();
    assert.equal(ctx.services.fits.list().length, 0);
  });
});
