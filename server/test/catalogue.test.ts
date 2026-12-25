import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp, type LifelogAppContext } from '../src/app.ts';
import { openDatabase } from '../src/db/database.ts';
import type { ItemDTO } from '../src/types.ts';

const MANY = 1200;

describe('A big catalogue', () => {
  let tmpDir: string;
  let ctx: LifelogAppContext;
  let root: string;
  let api: string;
  let server: ReturnType<LifelogAppContext['app']['listen']>;

  const list = (query: Parameters<LifelogAppContext['services']['items']['list']>[0]) => ctx.services.items.list(query);
  const titles = (query: Parameters<typeof list>[0]) => list(query).items.map((i) => i.title);

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifelog-catalogue-test-'));
    const webDistDir = path.join(tmpDir, 'web');
    fs.mkdirSync(path.join(webDistDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(webDistDir, 'index.html'), '<p>Lifelog</p>');
    fs.writeFileSync(path.join(webDistDir, 'assets', 'app-1a2b.js'), 'console.log("hello");'.repeat(100));
    fs.writeFileSync(path.join(tmpDir, 'secret.js'), 'no');
    ctx = createApp({ dataDir: tmpDir, dbPath: path.join(tmpDir, 'test.db'), webDistDir, autoSeed: false, claudeBin: '' });
    await ctx.ready;
    const { items, kits } = ctx.services;
    items.create({ title: 'Été Jacket', brand: 'Aigle', color: 'Écru', tags: ['linen', 'light'], sectionIds: ['work', 'hiking'], weightGrams: 300 });
    const lamp = items.create({ title: 'Headlamp', brand: 'Petzl', season: 'winter', tags: ['light'], sectionIds: ['hiking'], favorite: true, weightGrams: 75 });
    items.create({ title: 'Old 100% wool cap', status: 'archived' });
    kits.create({ name: 'Alpine start', occasion: 'Summit', itemIds: [lamp.id] });
    for (let i = 0; i < MANY; i += 1) items.create({ title: `Sock ${i}` });
    await new Promise<void>((resolve) => {
      server = ctx.app.listen(0, '127.0.0.1', () => resolve());
    });
    root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    api = `${root}/api/v1`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    ctx.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('backs up every item', async () => {
    const backup = (await (await fetch(`${api}/export`)).json()) as { items: unknown[]; kits: Array<{ items: unknown[] }> };
    assert.equal(backup.items.length, MANY + 3);
    assert.equal(backup.kits[0]!.items.length, 1);
  });

  it('finds items by every word, wherever it appears, accents included', () => {
    assert.deepEqual(titles({ q: 'ÉTÉ aigle' }), ['Été Jacket']);
    assert.deepEqual(titles({ q: 'summit petzl' }), ['Headlamp']);
    assert.deepEqual(titles({ q: 'light hiking', sort: 'weight_asc' }), ['Headlamp', 'Été Jacket']);
    assert.deepEqual(titles({ q: '100% wool', status: 'archived' }), ['Old 100% wool cap']);
    assert.deepEqual(titles({ q: 'wool' }), []);
  });

  it('narrows by section, tag, color, brand, season and favorite', () => {
    assert.deepEqual(titles({ sections: ['work', 'hiking'], sectionMatch: 'all' }), ['Été Jacket']);
    assert.equal(list({ sections: ['work', 'hiking'] }).total, 2);
    assert.equal(list({ sections: ['nowhere'] }).total, 0);
    assert.deepEqual(titles({ tags: ['Light', 'linen'] }), ['Été Jacket']);
    assert.deepEqual(titles({ color: 'écr' }), ['Été Jacket']);
    assert.deepEqual(titles({ brand: 'PETZL', season: 'winter', favorite: true }), ['Headlamp']);
  });

  it('pages without losing the total or the counts', () => {
    const page = list({ sort: 'oldest', limit: 2, offset: 1 });
    assert.deepEqual(page.items.map((i) => i.title), ['Headlamp', 'Sock 0']);
    assert.equal(page.total, MANY + 2);
    assert.deepEqual(page.facets.tags[0], { name: 'light', count: 2 });
  });

  it('looks up more items at once than SQLite takes parameters', () => {
    const [known] = list({ limit: 1 }).items;
    const ids = Array.from({ length: 40_000 }, (_, i) => `missing-${i}`);
    assert.equal(ctx.services.items.getByIds([...ids, known!.id]).size, 1);
  });

  it('sends the catalogue once, then only when something changed', async () => {
    const get = (etag?: string) => fetch(`${api}/catalogue`, { headers: etag ? { 'If-None-Match': etag } : {} });
    const first = await get();
    assert.equal(first.headers.get('content-encoding'), 'gzip');
    const body = (await first.json()) as { items: ItemDTO[]; sections: unknown[]; kits: unknown[]; wants: unknown[] };
    assert.equal(body.items.length, MANY + 3);
    assert.equal(body.kits.length, 1);
    const etag = first.headers.get('etag')!;
    assert.equal((await get(etag)).status, 304);

    // A change from the app.
    await fetch(`${api}/items/${body.items[0]!.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Renamed' }),
    });
    const second = await get(etag);
    assert.equal(second.status, 200);
    assert.ok(((await second.json()) as { items: ItemDTO[] }).items.some((i) => i.title === 'Renamed'));

    // A change from another program using the same file, such as the seed script.
    const other = openDatabase(path.join(tmpDir, 'test.db'));
    other.exec("UPDATE items SET notes = 'From elsewhere' WHERE title = 'Renamed'");
    other.close();
    const third = await get(second.headers.get('etag')!);
    assert.equal(third.status, 200);
    assert.ok(((await third.json()) as { items: ItemDTO[] }).items.some((i) => i.notes === 'From elsewhere'));
  });

  it('serves the app compressed and cached, and says when a file is gone', async () => {
    const script = await fetch(`${root}/assets/app-1a2b.js`, { headers: { 'Accept-Encoding': 'br' } });
    assert.equal(script.headers.get('content-encoding'), 'br');
    assert.match(script.headers.get('content-type')!, /javascript/);
    assert.match(script.headers.get('cache-control')!, /immutable/);
    assert.match(await script.text(), /hello/);
    assert.equal((await fetch(`${root}/assets/app-1a2b.js`, { headers: { 'Accept-Encoding': 'identity' } })).headers.get('content-encoding'), null);
    assert.equal((await fetch(`${root}/assets/gone.js`)).status, 404);
    assert.equal((await fetch(`${root}/assets/..%2F..%2Fsecret.js`)).status, 404);
    assert.match(await (await fetch(`${root}/outfits/123`)).text(), /Lifelog/);
  });
});
