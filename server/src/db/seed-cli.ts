import { createConfig } from '../config.js';
import { openDatabase } from './database.js';
import { SeedManager } from './seed.js';
import { ItemService } from '../services/items.js';
import { KitService } from '../services/kits.js';
import { MediaService } from '../services/media.js';
import { SectionService } from '../services/sections.js';
import { Studio } from '../services/studio.js';

async function main() {
  const config = createConfig();
  const db = openDatabase(config.dbPath);
  const media = new MediaService(db, config, new Studio(config));
  const sections = new SectionService(db);
  const items = new ItemService(db, media, sections);
  const kits = new KitService(db, items, sections);
  const seeder = new SeedManager(db, config, sections, items, kits, media);

  const result = await seeder.seedDemoCatalogue();
  console.log('Seed complete:', result);
  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
