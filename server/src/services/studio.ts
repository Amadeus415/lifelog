import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type { AppConfig } from '../config.ts';

const run = promisify(execFile);

/** How one photo should be cleaned up. Everything is optional; the default finds the subject itself. */
export interface PhotoEdit {
  /** Where the item is: left, top, right, bottom as fractions of the photo. */
  box?: [number, number, number, number];
  /** The item is being worn, so keep the person in frame around it. */
  worn?: boolean;
  /** Clockwise degrees that stand the item upright. */
  turn?: number;
}

interface Lift {
  width: number;
  height: number;
  lifted: boolean;
  edges: [number, number, number, number];
}

// Every cleaned-up photo sits on the same backdrop, so the catalogue reads as one set.
const WIDTH = 1200;
const HEIGHT = 1600;
const RATIO = WIDTH / HEIGHT;
const BACKDROP = { r: 243, g: 241, b: 237 };
const PADDING = 0.1;
/** Small things may be enlarged a little, but not until they turn to mush. */
const MAX_ENLARGE = 4;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/**
 * Turns a snapshot into a catalogue photo: lifts the item off its background, evens out the light,
 * and centres it on a plain backdrop with a soft shadow. Nothing is redrawn, so it's still your item.
 */
export class Studio {
  private helper: Promise<string | null> | undefined;

  private readonly config: AppConfig;

  constructor(config: AppConfig) {
    this.config = config;
  }

  /** Reads formats the image library can't, such as HEIC from an iPhone. */
  async decode(photo: Buffer): Promise<Buffer | null> {
    return this.withLift(photo, (folder) => fs.promises.readFile(path.join(folder, 'upright.png')));
  }

  /**
   * The cleaned-up photo and where the item was found in it, as fractions.
   * Null when there's no clear subject to lift.
   */
  async clean(photo: Buffer, edit: PhotoEdit = {}): Promise<{ image: Buffer; bounds: [number, number, number, number] } | null> {
    const scene = await cropTo(photo, edit);
    // One thing among many: leave its neighbours out.
    const single = Boolean(edit.box) && !edit.worn;
    return this.withLift(scene, async (folder, lift) => {
      if (!lift.lifted) return null;
      const touching = lift.edges.map((side) => side > 0.08);
      // Cut off on most sides, this is a close-up. Lifting it would only leave ragged edges.
      if (!edit.worn && touching.filter(Boolean).length >= 3) return null;
      // Sides the camera cut off stay flush with the frame. Sides we cropped ourselves don't count.
      const [top, right, bottom, left] = touching.map((side) => side && !single) as [boolean, boolean, boolean, boolean];

      const gains = await exposureGains(photo);
      const lit = await sharp(path.join(folder, 'cutout.png')).ensureAlpha().linear([...gains, 1], [0, 0, 0, 0]).png().toBuffer();
      const { data: subject, info } = await sharp(lit)
        .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 })
        .png()
        .toBuffer({ resolveWithObject: true });

      const [x, y] = [-(info.trimOffsetLeft ?? 0), -(info.trimOffsetTop ?? 0)];
      return {
        image: await arrange(subject, info.width, info.height, { top, right, bottom, left }),
        bounds: [x / lift.width, y / lift.height, (x + info.width) / lift.width, (y + info.height) / lift.height],
      };
    }, single);
  }

  private async withLift<T>(photo: Buffer, use: (folder: string, lift: Lift) => Promise<T>, single = false): Promise<T | null> {
    const helper = await (this.helper ??= this.buildHelper());
    if (!helper) return null;
    const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'lifelog-lift-'));
    try {
      const input = path.join(folder, 'input');
      await fs.promises.writeFile(input, photo);
      const { stdout } = await run(helper, [input, folder, ...(single ? ['single'] : [])], { timeout: 30_000 });
      return await use(folder, JSON.parse(stdout) as Lift);
    } catch {
      return null; // The photo as taken is always a fine answer.
    } finally {
      await fs.promises.rm(folder, { recursive: true, force: true });
    }
  }

  /** Compiles the macOS helper the first time it's needed, and again only when its source changes. */
  private async buildHelper(): Promise<string | null> {
    if (process.platform !== 'darwin') return null;
    const source = path.join(this.config.nativeDir, 'lift.swift');
    try {
      const version = crypto.createHash('sha256').update(await fs.promises.readFile(source)).digest('hex').slice(0, 12);
      const binary = path.join(this.config.binDir, `lift-${version}`);
      if (!fs.existsSync(binary)) {
        await fs.promises.mkdir(this.config.binDir, { recursive: true });
        // Built aside, then moved, so a half-written file is never run.
        const building = `${binary}.${process.pid}.tmp`;
        await run('swiftc', ['-O', source, '-o', building], { timeout: 180_000 });
        await fs.promises.rename(building, binary);
      }
      return binary;
    } catch (err) {
      console.warn('Photos will be kept as taken: the macOS photo helper didn’t build.', err instanceof Error ? err.message : err);
      return null;
    }
  }
}

