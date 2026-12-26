import { Router } from 'express';
import multer from 'multer';
import type { AppConfig } from '../config.ts';
import { badRequest } from '../middleware/error.ts';
import type { IntakeService } from '../services/intake.ts';
import { DescribeSchema } from '../types.ts';

/** Some browsers don't know HEIC and send it without a type. */
const looksLikeAPhoto = (file: Express.Multer.File) => file.mimetype.startsWith('image/') || /\.hei[cf]$/i.test(file.originalname);

export const photoUpload = (config: AppConfig, files: number) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes, files },
    fileFilter: (_req, file, cb) => {
      if (looksLikeAPhoto(file)) cb(null, true);
      else cb(badRequest(`File '${file.originalname}' is not an image`));
    },
  });

/** Send photos of one item; it's cleaned up, tagged and filed in the background. */
export function createIntakeRouter(intake: IntakeService, config: AppConfig): Router {
  const router = Router();

  router.post('/', photoUpload(config, 12).array('photos', 12), async (req, res) => {
    const files = (req.files ?? []) as Express.Multer.File[];
    if (!files.length) throw badRequest('At least one photo is required');
    const sectionIds = String(req.body?.sectionIds ?? '').split(',').filter(Boolean);
    const item = await intake.add(files.map((f) => ({ buffer: f.buffer, name: f.originalname })), sectionIds);
    res.status(202).json({ item });
  });

  // The same from typed or dictated words, such as "navy sweatpants, medium"
  router.post('/words', (req, res) => {
    const { text, sectionIds } = DescribeSchema.parse(req.body);
    res.status(202).json({ item: intake.describe(text, sectionIds) });
  });

  return router;
}
