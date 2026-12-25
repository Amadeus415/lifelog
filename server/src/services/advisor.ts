import { z } from 'zod';
import type { Claude } from './claude.ts';
import type { ItemService } from './items.ts';
import type { KitService } from './kits.ts';
import type { SectionService } from './sections.ts';
import type { WantService } from './wants.ts';

const Priority = z.enum(['essential', 'useful', 'nice']);

/** One piece of an answer. Claude writes one per line, so each can be shown as soon as it's done. */
const Block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1) }),
  z.object({ type: z.literal('items'), title: z.string().default(''), items: z.array(z.string()) }),
  z.object({
    type: z.literal('outfit'),
    kind: z.enum(['outfit', 'kit']).default('outfit'),
    name: z.string().min(1),
    items: z.array(z.string()),
    why: z.string().default(''),
  }),
  z.object({ type: z.literal('gap'), name: z.string().min(1), why: z.string().default(''), priority: Priority.default('useful') }),
  z.object({ type: z.literal('next'), questions: z.array(z.string()).max(4) }),
]);
export type AnswerBlock = z.infer<typeof Block>;

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

/** Answers questions about what someone owns, what goes together, and what's missing. */
export class Advisor {
  private readonly claude: Claude;
  private readonly items: ItemService;
  private readonly sections: SectionService;
  private readonly kits: KitService;
  private readonly wants: WantService;

  constructor(claude: Claude, items: ItemService, sections: SectionService, kits: KitService, wants: WantService) {
    this.claude = claude;
    this.items = items;
    this.sections = sections;
    this.kits = kits;
    this.wants = wants;
  }

  async answer(messages: ChatMessage[], onBlock: (block: AnswerBlock) => void, signal: AbortSignal): Promise<void> {
    const { system, idOf } = this.brief();
    const earlier = messages.slice(0, -1).map((m) => `${m.role === 'user' ? 'They asked' : 'You answered'}: ${m.text}`);
    const question = messages.at(-1)!.text;
    const prompt = earlier.length ? `Earlier in this conversation:\n${earlier.join('\n\n')}\n\nThey now ask: ${question}` : question;

    const read = (line: string) => {
      const clean = line.trim();
      if (!clean || clean.startsWith('```')) return;
      const block = parseBlock(clean);
      if (!block) return;
      if ('items' in block) {
        // Short references keep the prompt small; anything that isn't a real item is dropped.
        block.items = [...new Set(block.items.flatMap((ref) => idOf.get(ref) ?? []))];
        if (!block.items.length) return;
      }
      onBlock(block);
    };

    let pending = '';
    await this.claude.stream({
      system,
      content: [{ type: 'text', text: prompt }],
      effort: 'medium',
      signal,
      onText: (text) => {
        const lines = (pending + text).split('\n');
        pending = lines.pop()!;
        lines.forEach(read);
      },
    });
    read(pending);
  }

  private brief(): { system: string; idOf: Map<string, string> } {
    const items = this.items.list({ status: 'all' }).items.filter((i) => i.status !== 'archived' && i.intake !== 'working');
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
    const kits = this.kits.list().map((kit) => {
      const members = this.kits.getById(kit.id).items ?? [];
      return line([kit.name, kit.type, members.map((e) => refOf.get(e.item.id) ?? e.item.title).join(' ')]);
    });
    const wants = this.wants.list().map((w) => w.name);
    const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    const system = `You help one person get the most from the clothes and gear they own, and work out what they are really missing. Today is ${today}.

What they own, one per line, starting with its reference:
${owned.join('\n') || '(nothing catalogued yet)'}

Outfits and kits they have saved:
${kits.join('\n') || '(none)'}

Already on their list to get:
${wants.join('\n') || '(nothing)'}

Sections they use: ${this.sections.list().map((s) => s.name).join(', ')}.

How to advise:
- Start from what they own. Say when something they have already does the job.
- Be honest and sparing about gaps. Name the few that matter, most important first, and say what goes wrong without each. Don't suggest buying what they own or already have on their list.
- The catalogue may be incomplete. If something basic is absent, such as socks or underwear, treat it as probably not photographed yet rather than missing.
- Describe what to look for (type, warmth, weight, material), not a particular product or price.
- If the answer turns on something you don't know, such as temperature or trip length, state your assumption and carry on.

Answer in at most 8 lines. Each line is one JSON object on its own, with no other text and no code fences:
{"type":"text","text":"One to three plain sentences. No markdown. Never mention references like i3 here; use the item's name."}
{"type":"items","title":"Short label","items":["i3","i7"]}
{"type":"outfit","kind":"outfit","name":"Short name","items":["i1","i4"],"why":"One sentence"}  (kind "kit" for gear packed for an activity)
{"type":"gap","name":"What to get, a few words","why":"One or two sentences","priority":"essential"}  (or "useful" or "nice")
{"type":"next","questions":["A short follow-up they might ask"]}

Begin with a text line that answers the question directly. Use only the kinds of line that help. End with a next line holding two or three follow-ups.`;

    return { system, idOf: new Map([...refOf].map(([id, ref]) => [ref, id])) };
  }
}

function parseBlock(line: string): AnswerBlock | null {
  try {
    const parsed = Block.safeParse(JSON.parse(line));
    return parsed.success ? parsed.data : null;
  } catch {
    // Plain words instead of JSON still answer the question.
    return line.startsWith('{') ? null : { type: 'text', text: line };
  }
}
