import type { ItemDTO, ItemStatus, PhotoDTO, Season } from '../types.ts';
import { SEASONS } from '../types.ts';
import { badRequest } from '../middleware/error.ts';
import type { Claude } from './claude.ts';
import type { ItemService } from './items.ts';
import type { Bounds, MediaService } from './media.ts';
import type { SectionService } from './sections.ts';

/** What a new item is called until it has been looked at. */
export const PLACEHOLDER_TITLE = 'New item';
const AT_ONCE = 3;
const MAX_PHOTOS_SHOWN = 4;
const MAX_PER_PHOTO = 24;

/** What can be known about an item, from a photo or from words. */
interface Details {
  title: string;
  brand: string;
  color: string;
  size: string;
  season: Season;
  tags: string[];
  sections: string[];
  notes: string;
}

interface Sighting extends Details {
  box: number[];
  worn: boolean;
  turn: number;
}

const titleFromWords = (said: string) => said.replace(/\s+/g, ' ').slice(0, 140).trim();

/**
 * Takes a photo and does the rest. A new item appears straight away with the photo as taken; in the
 * background the photo is cleaned up and Claude fills in the details. A photo of several things laid
 * out together becomes several items. Work left over from a restart is picked up again.
 */
export class IntakeService {
  private readonly queue: string[] = [];
  private running = 0;
  private idle: Array<() => void> = [];
  private stopped = false;

  private readonly items: ItemService;
  private readonly media: MediaService;
  private readonly sections: SectionService;
  private readonly claude: Claude;

  constructor(items: ItemService, media: MediaService, sections: SectionService, claude: Claude) {
    this.items = items;
    this.media = media;
    this.sections = sections;
    this.claude = claude;
  }

  /** One new item from these photos. */
  async add(photos: Array<{ buffer: Buffer; name: string }>, sectionIds: string[]): Promise<ItemDTO> {
    const saved: PhotoDTO[] = [];
    for (const photo of photos) saved.push(await this.media.saveImageBuffer(photo.buffer, { originalName: photo.name }));
    const item = this.items.create({ title: PLACEHOLDER_TITLE, sectionIds, photoIds: saved.map((p) => p.id) });
    return this.start(item.id);
  }

  /** One new item, or several, from a few words. The words stand in as its title until they've been read. */
  describe(said: string, sectionIds: string[]): ItemDTO {
    return this.start(this.items.create({ title: titleFromWords(said), sectionIds }, { said }).id);
  }

  /** Cleans up and fills in an item in the background. Only blanks are filled; nothing typed is replaced. */
  start(itemId: string): ItemDTO {
    const item = this.items.getById(itemId);
    if (!item.photos.length && !item.said) throw badRequest('Add a photo first');
    this.items.setIntake(itemId, 'working');
    if (!this.queue.includes(itemId)) this.queue.push(itemId);
    this.next();
    return this.items.getById(itemId);
  }

  resume(): void {
    for (const id of this.items.listUnfinished()) this.start(id);
  }

  /** Leaves unfinished items marked, so the next start picks them up. */
  stop(): void {
    this.stopped = true;
    this.queue.length = 0;
  }

  /** Resolves once nothing is left to do. */
  async settled(): Promise<void> {
    if (this.running || this.queue.length) await new Promise<void>((resolve) => this.idle.push(resolve));
  }

  private next(): void {
    while (this.running < AT_ONCE && this.queue.length) {
      const id = this.queue.shift()!;
      this.running += 1;
      void this.process(id)
        .catch((err: unknown) => {
          if (this.stopped) return;
          this.items.setIntake(id, 'failed', err instanceof Error ? err.message : 'Something went wrong. Try again.');
        })
        .finally(() => {
          this.running -= 1;
          this.next();
          if (!this.running && !this.queue.length) this.idle.splice(0).forEach((done) => done());
        });
    }
  }

