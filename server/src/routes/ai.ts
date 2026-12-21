import { Router } from 'express';
import { z } from 'zod';
import type { Claude } from '../services/claude.js';

const SettingsSchema = z.object({ enabled: z.boolean() });

export function createAiRouter(claude: Claude): Router {
  const router = Router();

  router.get('/ai', async (_req, res) => {
    res.json(await claude.status());
  });

  router.put('/ai', async (req, res) => {
    claude.setEnabled(SettingsSchema.parse(req.body).enabled);
    res.json(await claude.status());
  });

  return router;
}
