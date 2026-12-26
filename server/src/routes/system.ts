import { Router } from 'express';
import type { DB } from '../db/database.ts';
import type { SeedManager } from '../db/seed.ts';
import type { PersonalContext } from '../services/context.ts';
import type { FitService } from '../services/fits.ts';
import type { ItemService } from '../services/items.ts';
import type { KitService } from '../services/kits.ts';
import type { SectionService } from '../services/sections.ts';

export function createSystemRouter(
  db: DB,
  sections: SectionService,
  items: ItemService,
  kits: KitService,
  fits: FitService,
  context: PersonalContext,
  seeder: SeedManager,
): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const counts = {
      sections: Number((db.prepare('SELECT COUNT(*) AS c FROM sections').get() as { c: number }).c),
      items: Number(
        (db.prepare("SELECT COUNT(*) AS c FROM items WHERE status != 'archived'").get() as { c: number }).c,
      ),
      photos: Number((db.prepare('SELECT COUNT(*) AS c FROM photos').get() as { c: number }).c),
      kits: Number((db.prepare('SELECT COUNT(*) AS c FROM kits').get() as { c: number }).c),
      demoItems: Number(
        (db.prepare('SELECT COUNT(*) AS c FROM items WHERE is_demo = 1').get() as { c: number }).c,
      ),
    };

    res.json({
      status: 'ok',
      version: '1.0.0',
      counts,
    });
  });

  router.get('/tags', (_req, res) => {
    res.json({ tags: items.listAllTags() });
  });

  router.get('/export', (_req, res) => {
    const allSections = sections.list();
    const allItems = items.list({ status: 'all' }).items;
    const allKits = kits.listFull();

    res.json({
      exportedAt: new Date().toISOString(),
      version: '1.0.0',
      sections: allSections,
      items: allItems,
      kits: allKits,
      fits: fits.list(),
      about: context.about,
    });
  });

  // Restore demo items & kits if user wants to explore sample data
  router.post('/demo/seed', async (_req, res, next) => {
    try {
      const result = await seeder.seedDemoCatalogue();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Clear only demo items & kits (preserves all user-created sections, items, photos, and kits)
  router.delete('/demo', (_req, res) => {
    const result = seeder.clearDemoCatalogue();
    res.json(result);
  });

  return router;
}
