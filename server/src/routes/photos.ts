import { Router } from 'express';
import multer from 'multer';
import type { AppConfig } from '../config.ts';
import { badRequest } from '../middleware/error.ts';
import type { ItemService } from '../services/items.ts';
import type { MediaService } from '../services/media.ts';
import { UpdatePhotoSchema } from '../types.ts';

export function createPhotosRouter(
  media: MediaService,
  items: ItemService,
  config: AppConfig,
): Router {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes,
      files: 20,
    },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith('image/')) {
        cb(null, true);
      } else {
        cb(badRequest(`File '${file.originalname}' is not an image`));
      }
    },
  });

  // Upload one or more photos via multipart field "photos" or "photo"
  router.post(
    '/',
    upload.fields([
      { name: 'photos', maxCount: 20 },
      { name: 'photo', maxCount: 1 },
    ]),
    async (req, res, next) => {
      try {
        const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
        const files = [...(filesMap.photo ?? []), ...(filesMap.photos ?? [])];

        if (files.length === 0) {
          throw badRequest('At least one image file is required in "photo" or "photos" field');
        }

        const itemId = typeof req.body?.itemId === 'string' && req.body.itemId.trim() ? req.body.itemId.trim() : null;
        if (itemId) {
          // Verify item exists before saving files
          items.getById(itemId);
        }

        const saved = [];
        for (const file of files) {
          const photo = await media.saveImageBuffer(file.buffer, {
            originalName: file.originalname,
            itemId,
          });
          saved.push(photo);
        }

        res.status(201).json({
          photos: saved,
          photo: saved[0] ?? null,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/unattached', (_req, res) => {
    res.json({ photos: media.listUnattached() });
  });

  router.get('/:id', (req, res) => {
    res.json({ photo: media.getById(req.params.id) });
  });

  // Switch between the cleaned-up photo and the photo as taken, or turn it
  router.patch('/:id', async (req, res) => {
    res.json({ photo: await media.restyle(req.params.id, UpdatePhotoSchema.parse(req.body)) });
  });

  router.delete('/:id', (req, res) => {
    media.deletePhoto(req.params.id);
    res.status(204).send();
  });

  return router;
}
