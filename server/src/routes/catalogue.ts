import crypto from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { Router } from 'express';
import { dataRevision, type DB } from '../db/database.ts';
import type { PersonalContext } from '../services/context.ts';
import type { FitService } from '../services/fits.ts';
import type { ItemService } from '../services/items.ts';
import type { KitService } from '../services/kits.ts';
import type { SectionService } from '../services/sections.ts';
import type { WantService } from '../services/wants.ts';

const gzip = promisify(zlib.gzip);

/**
 * Everything the app shows, in one response. It is built once per change to the database, and
 * asking again with the same ETag costs a 304, so the app can check for news as often as it likes.
 */
export function createCatalogueRouter(
  db: DB,
  items: ItemService,
  sections: SectionService,
  kits: KitService,
  wants: WantService,
  fits: FitService,
  context: PersonalContext,
): Router {
  const router = Router();
  // Revisions start over with each run of the server.
  const run = crypto.randomUUID().slice(0, 8);
  let latest: { etag: string; json: string; zipped?: Promise<Buffer> } | undefined;

  router.get('/', async (req, res) => {
    const etag = `"${run}-${dataRevision(db)}"`;
    res.set({ ETag: etag, 'Cache-Control': 'private, no-cache', Vary: 'Accept-Encoding' });
    // Not req.fresh: fetch adds no-cache when a page sends its own If-None-Match, which would defeat it.
    if (req.get('if-none-match')?.includes(etag)) {
      res.status(304).end();
      return;
    }
    if (latest?.etag !== etag) {
      const everything = {
        items: items.list({ status: 'all' }).items,
        sections: sections.list(),
        kits: kits.list(),
        wants: wants.list(),
        fits: fits.list(),
        about: context.about,
      };
      latest = { etag, json: JSON.stringify(everything) };
    }
    const current = latest;
    res.type('json');
    if (req.acceptsEncodings('gzip')) {
      // The fastest level already shrinks this about 20 times.
      const zipped = await (current.zipped ??= gzip(current.json, { level: 1 }));
      res.set('Content-Encoding', 'gzip').end(zipped);
    } else {
      res.end(current.json);
    }
  });

  return router;
}