  private async process(itemId: string): Promise<void> {
    const item = this.items.getById(itemId);
    if (!item.photos.length) {
      const [first, ...others] = await this.read(item.said);
      if (!first) throw badRequest('Claude couldn’t find anything to add in those words.');
      this.fillIn(itemId, first);
      for (const other of others) {
        const { id } = this.items.create({ title: PLACEHOLDER_TITLE, sectionIds: item.sections.map((s) => s.id) }, { said: item.said });
        this.fillIn(id, other);
      }
      this.items.setIntake(itemId, null);
      return;
    }
    // An item that already has a name is only having its blanks filled in: leave its photos be.
    const isNew = item.title === PLACEHOLDER_TITLE;

    const bounds = new Map<string, Bounds | null>();
    if (isNew) {
      for (const photo of item.photos) {
        if (photo.look !== 'clean') bounds.set(photo.id, await this.media.cleanUp(photo.id));
      }
    }

    const alone = item.photos.length === 1;
    const seen = await this.look(item, isNew && alone);
    const [first, ...others] = seen;
    if (!first) throw badRequest('Claude couldn’t see an item in this photo.');
    this.fillIn(itemId, first);

    if (isNew && alone) {
      const photo = item.photos[0]!;
      // Cut the others out before this photo is cropped to its own item.
      for (const other of others) await this.addFrom(photo.id, other, item);
      const lifted = bounds.get(photo.id);
      const box = readBox(first.box);
      // Something else was lifted along with it, or nothing was: say where to look and try again.
      const crowded = others.length > 0 || !lifted || (box && area(lifted) > area(box) * 1.5);
      const edit = { ...(box && (first.worn || crowded) && { box }), ...(first.worn && { worn: true }), ...(first.turn && { turn: first.turn }) };
      if (Object.keys(edit).length) await this.media.cleanUp(photo.id, edit);
    }
    this.items.setIntake(itemId, null);
  }

