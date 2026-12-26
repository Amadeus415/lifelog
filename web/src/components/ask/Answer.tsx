import { ArrowRight, Check, Plus } from 'lucide-react';
import { useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { kitPath, navigate } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { AnswerBlock, Item } from '../../types';
import { cx } from '../../utils/format';
import { Button } from '../ui/Button';
import { pillClass } from '../ui/Controls';
import { ItemThumb } from '../ui/Photo';

/** An answer is made of parts you can act on: your own items, outfits to save, gaps to note down. */
export function Answer({ blocks, onAsk }: { blocks: AnswerBlock[]; onAsk?: (question: string) => void }) {
  return (
    <div className="space-y-6">
      {blocks.map((block, i) => (
        <div key={i} className="animate-[modal-in_0.4s_var(--ease-out)]">
          <Part block={block} onAsk={onAsk} />
        </div>
      ))}
    </div>
  );
}

function Part({ block, onAsk }: { block: AnswerBlock; onAsk?: (question: string) => void }) {
  switch (block.type) {
    case 'text':
      return <p className="max-w-[68ch] text-[0.9375rem] leading-relaxed text-pretty lg:text-base lg:leading-relaxed">{block.text}</p>;
    case 'items':
      return (
        <div>
          {block.title && <h3 className="mb-2.5 text-[0.8125rem] font-medium text-ink-2">{block.title}</h3>}
          <ItemStrip ids={block.items} />
        </div>
      );
    case 'outfit':
      return <Outfit block={block} />;
    case 'gap':
      return <Gap block={block} />;
    case 'next':
      return onAsk ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {block.questions.map((question) => (
            <button key={question} type="button" onClick={() => onAsk(question)} className={cx(pillClass(false), '!h-auto min-h-9 max-w-full !shrink py-1.5 text-left !whitespace-normal')}>
              {question}
            </button>
          ))}
        </div>
      ) : null;
  }
}

export function ItemStrip({ ids }: { ids: string[] }) {
  const { itemsById } = useCatalogue();
  const { openItem } = useUI();
  const items = ids.flatMap((id) => itemsById.get(id) ?? []);
  return (
    <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 lg:flex-wrap">
      {items.map((item: Item) => (
        <button key={item.id} type="button" onClick={() => openItem(item.id, ids)} className="group flex w-28 shrink-0 flex-col text-left">
          <ItemThumb item={item} className="aspect-[3/4] w-full rounded-xl transition group-hover:brightness-[0.97]" />
          <span className="mt-1.5 line-clamp-2 text-[0.8125rem] leading-snug font-medium">{item.title}</span>
        </button>
      ))}
    </div>
  );
}

function Outfit({ block }: { block: Extract<AnswerBlock, { type: 'outfit' }> }) {
  const { kits, createKit } = useCatalogue();
  const [saving, setSaving] = useState(false);
  const saved = kits.find((kit) => kit.name === block.name);
  const save = async () => {
    setSaving(true);
    await createKit({ name: block.name, type: block.kind, description: block.why, occasion: '', season: 'all-season', sectionId: null, favorite: false }, block.items);
    setSaving(false);
  };
  return (
    <article className="rounded-2xl border bg-card p-4 lg:p-5">
      <div className="flex items-center justify-between gap-4">
        <h3 className="min-w-0 text-base font-medium">{block.name}</h3>
        {saved ? (
          <Button variant="ghost" onClick={() => navigate(kitPath(saved.id))}>
            Saved <ArrowRight className="size-4" />
          </Button>
        ) : (
          <Button busy={saving} onClick={() => void save()}>
            Save {block.kind}
          </Button>
        )}
      </div>
      <p className="mt-1.5 mb-4 max-w-[68ch] text-pretty text-ink-2">{block.why}</p>
      <ItemStrip ids={block.items} />
    </article>
  );
}

const PRIORITY = { essential: 'Essential', useful: 'Useful', nice: 'Nice to have' };

function Gap({ block }: { block: Extract<AnswerBlock, { type: 'gap' }> }) {
  const { wants, addWant } = useCatalogue();
  const listed = wants.some((want) => want.name.toLowerCase() === block.name.toLowerCase());
  return (
    <article className="rounded-2xl border bg-card p-4 lg:p-5">
      <div className="flex items-center justify-between gap-4">
        <h3 className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-base font-medium">
          {block.name}
          <span
            className={cx(
              'rounded-full px-2 py-0.5 text-xs font-medium',
              block.priority === 'essential' ? 'bg-danger-wash text-danger' : block.priority === 'useful' ? 'bg-wash text-accent-strong' : 'bg-rail text-ink-2',
            )}
          >
            {PRIORITY[block.priority]}
          </span>
        </h3>
        {listed ? (
          <span className="flex h-10 shrink-0 items-center gap-1.5 px-2 font-medium text-ink-3 lg:h-9">
            <Check className="size-4" /> On your list
          </span>
        ) : (
          <Button icon={Plus} className="shrink-0" onClick={() => void addWant({ name: block.name, why: block.why })}>
            Add to list
          </Button>
        )}
      </div>
      <p className="mt-1.5 max-w-[68ch] text-pretty text-ink-2">{block.why}</p>
    </article>
  );
}
