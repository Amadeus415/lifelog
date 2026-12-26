import { Router } from 'express';
import { z } from 'zod';
import type { Advisor } from '../services/advisor.ts';
import type { Claude } from '../services/claude.ts';
import type { PersonalContext } from '../services/context.ts';
import type { WantService } from '../services/wants.ts';
import { AboutSchema, AskSchema, CreateWantSchema } from '../types.ts';

const SettingsSchema = z.object({ enabled: z.boolean() });

export function createAiRouter(claude: Claude, advisor: Advisor, context: PersonalContext, wants: WantService): Router {
  const router = Router();

  router.get('/ai', async (_req, res) => {
    res.json(await claude.status());
  });

  router.put('/ai', async (req, res) => {
    claude.setEnabled(SettingsSchema.parse(req.body).enabled);
    res.json(await claude.status());
  });

  // Answers arrive as one JSON object per line, each sent as soon as it's written.
  router.post('/ask', async (req, res) => {
    const { messages } = AskSchema.parse(req.body);
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    res.type('application/x-ndjson');
    const send = (line: object) => res.write(`${JSON.stringify(line)}\n`);
    try {
      await advisor.answer(messages, send, stop.signal);
    } catch (err) {
      if (stop.signal.aborted) return;
      send({ type: 'error', message: err instanceof Error ? err.message : 'Something went wrong. Try again.' });
    }
    res.end();
  });

  // What someone wants Claude to know about them, in their own words.
  router.get('/about', (_req, res) => {
    res.json({ about: context.about });
  });

  router.put('/about', (req, res) => {
    context.setAbout(AboutSchema.parse(req.body).about);
    res.json({ about: context.about });
  });

  router.get('/wants', (_req, res) => {
    res.json({ wants: wants.list() });
  });

  router.post('/wants', (req, res) => {
    res.status(201).json({ want: wants.create(CreateWantSchema.parse(req.body)) });
  });

  router.delete('/wants/:id', (req, res) => {
    wants.delete(req.params.id);
    res.status(204).send();
  });

  return router;
}
