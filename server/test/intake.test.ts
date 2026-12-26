import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { createApp, type LifelogAppContext } from '../src/app.ts';
import type { ItemDTO, PhotoDTO } from '../src/types.ts';

const asset = (name: string) => fs.readFileSync(path.join(import.meta.dirname, '..', 'seed-assets', name));
const onMac = process.platform === 'darwin';

describe('Photo intake and advice', () => {
  let tmpDir: string;
  let ctx: LifelogAppContext;
  let api: string;
  let server: ReturnType<LifelogAppContext['app']['listen']>;

  const upload = async (photos: Buffer[], sectionIds: string[] = []) => {
    const form = new FormData();
    photos.forEach((photo, i) => form.append('photos', new Blob([photo], { type: 'image/jpeg' }), `IMG_${i}.jpg`));
    form.set('sectionIds', sectionIds.join(','));
    const res = await fetch(`${api}/intake`, { method: 'POST', body: form });
    assert.equal(res.status, 202);
    return ((await res.json()) as { item: ItemDTO }).item;
  };
  const items = async () => ((await (await fetch(`${api}/items?status=all`)).json()) as { items: ItemDTO[] }).items;
  const send = (method: string, url: string, body?: object) =>
    fetch(`${api}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifelog-intake-test-'));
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

  it('answers at once, then cleans up, names, tags and files the item', async () => {
    const work = ctx.services.sections.getByIdOrSlug('work');
    const added = await upload([asset('rain-shell.jpg')], [work.id]);
    assert.equal(added.title, 'New item');
    assert.equal(added.intake, 'working');
    assert.equal(added.photos.length, 1);

    await ctx.services.intake.settled();
    const item = ctx.services.items.getById(added.id);
    assert.equal(item.intake, null);
    assert.equal(item.title, 'Rain shell');
    assert.equal(item.brand, 'Acme');
    assert.equal(item.season, 'winter');
    assert.deepEqual(item.tags, ['rain-jacket', 'shell']);
    assert.deepEqual(item.sections.map((s) => s.slug).sort(), ['hiking', 'work'], 'keeps the section it was added from');
    if (onMac) {
      const photo = item.photos[0]!;
      assert.equal(photo.look, 'clean');
      assert.deepEqual([photo.width, photo.height], [1200, 1600]);
      const files = [photo.url, photo.thumbUrl].map((url) => path.join(tmpDir, url));
      assert.ok(files.every((file) => fs.existsSync(file)));
      assert.equal(fs.readdirSync(path.join(tmpDir, 'uploads', 'display')).length, 1, 'replaced versions are deleted');
    }
  });

  it('turns one photo of two things into two items', async () => {
    const [left, right] = await Promise.all(
      ['rain-shell.jpg', 'headlamp.jpg'].map((name) => sharp(asset(name)).resize(700, 800, { fit: 'cover' }).toBuffer()),
    );
    const pile = await sharp({ create: { width: 1400, height: 800, channels: 3, background: '#fff' } })
      .composite([{ input: left!, left: 0, top: 0 }, { input: right!, left: 700, top: 0 }])
      .jpeg()
      .toBuffer();
    const count = (await items()).length;
    const added = await upload([pile]);
    await ctx.services.intake.settled();
    const all = await items();
    assert.equal(all.length, count + 2);
    assert.equal(all.find((i) => i.id === added.id)!.title, 'Left thing');
    const other = all.find((i) => i.title === 'Right thing')!;
    assert.equal(other.color, 'blue');
    assert.equal(other.photos.length, 1);
  });

  it('fills only blanks on an item someone has named', async () => {
    const [photo] = [await ctx.services.media.saveImageBuffer(asset('headlamp.jpg'))];
    const mine = ctx.services.items.create({ title: 'My lamp', brand: 'Petzl', photoIds: [photo.id] });
    assert.equal((await send('POST', `/items/${mine.id}/fill-in`)).status, 202);
    await ctx.services.intake.settled();
    const item = ctx.services.items.getById(mine.id);
    assert.equal(item.title, 'My lamp');
    assert.equal(item.brand, 'Petzl');
    assert.equal(item.color, 'red');
    assert.equal(item.photos[0]!.look, 'original', 'its photo is left alone');
  });

  it('switches a photo between looks and turns it', { skip: !onMac }, async () => {
    const photo = await ctx.services.media.saveImageBuffer(await sharp(asset('headlamp.jpg')).resize(600, 800, { fit: 'cover' }).toBuffer());
    const restyle = async (body: object) => ((await (await send('PATCH', `/photos/${photo.id}`, body)).json()) as { photo: PhotoDTO }).photo;
    assert.equal((await restyle({ look: 'clean' })).look, 'clean');
    const back = await restyle({ look: 'original' });
    assert.deepEqual([back.look, back.width, back.height], ['original', 600, 800]);
    const turned = await restyle({ turnBy: 90 });
    assert.deepEqual([turned.width, turned.height], [800, 600]);
    ctx.services.media.deletePhoto(photo.id);
    assert.ok(!fs.existsSync(path.join(tmpDir, 'uploads', 'originals', `${photo.id}.webp`)));
  });

  it('keeps the photo and says why when AI is off, and can finish later', async () => {
    await send('PUT', '/ai', { enabled: false });
    const added = await upload([asset('merino-base.jpg')]);
    await ctx.services.intake.settled();
    const waiting = ctx.services.items.getById(added.id);
    assert.equal(waiting.intake, 'failed');
    assert.match(waiting.intakeError, /switched off/);

    await send('PUT', '/ai', { enabled: true });
    await send('POST', `/items/${added.id}/fill-in`);
    await ctx.services.intake.settled();
    assert.equal(ctx.services.items.getById(added.id).title, 'Rain shell');
  });

  it('adds items from words, using the words as the name until they are read', async () => {
    const work = ctx.services.sections.getByIdOrSlug('work');
    const before = (await items()).length;
    const res = await send('POST', '/intake/words', { text: 'sweatpants and white tee', sectionIds: [work.id] });
    assert.equal(res.status, 202);
    const { item: added } = (await res.json()) as { item: ItemDTO };
    assert.deepEqual([added.title, added.intake], ['sweatpants and white tee', 'working']);
    await ctx.services.intake.settled();
    const all = await items();
    assert.equal(all.length, before + 2);
    const item = all.find((i) => i.id === added.id)!;
    assert.deepEqual([item.title, item.brand, item.color, item.size, item.intake], ['Tidy sweatpants', 'Aritzia', 'Navy', 'M', null]);
    assert.deepEqual(item.sections.map((s) => s.slug).sort(), ['clothes', 'work']);
    assert.ok(all.some((i) => i.title === 'Tidy white tee' && i.intake === null));
    assert.equal((await send('POST', '/intake/words', { text: '  ' })).status, 400);
  });

  it('keeps the words when AI is off, and reads them when asked again', async () => {
    await send('PUT', '/ai', { enabled: false });
    const { item: added } = (await (await send('POST', '/intake/words', { text: 'old cap' })).json()) as { item: ItemDTO };
    await ctx.services.intake.settled();
    const waiting = ctx.services.items.getById(added.id);
    assert.deepEqual([waiting.title, waiting.intake], ['old cap', 'failed']);
    await send('PUT', '/ai', { enabled: true });
    assert.equal((await send('POST', `/items/${added.id}/fill-in`)).status, 202);
    await ctx.services.intake.settled();
    assert.equal(ctx.services.items.getById(added.id).title, 'Tidy old cap');
  });

  it('stops asking for details once someone names the item', async () => {
    await send('PUT', '/ai', { enabled: false });
    const { id } = await upload([asset('rain-shell.jpg')]);
    await ctx.services.intake.settled();
    assert.equal(ctx.services.items.getById(id).intake, 'failed');
    await send('PATCH', `/items/${id}`, { title: 'Old shell' });
    const item = ctx.services.items.getById(id);
    assert.deepEqual([item.title, item.intake, item.intakeError], ['Old shell', null, '']);
    await send('PUT', '/ai', { enabled: true });
  });

  it('streams an answer that only points at real items', async () => {
    const res = await send('POST', '/ask', { messages: [{ role: 'user', text: 'Ready for winter?' }] });
    const blocks = (await res.text()).trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(blocks.map((b) => b.type), ['text', 'items', 'text', 'gap']);
    assert.equal(blocks[1].items.length, 1);
    assert.ok(ctx.services.items.getById(blocks[1].items[0]));
  });

  it('keeps a list of things to get', async () => {
    const add = async () => ((await (await send('POST', '/wants', { name: 'Warm hat', why: 'Cold' })).json()) as { want: { id: string } }).want;
    const want = await add();
    assert.equal((await add()).id, want.id, 'the same thing isn’t listed twice');
    assert.equal((await send('DELETE', `/wants/${want.id}`)).status, 204);
    assert.equal(ctx.services.wants.list().length, 0);
  });
});
