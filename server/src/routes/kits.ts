import { Router } from 'express';
import type { KitService } from '../services/kits.ts';
import {
  CreateKitSchema,
  KIT_TYPES,
  UpdateKitItemEntrySchema,
  UpdateKitSchema,
  UpsertKitItemsSchema,
  type KitType,
} from '../types.ts';

export function createKitsRouter(kits: KitService): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const rawType = typeof req.query.type === 'string' ? req.query.type : undefined;
    const type =
      rawType && (KIT_TYPES as readonly string[]).includes(rawType)
        ? (rawType as KitType)
        : undefined;
    const section = typeof req.query.section === 'string' ? req.query.section : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    let favorite: boolean | undefined;
    if (req.query.favorite === 'true' || req.query.favorite === '1') favorite = true;
    else if (req.query.favorite === 'false' || req.query.favorite === '0') favorite = false;

    res.json({ kits: kits.list({ type, section, q, favorite }) });
  });

  router.get('/:id', (req, res) => {
    res.json({ kit: kits.getById(req.params.id) });
  });

  router.post('/', (req, res) => {
    const parsed = CreateKitSchema.parse(req.body);
    const kit = kits.create(parsed);
    res.status(201).json({ kit });
  });

  router.patch('/:id', (req, res) => {
    const parsed = UpdateKitSchema.parse(req.body);
    const kit = kits.update(req.params.id, parsed);
    res.json({ kit });
  });

  router.post('/:id/items', (req, res) => {
    const parsed = UpsertKitItemsSchema.parse(req.body);
    const kit = kits.addOrUpdateItems(req.params.id, parsed.items);
    res.json({ kit });
  });

  router.patch('/:id/items/:itemId', (req, res) => {
    const parsed = UpdateKitItemEntrySchema.parse(req.body);
    const kit = kits.updateItemEntry(req.params.id, req.params.itemId, parsed);
    res.json({ kit });
  });

  router.delete('/:id/items/:itemId', (req, res) => {
    const kit = kits.removeItem(req.params.id, req.params.itemId);
    res.json({ kit });
  });

  router.post('/:id/reset-checklist', (req, res) => {
    const kit = kits.resetChecklist(req.params.id);
    res.json({ kit });
  });

  router.delete('/:id', (req, res) => {
    kits.delete(req.params.id);
    res.status(204).send();
  });

  return router;
}