  private async look(item: ItemDTO, maySplit: boolean): Promise<Sighting[]> {
    const shown = await Promise.all(item.photos.slice(0, MAX_PHOTOS_SHOWN).map((p) => this.media.forClaude(p.id)));
    const { width, height } = shown[0]!;

    const system = `You catalogue one person's clothes and gear from their photos.

${
  maySplit
    ? `Return each thing they are cataloguing. Usually that is one. Return several only when separate things are plainly laid out together, such as shirts side by side or a spread of camping gear; then skip packaging and anything too hidden to recognise. A pair of shoes is one thing. Furniture, floors and hangers are not things. When clothes are being worn, return only the one garment the photo is about.`
    : 'All the photos show the same thing. Return exactly one. Use labels and close-ups for brand and size.'
}

title: what it is, in 2 to 5 words, the way a shop would name it. Leave out the brand. Include the model name only if you can read it or are sure of it. Add the color only when nothing else sets it apart.
brand: only when a logo, label or unmistakable design shows it, otherwise "".
color: one or two plain words, starting with a capital. size: only if a label shows it, otherwise "".
season: "all-season" unless it only makes sense in one.
${this.filing()}
notes: one short sentence on material, features or wear worth remembering that the other fields don't say. Only what you can see. "" if nothing.
box: [left, top, right, bottom] in absolute pixels of the first photo, around all of the item.
worn: true if someone is wearing it in the first photo.
turn: degrees clockwise the first photo must be turned for the item to stand the right way up. 0 if it already does, or if unsure.`;

    const { items } = await this.claude.askFor<{ items: Sighting[] }>(SCHEMA, {
      system,
      effort: 'low',
      content: [
        ...shown.map((photo) => ({
          type: 'image' as const,
          source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: photo.jpeg.toString('base64') },
        })),
        { type: 'text', text: `The first photo is ${width} by ${height} pixels.${item.said && ` They described it as: ${item.said}`}` },
      ],
    });
    return items.slice(0, maySplit ? MAX_PER_PHOTO : 1).map((seen) => ({
      ...seen,
      box: [seen.box[0]! / width, seen.box[1]! / height, seen.box[2]! / width, seen.box[3]! / height],
    }));
  }

  /** Works out what someone means by a few typed or spoken words. */
  private async read(said: string): Promise<Details[]> {
    const system = `Someone is adding things they own to their catalogue of clothes and gear by typing or dictating. Turn their words into items.

Return one item for each different thing. Several of the same thing are one item, with how many in notes. Usually there is one. If the words name nothing to own, return none.
The words may be misheard or misspelled: correct brand names and terms when it is clear what they mean, such as "aritizia" to "Aritzia".
Record only what they say. Leave anything they don't mention as "", and never add a brand, size, color, material, cut or neckline they didn't say, in the title or tags either.

title: what it is, in 1 to 5 words, using theirs. Leave out the brand, size and color, but keep a model name.
brand: as the brand writes it. color: one or two plain words, starting with a capital.
size: the usual short form, such as "M" for medium or "32x32".
season: "all-season" unless they say, or it only makes sense in one.
${this.filing()}
notes: anything else they said that the other fields don't hold, such as men's or women's, condition or where it's from, as a short phrase. "" if nothing.`;
    const { items } = await this.claude.askFor<{ items: Details[] }>(WORDS_SCHEMA, {
      system,
      effort: 'low',
      content: [{ type: 'text', text: said }],
    });
    return items.slice(0, MAX_PER_PHOTO);
  }

  /** How to tag and file things so they sit with what's already there. */
  private filing(): string {
    const tags = this.items.listAllTags().slice(0, 80).map((t) => t.name);
    const sections = this.sections.list().map((s) => `${s.slug} (${s.name}${s.description && `: ${s.description}`})`);
    return `tags: 3 to 6, lowercase, hyphenated. Cover its type, material and use, as far as they are known. Reuse these existing tags where they fit: ${tags.join(', ') || 'none yet'}.
sections: slugs of every section it truly belongs in, from: ${sections.join('; ')}.`;
  }

  private fillIn(itemId: string, seen: Details): void {
    const now = this.items.getById(itemId);
    const sectionIds = this.sections.resolveSectionIds(seen.sections);
    this.items.update(itemId, {
      ...((now.title === PLACEHOLDER_TITLE || (now.said && now.title === titleFromWords(now.said))) && seen.title.trim() && { title: seen.title.trim().slice(0, 140) }),
      brand: now.brand || seen.brand.trim().slice(0, 100),
      color: now.color || seen.color.trim().slice(0, 60),
      size: now.size || seen.size.trim().slice(0, 40),
      notes: now.notes || seen.notes.trim().slice(0, 1000),
      season: now.season === 'all-season' ? seen.season : now.season,
      tags: [...now.tags, ...seen.tags.map((t) => t.trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40))].slice(0, 30),
      sectionIds: [...now.sections.map((s) => s.id), ...sectionIds],
    });
  }

  /** Another item from the same photo, with its own crop. */
  private async addFrom(photoId: string, seen: Sighting, source: { sections: Array<{ id: string }>; status: ItemStatus }): Promise<void> {
    const box = readBox(seen.box);
    if (!box) return;
    const photo = await this.media.cutFrom(photoId, box);
    // The crop is already tight, so anything running off its edge belongs to a neighbour.
    await this.media.cleanUp(photo.id, { box: [0, 0, 1, 1], ...(seen.turn && { turn: seen.turn }) });
    const item = this.items.create({
      title: PLACEHOLDER_TITLE,
      sectionIds: source.sections.map((s) => s.id),
      photoIds: [photo.id],
    });
    this.fillIn(item.id, seen);
  }
}

const area = ([left, top, right, bottom]: Bounds) => (right - left) * (bottom - top);

function readBox(box: number[]): Bounds | null {
  const [left, top, right, bottom] = box.map((n) => Math.min(1, Math.max(0, n))) as Bounds;
  return right - left > 0.01 && bottom - top > 0.01 ? [left, top, right, bottom] : null;
}

const text = { type: 'string' };
const DETAILS = {
  title: text,
  brand: text,
  color: text,
  size: text,
  season: { enum: SEASONS },
  tags: { type: 'array', items: text },
  sections: { type: 'array', items: text },
  notes: text,
};
const listOf = (properties: object) => ({
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: { type: 'array', items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } },
  },
});
const WORDS_SCHEMA = listOf(DETAILS);
const SCHEMA = listOf({
  ...DETAILS,
  box: { type: 'array', items: { type: 'integer' }, minItems: 4, maxItems: 4 },
  worn: { type: 'boolean' },
  turn: { enum: [0, 90, 180, 270] },
});
