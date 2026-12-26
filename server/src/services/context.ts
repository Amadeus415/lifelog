import type { DB } from '../db/database.ts';
import type { FitService } from './fits.ts';
import type { ItemService } from './items.ts';
import type { KitService } from './kits.ts';
import type { WantService } from './wants.ts';

/** Enough to show what suits someone without filling the prompt with last year's photos. */
const RECENT_FITS = 20;

/** Everything Claude is told about someone before it advises them: who they are, what they own, and what has fitted. */
export class PersonalContext {
  private readonly db: DB;
  private readonly items: ItemService;
  private readonly kits: KitService;
  private readonly wants: WantService;
  private readonly fits: FitService;

  constructor(db: DB, items: ItemService, kits: KitService, wants: WantService, fits: FitService) {
    this.db = db;
    this.items = items;
    this.kits = kits;
    this.wants = wants;
    this.fits = fits;
  }

  /** Their own words: height, sizes, how they like clothes to sit. */
  get about(): string {
    const row = this.db.prepare("SELECT value FROM app_meta WHERE key = 'about'").get() as { value: string } | undefined;
    return row?.value ?? '';
  }

  setAbout(about: string): void {
    this.db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('about', ?)").run(about);
  }

  /** Items get short references, which keep the prompt small. `idOf` and `refOf` turn them back and forth. */
  describe(): { text: string; idOf: Map<string, string>; refOf: Map<string, string> } {
    const items = this.items.list().items.filter((i) => i.intake !== 'working');
    const refOf = new Map(items.map((item, i) => [item.id, `i${i + 1}`]));
    const line = (parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' | ');

    const owned = items.map((item) =>
      line([
        refOf.get(item.id),
        item.title,
        item.brand,
        item.color,
        item.size && `size ${item.size}`,
        item.season !== 'all-season' && item.season,
        item.weightGrams !== null && `${item.weightGrams} g`,
        item.status !== 'active' && `currently ${item.status}`,
        item.sections.length > 0 && `in ${item.sections.map((s) => s.name).join(', ')}`,
        item.tags.join(' '),
        item.notes.slice(0, 200),
      ]),
    );
    const kits = this.kits.listFull().map((kit) => {
      return line([kit.name, kit.type, (kit.items ?? []).map((e) => refOf.get(e.item.id) ?? e.item.title).join(' ')]);
    });
    const wants = this.wants.list().map((w) => w.name);
    const worn = this.fits
      .list()
      .filter((fit) => fit.note || fit.feedback || fit.itemIds.length)
      .slice(0, RECENT_FITS)
      .map((fit) =>
        line([
          fit.wornOn,
          fit.itemIds.flatMap((id) => refOf.get(id) ?? []).join(' '),
          fit.note && `they said: ${fit.note.replace(/\s+/g, ' ').slice(0, 300)}`,
          fit.feedback && `feedback: ${fit.feedback.pieces.map((p) => `${p.name} ${p.fit.replace('-', ' ')}, ${p.note}`).join(' ')}`,
        ]),
      );

    const text = `About them, in their own words:
${this.about || '(nothing yet)'}

What they own, one per line, starting with its reference:
${owned.join('\n') || '(nothing catalogued yet)'}

Outfits and kits they have saved:
${kits.join('\n') || '(none)'}

What they have worn lately, and how it fitted, newest first:
${worn.join('\n') || '(nothing logged yet)'}

Already on their list to get:
${wants.join('\n') || '(nothing)'}`;

    return { text, refOf, idOf: new Map([...refOf].map(([id, ref]) => [ref, id])) };
  }
}
