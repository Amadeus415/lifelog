import fs from 'node:fs';
import express, { type Express } from 'express';
import { createConfig, type AppConfig } from './config.ts';
import { openDatabase, type DB } from './db/database.ts';
import { SeedManager } from './db/seed.ts';
import { errorHandler, notFound } from './middleware/error.ts';
import { sameSiteWrites } from './middleware/sameSite.ts';
import { createWebApp } from './middleware/webApp.ts';
import { createAiRouter } from './routes/ai.ts';
import { createCatalogueRouter } from './routes/catalogue.ts';
import { createFitsRouter } from './routes/fits.ts';
import { createGooglePhotosRouter } from './routes/googlePhotos.ts';
import { createIntakeRouter } from './routes/intake.ts';
import { createItemsRouter } from './routes/items.ts';
import { createKitsRouter } from './routes/kits.ts';
import { createPhotosRouter } from './routes/photos.ts';
import { createSectionsRouter } from './routes/sections.ts';
import { createSystemRouter } from './routes/system.ts';
import { Advisor } from './services/advisor.ts';
import { Claude } from './services/claude.ts';
import { PersonalContext } from './services/context.ts';
import { FitService } from './services/fits.ts';
import { GooglePhotosService } from './services/googlePhotos.ts';
import { IntakeService } from './services/intake.ts';
import { ItemService } from './services/items.ts';
import { KitService } from './services/kits.ts';
import { MediaService } from './services/media.ts';
import { SectionService } from './services/sections.ts';
import { Studio } from './services/studio.ts';
import { Stylist } from './services/stylist.ts';
import { WantService } from './services/wants.ts';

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
    fits: FitService;
    stylist: Stylist;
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
  const fits = new FitService(db, media);
  const context = new PersonalContext(db, items, kits, wants, fits);
  const advisor = new Advisor(claude, context, sections);
  const stylist = new Stylist(claude, context, fits, media);

  const ready = seeder.ensureInitialSeed().then(() => {
    intake.resume();
    stylist.resume();
  });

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
  api.use('/', createSystemRouter(db, sections, items, kits, fits, context, seeder));
  api.use('/catalogue', createCatalogueRouter(db, items, sections, kits, wants, fits, context));
  api.use('/sections', createSectionsRouter(sections));
  api.use('/photos', createPhotosRouter(media, items, config));
  api.use('/', createAiRouter(claude, advisor, context, wants));
  api.use('/intake', createIntakeRouter(intake, config));
  api.use('/items', createItemsRouter(items, media, intake, config));
  api.use('/kits', createKitsRouter(kits));
  api.use('/fits', createFitsRouter(fits, stylist, config));
  api.use('/integrations/google-photos', createGooglePhotosRouter(googlePhotos, items, media, intake));

  api.use((_req, _res, next) => {
    next(notFound('API endpoint not found'));
  });

  app.use('/api/v1', api);

  // Serve built frontend in production if web/dist exists
  if (fs.existsSync(config.webDistDir)) {
    app.use(createWebApp(config.webDistDir));
  }

  app.use(errorHandler);

  return {
    app,
    db,
    config,
    services: { media, sections, items, kits, seeder, googlePhotos, intake, wants, fits, stylist },
    ready,
    close: () => {
      intake.stop();
      stylist.stop();
      db.close();
    },
  };
}
