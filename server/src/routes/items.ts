import { Router } from 'express';
import multer from 'multer';
import type { AppConfig } from '../config.ts';
import { badRequest } from '../middleware/error.ts';
import type { IntakeService } from '../services/intake.ts';
import type { ItemService } from '../services/items.ts';
import type { MediaService } from '../services/media.ts';
import {
  BulkItemsSchema,
  CreateItemSchema,
  ITEM_SORTS,
  UpdateItemSchema,
  type ItemSort,
} from '../types.ts';

function parseCsvParam(value: unknown): string[] {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.flatMap((v) => parseCsvParam(v));
  }
  return [];
}

function parseJsonOrCsvArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    } catch {
      // fall back to CSV
    }
  }
  return trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function createItemsRouter(
  items: ItemService,
  media: MediaService,
  intake: IntakeService,
  config: AppConfig,
): Router {
  const router = Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes,
      files: 12,
    },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith('image/') || /\.hei[cf]$/i.test(file.originalname)) {
        cb(null, true);
      } else {
        cb(badRequest(`File '${file.originalname}' is not an image`));
      }
    },
  });

  router.get('/', (req, res) => {
    const sections = parseCsvParam(req.query.section ?? req.query.sections);
    const tags = parseCsvParam(req.query.tag ?? req.query.tags);
    const sectionMatch = req.query.sectionMatch === 'all' ? 'all' : 'any';
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const season = typeof req.query.season === 'string' ? req.query.season : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const brand = typeof req.query.brand === 'string' ? req.query.brand : undefined;
    const color = typeof req.query.color === 'string' ? req.query.color : undefined;

    let favorite: boolean | undefined;
    if (req.query.favorite === 'true' || req.query.favorite === '1') favorite = true;
    else if (req.query.favorite === 'false' || req.query.favorite === '0') favorite = false;

    const rawSort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
    const sort: ItemSort = (ITEM_SORTS as readonly string[]).includes(rawSort)
      ? (rawSort as ItemSort)
      : 'newest';

    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const offset = req.query.offset ? Number(req.query.offset) : undefined;

    const result = items.list({
      sections,
      sectionMatch,
      q,
      tags,
      season,
      status,
      brand,
      color,
      favorite,
      sort,
      limit: Number.isFinite(limit) ? limit : undefined,
      offset: Number.isFinite(offset) ? offset : undefined,
    });

    res.json(result);
  });

  router.post('/bulk', (req, res) => {
    const parsed = BulkItemsSchema.parse(req.body);
    const result = items.bulkAction(parsed);
    res.json(result);
  });

  router.get('/:id', (req, res) => {
    res.json({ item: items.getById(req.params.id) });
  });

  // Supports both application/json (with pre-uploaded photoIds) AND multipart/form-data (uploading photo + creating item in 1 call)
  router.post(
    '/',
    (req, res, next) => {
      if (req.is('multipart/form-data')) {
        upload.fields([
          { name: 'photos', maxCount: 12 },
          { name: 'photo', maxCount: 1 },
        ])(req, res, next);
      } else {
        next();
      }
    },
    async (req, res, next) => {
      try {
        let body: Record<string, unknown> = req.body ?? {};
        const uploadedPhotoIds: string[] = [];

        if (req.is('multipart/form-data')) {
          const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
          const files = [...(filesMap.photo ?? []), ...(filesMap.photos ?? [])];
          for (const file of files) {
            const saved = await media.saveImageBuffer(file.buffer, {
              originalName: file.originalname,
            });
            uploadedPhotoIds.push(saved.id);
          }

          const rawWeight = body.weightGrams;
          const parsedWeight =
            rawWeight === undefined || rawWeight === '' || rawWeight === null
              ? null
              : Number(rawWeight);

          body = {
            ...body,
            weightGrams: Number.isFinite(parsedWeight) ? parsedWeight : null,
            favorite: body.favorite === 'true' || body.favorite === true || body.favorite === '1',
            tags: parseJsonOrCsvArray(body.tags),
            sectionIds: parseJsonOrCsvArray(body.sectionIds),
            photoIds: [...parseJsonOrCsvArray(body.photoIds), ...uploadedPhotoIds],
          };
        }

        const parsed = CreateItemSchema.parse(body);
        const item = items.create(parsed);
        res.status(201).json({ item });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch('/:id', (req, res) => {
    const parsed = UpdateItemSchema.parse(req.body);
    const item = items.update(req.params.id, parsed);
    res.json({ item });
  });

  // Look at the item's photos again and fill in whatever is still blank, in the background
  router.post('/:id/fill-in', (req, res) => {
    res.status(202).json({ item: intake.start(req.params.id) });
  });

  // Attach additional photos to an existing item directly
  router.post(
    '/:id/photos',
    upload.fields([
      { name: 'photos', maxCount: 12 },
      { name: 'photo', maxCount: 1 },
    ]),
    async (req, res, next) => {
      try {
        const itemId = String(req.params.id);
        items.getById(itemId); // ensure exists
        const filesMap = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
        const files = [...(filesMap.photo ?? []), ...(filesMap.photos ?? [])];

        if (files.length === 0) {
          throw badRequest('At least one image file is required');
        }

        const saved = [];
        for (const file of files) {
          const photo = await media.saveImageBuffer(file.buffer, { originalName: file.originalname, itemId });
          await media.cleanUp(photo.id);
          saved.push(media.getById(photo.id));
        }

        res.status(201).json({
          photos: saved,
          item: items.getById(itemId),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/:id', (req, res) => {
    items.delete(req.params.id);
    res.status(204).send();
  });

  return router;
}
