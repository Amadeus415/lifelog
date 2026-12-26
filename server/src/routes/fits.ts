import { Router } from 'express';
import type { AppConfig } from '../config.ts';
import { badRequest } from '../middleware/error.ts';
import type { FitService } from '../services/fits.ts';
import type { Stylist } from '../services/stylist.ts';
import { CreateFitSchema, UpdateFitSchema } from '../types.ts';
import { photoUpload } from './intake.ts';

export function createFitsRouter(fits: FitService, stylist: Stylist, config: AppConfig): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ fits: fits.list() });
  });

  router.get('/:id', (req, res) => {
    res.json({ fit: fits.getById(req.params.id) });
  });

  router.post('/', photoUpload(config, 1).single('photo'), async (req, res) => {
    if (!req.file) throw badRequest('A photo is required');
    const fields = CreateFitSchema.parse(req.body ?? {});
    res.status(201).json({ fit: await fits.create({ buffer: req.file.buffer, name: req.file.originalname }, fields) });
  });

  router.patch('/:id', (req, res) => {
    res.json({ fit: fits.update(req.params.id, UpdateFitSchema.parse(req.body)) });
  });

  router.post('/:id/feedback', (req, res) => {
    res.status(202).json({ fit: stylist.start(req.params.id) });
  });

  router.delete('/:id', (req, res) => {
    fits.delete(req.params.id);
    res.status(204).send();
  });

  return router;
}
