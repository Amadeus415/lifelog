import { FIT_VERDICTS, type FitDTO, type FitFeedback, type FitVerdict } from '../types.ts';
import type { Claude } from './claude.ts';
import type { PersonalContext } from './context.ts';
import type { FitService } from './fits.ts';
import type { MediaService } from './media.ts';

interface Opinion {
  summary: string;
  pieces: Array<{ name: string; item: string; fit: FitVerdict; note: string }>;
  tips: string[];
  gaps: Array<{ name: string; why: string }>;
}

/** Looks at a photo of someone in their clothes and says how they fit. Only when asked: until then a fit stays on this computer. */
export class Stylist {
  private readonly running = new Map<string, Promise<void>>();
  private stopped = false;

  private readonly claude: Claude;
  private readonly context: PersonalContext;
  private readonly fits: FitService;
  private readonly media: MediaService;

  constructor(claude: Claude, context: PersonalContext, fits: FitService, media: MediaService) {
    this.claude = claude;
    this.context = context;
    this.fits = fits;
    this.media = media;
  }

  /** Answers at once; the feedback appears on the fit when it's ready. */
  start(id: string): FitDTO {
    this.fits.getById(id);
    if (!this.running.has(id)) {
      this.fits.setFeedbackState(id, 'working');
      const work = this.look(id)
        .catch((err: unknown) => {
          if (this.stopped) return;
          this.fits.setFeedbackState(id, 'failed', err instanceof Error ? err.message : 'Something went wrong. Try again.');
        })
        .finally(() => this.running.delete(id));
      this.running.set(id, work);
    }
    return this.fits.getById(id);
  }

  /** Picks up what a restart interrupted. */
  resume(): void {
    for (const fit of this.fits.list()) if (fit.feedbackState === 'working') this.start(fit.id);
  }

  stop(): void {
    this.stopped = true;
  }

  /** Resolves once nothing is left to do. */
  async settled(): Promise<void> {
    await Promise.all(this.running.values());
  }

  private async look(id: string): Promise<void> {
    const fit = this.fits.getById(id);
    const { text, idOf, refOf } = this.context.describe();
    const photo = await this.media.forClaude(fit.photo.id);
    const picked = fit.itemIds.flatMap((itemId) => refOf.get(itemId) ?? []);

    const opinion = await this.claude.askFor<Opinion>(SCHEMA, {
      effort: 'medium',
      system: `You are a tailor and stylist with a good eye, helping one person see how their clothes fit. They send a photo of themselves wearing an outfit.

${text}

How to judge:
- Look at where seams and edges land: shoulders, chest, sleeves, waist, seat, hem and trouser break. Look for pulling, bunching and extra cloth.
- Judge against how they say they like clothes to sit. A deliberately relaxed cut isn't a mistake.
- Talk about the clothes, never about their body, weight, age or looks. If something doesn't work, the garment is wrong, not the person.
- Be honest and specific. Say plainly when something doesn't fit, and when it does.
- A mirror, angle or pose can hide the fit. Say "unclear" rather than guess.
- If several people are in the photo, judge the one it is about. If nobody is wearing anything you can judge, return no pieces and say so in the summary.

summary: two or three plain sentences. Start with whether the outfit works. If their note asks something, answer it here.
pieces: each garment, shoe or accessory that can be seen, most prominent first.
  name: two to four words.
  item: its reference, such as "i3", only if you are confident it is that exact thing they own. Otherwise "".
  fit: how it sits. note: one sentence on what shows that, and what to change if anything.
tips: up to three things to try, best first. Prefer adjusting what they wear (cuff, tuck, tailor, size) or swapping in something they own, by name.
gaps: something to get, only if it would clearly improve this outfit and they don't own it or have it on their list. Usually none, at most two. Name the type, cut and size to look for, not a product. why: one sentence.

Write no references like i3 anywhere except in item.`,
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: photo.jpeg.toString('base64') } },
        {
          type: 'text',
          text: [
            `Worn on ${fit.wornOn}.`,
            picked.length && `They say they are wearing ${picked.join(', ')}.`,
            fit.note ? `Their note: ${fit.note}` : 'How does this fit?',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ],
    });

    const feedback: FitFeedback = {
      summary: opinion.summary,
      pieces: opinion.pieces.map(({ item, ...piece }) => ({ ...piece, itemId: idOf.get(item) ?? null })),
      tips: opinion.tips.slice(0, 3),
      gaps: opinion.gaps.slice(0, 2),
    };
    this.fits.saveFeedback(id, feedback);
  }
}

const text = { type: 'string' };
const listOf = (properties: Record<string, object>) => ({
  type: 'array',
  items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties },
});
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'pieces', 'tips', 'gaps'],
  properties: {
    summary: text,
    pieces: listOf({ name: text, item: text, fit: { enum: FIT_VERDICTS }, note: text }),
    tips: { type: 'array', items: text },
    gaps: listOf({ name: text, why: text }),
  },
};