/** The part of the photo worth looking at, stood upright. */
async function cropTo(photo: Buffer, { box, worn, turn }: PhotoEdit): Promise<Buffer> {
  let image = sharp(photo);
  if (box) {
    const { width, height } = await image.metadata();
    let [left, top, right, bottom] = [box[0] * width, box[1] * height, box[2] * width, box[3] * height];
    // Boxes are a touch tight; a margin keeps cuffs and laces.
    const margin = (worn ? 0.05 : 0.025) * Math.max(right - left, bottom - top);
    [left, top, right, bottom] = [left - margin, top - margin, right + margin, bottom + margin];
    if (worn) {
      // On a person the photo fills the frame, so crop to the frame's own shape.
      const w = Math.max(right - left, (bottom - top) * RATIO);
      const h = Math.max(bottom - top, w / RATIO);
      const [midX, midY] = [(left + right) / 2, (top + bottom) / 2];
      [left, right, top, bottom] = [midX - w / 2, midX + w / 2, midY - h / 2, midY + h / 2];
    }
    left = Math.round(clamp(left, 0, width - 2));
    top = Math.round(clamp(top, 0, height - 2));
    image = image.extract({
      left,
      top,
      width: Math.round(clamp(right - left, 2, width - left)),
      height: Math.round(clamp(bottom - top, 2, height - top)),
    });
    if (turn) image = sharp(await image.png().toBuffer());
  }
  if (turn) image = image.rotate(turn);
  return image.png({ compressionLevel: 2 }).toBuffer();
}

/**
 * How much to brighten each channel. Judged from the whole scene, not the item, so a black jacket on
 * a white bed stays black. Lighting tints are only nudged: the colour has to stay believable.
 */
async function exposureGains(scene: Buffer): Promise<[number, number, number]> {
  const pixels = await sharp(scene).resize(128, 128, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const list: Array<{ light: number; rgb: [number, number, number] }> = [];
  for (let i = 0; i < pixels.length; i += 3) {
    const rgb: [number, number, number] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    list.push({ light: 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2], rgb });
  }
  list.sort((a, b) => b.light - a.light);
  const bright = list[Math.floor(list.length * 0.03)]!.light;
  const gain = clamp(236 / Math.max(bright, 1), 1, 1.35);

  // The brightest near-neutral areas are probably a wall or a sheet: a fair guess at white.
  const whites = list.slice(0, Math.floor(list.length * 0.15)).filter(({ rgb, light }) => light > 90 && Math.max(...rgb) - Math.min(...rgb) < 60);
  if (whites.length < list.length * 0.03) return [gain, gain, gain];
  const mean = [0, 1, 2].map((c) => whites.reduce((sum, { rgb }) => sum + rgb[c]!, 0) / whites.length);
  const grey = (mean[0]! + mean[1]! + mean[2]!) / 3;
  return mean.map((value) => gain * clamp(grey / value, 0.93, 1.07)) as [number, number, number];
}

/** Places the cut-out on the backdrop. Sides the camera cut off stay flush with the frame. */
async function arrange(
  subject: Buffer,
  width: number,
  height: number,
  cut: { top: boolean; right: boolean; bottom: boolean; left: boolean },
): Promise<Buffer> {
  const bleeds = (cut.top && cut.bottom) || (cut.left && cut.right);
  const pad = bleeds ? 0 : PADDING * WIDTH;
  const room = {
    width: WIDTH - (cut.left ? 0 : pad) - (cut.right ? 0 : pad),
    height: HEIGHT - (cut.top ? 0 : pad) - (cut.bottom ? 0 : pad),
  };
  const fit = Math.min(room.width / width, room.height / height);
  const scale = Math.min(
    (cut.top && cut.bottom && HEIGHT / height) || (cut.left && cut.right && WIDTH / width) || fit,
    bleeds ? Infinity : MAX_ENLARGE,
  );
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const place = (low: boolean, high: boolean, size: number, frame: number) =>
    Math.round(low === high ? (frame - size) / 2 : low ? 0 : frame - size);
  const x = place(cut.left, cut.right, w, WIDTH);
  const y = place(cut.top, cut.bottom, h, HEIGHT);

  const layer = await onCanvas(await sharp(subject).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer(), w, h, x, y);
  const layers = [{ input: layer }];
  if (!bleeds && !Object.values(cut).some(Boolean)) {
    // One wide shadow for depth, one tight one so it looks set down rather than floating.
    layers.unshift({ input: await shadow(layer, 26, 26, 0.2) }, { input: await shadow(layer, 6, 7, 0.16) });
  }
  return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: BACKDROP } }).composite(layers).png().toBuffer();
}

/** The same picture on a transparent canvas of the final size, clipped where it runs over. */
async function onCanvas(input: Buffer, w: number, h: number, x: number, y: number): Promise<Buffer> {
  const [left, top] = [Math.max(0, -x), Math.max(0, -y)];
  const visible = await sharp(input)
    .extract({ left, top, width: Math.min(w - left, WIDTH - Math.max(0, x)), height: Math.min(h - top, HEIGHT - Math.max(0, y)) })
    .png()
    .toBuffer();
  return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: visible, left: Math.max(0, x), top: Math.max(0, y) }])
    .png()
    .toBuffer();
}

async function shadow(layer: Buffer, blur: number, drop: number, strength: number): Promise<Buffer> {
  const alpha = await sharp(layer).extractChannel('alpha').toColourspace('b-w').raw().toBuffer();
  const lowered = Buffer.alloc(alpha.length);
  alpha.copy(lowered, drop * WIDTH, 0, alpha.length - drop * WIDTH);
  const raw = { width: WIDTH, height: HEIGHT, channels: 1 as const };
  const soft = await sharp(lowered, { raw }).blur(blur).linear(strength, 0).toColourspace('b-w').raw().toBuffer();
  return sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: { r: 52, g: 44, b: 36 } } })
    .joinChannel(soft, { raw })
    .png()
    .toBuffer();
}
