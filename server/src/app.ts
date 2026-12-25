import fs from 'node:fs';
import express, { type Express } from 'express';
import { createConfig, type AppConfig } from './config.js';
import { openDatabase, type DB } from './db/database.js';
import { SeedManager } from './db/seed.js';
import { errorHandler, notFound } from './middleware/error.js';
import { sameSiteWrites } from './middleware/sameSite.js';
import { createAiRouter } from './routes/ai.js';
import { createGooglePhotosRouter } from './routes/googlePhotos.js';
import { createIntakeRouter } from './routes/intake.js';
import { createItemsRouter } from './routes/items.js';
import { createKitsRouter } from './routes/kits.js';
import { createPhotosRouter } from './routes/photos.js';
import { createSectionsRouter } from './routes/sections.js';
import { createSystemRouter } from './routes/system.js';
import { Advisor } from './services/advisor.js';
import { Claude } from './services/claude.js';
import { GooglePhotosService } from './services/googlePhotos.js';
import { IntakeService } from './services/intake.js';
import { ItemService } from './services/items.js';
import { KitService } from './services/kits.js';
import { MediaService } from './services/media.js';
import { SectionService } from './services/sections.js';
import { Studio } from './services/studio.js';
import { WantService } from './services/wants.js';

export interface LifelogAppContext {
  app: Express;
  db: DB;
  config: AppConfig;
  services: {
    media: MediaService;
    sections: SectionService;
    items: ItemService;
    kits: KitService;
    seeder: SeedManager;
    googlePhotos: GooglePhotosService;
    intake: IntakeService;
    wants: WantService;
  };
  ready: Promise<void>;
  close: () => void;
}

export function createApp(overrides: Partial<AppConfig> = {}): LifelogAppContext {
  const config = createConfig(overrides);
  const db = openDatabase(config.dbPath);
  const media = new MediaService(db, config, new Studio(config));
  const sections = new SectionService(db);
  const items = new ItemService(db, media, sections);
  const kits = new KitService(db, items, sections);
  const seeder = new SeedManager(db, config, sections, items, kits, media);
  const googlePhotos = new GooglePhotosService(db, config, media, items);

  const claude = new Claude(db, config);
  const intake = new IntakeService(items, media, sections, claude);
  const wants = new WantService(db);
  const advisor = new Advisor(claude, items, sections, kits, wants);

  const ready = seeder.ensureInitialSeed().then(() => intake.resume());

  const app = express();
  app.disable('x-powered-by');
  app.use(sameSiteWrites);
  app.use(express.json({ limit: '5mb' }));

  // Serve processed photo uploads with long-lived immutable cache headers
  app.use(
    '/uploads',
    express.static(config.uploadsDir, {
      maxAge: '365d',
      immutable: true,
      index: false,
    }),
  );

  // Versioned REST API
  const api = express.Router();
  api.use('/', createSystemRouter(db, sections, items, kits, seeder));
  api.use('/sections', createSectionsRouter(sections));
  api.use('/photos', createPhotosRouter(media, items, config));
  api.use('/', createAiRouter(claude, advisor, wants));
  api.use('/intake', createIntakeRouter(intake, config));
  api.use('/items', createItemsRouter(items, media, intake, config));
  api.use('/kits', createKitsRouter(kits));
  api.use('/integrations/google-photos', createGooglePhotosRouter(googlePhotos, items, media, intake));

  api.use((_req, _res, next) => {
    next(notFound('API endpoint not found'));
  });

  app.use('/api/v1', api);

  // Serve built frontend in production if web/dist exists
  if (fs.existsSync(config.webDistDir)) {
    app.use(express.static(config.webDistDir, { index: false }));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
        next();
        return;
      }
      // With a root, folders like ~/.t3 above it aren't mistaken for hidden files and refused.
      res.sendFile('index.html', { root: config.webDistDir });
    });
  }

  app.use(errorHandler);

  return {
    app,
    db,
    config,
    services: { media, sections, items, kits, seeder, googlePhotos, intake, wants },
    ready,
    close: () => {
      intake.stop();
      db.close();
    },
  };
}
