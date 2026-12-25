import { createConfig } from '../config.ts';
import { openDatabase } from './database.ts';
import { SeedManager } from './seed.ts';
import { ItemService } from '../services/items.ts';
import { KitService } from '../services/kits.ts';
import { MediaService } from '../services/media.ts';
import { SectionService } from '../services/sections.ts';
import { Studio } from '../services/studio.ts';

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
