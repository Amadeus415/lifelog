import { Router } from 'express';
import type { SectionService } from '../services/sections.ts';
import {
  CreateSectionSchema,
  ReorderSectionsSchema,
  UpdateSectionSchema,
} from '../types.ts';

export function createSectionsRouter(sections: SectionService): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ sections: sections.list() });
  });

  router.put('/reorder', (req, res) => {
    const parsed = ReorderSectionsSchema.parse(req.body);
    const updated = sections.reorder(parsed.sectionIds);
    res.json({ sections: updated });
  });

  router.get('/:id', (req, res) => {
    res.json({ section: sections.getByIdOrSlug(req.params.id) });
  });

  router.post('/', (req, res) => {
    const parsed = CreateSectionSchema.parse(req.body);
    const section = sections.create(parsed);
    res.status(201).json({ section });
  });

  router.patch('/:id', (req, res) => {
    const parsed = UpdateSectionSchema.parse(req.body);
    const section = sections.update(req.params.id, parsed);
    res.json({ section });
  });

  router.delete('/:id', (req, res) => {
    sections.delete(req.params.id);
    res.status(204).send();
  });

  return router;
}
