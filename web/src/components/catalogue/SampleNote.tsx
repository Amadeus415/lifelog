import { X } from 'lucide-react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import { useUI } from '../../hooks/useUI';
import { plural } from '../../utils/format';

/** Asks first, then removes only the starter items and kits. */
export function useClearSamples() {
  const { items, clearSamples } = useCatalogue();
  const { confirm, toast } = useUI();
  return async () => {
    const count = items.filter((i) => i.isDemo).length;
    const ok = await confirm({
      title: `Clear ${plural(count, 'sample item')}?`,
      body: 'Sample outfits and kits go too. Everything you added stays, and you can bring the samples back in Settings.',
      confirmLabel: 'Clear samples',
    });
    if (ok && (await clearSamples())) toast('Samples cleared');
  };
}

export function SampleNote() {
  const { items } = useCatalogue();
  const { hideSampleNote, set } = usePreferences();
  const clear = useClearSamples();
  const count = items.filter((i) => i.isDemo).length;
  if (!count || hideSampleNote) return null;
  return (
    <aside className="mx-auto mt-16 flex w-fit max-w-full items-center gap-1 rounded-full border bg-card py-1 pr-1 pl-4 text-[0.8125rem] text-ink-2 max-lg:mx-4">
      <span className="py-1">{plural(count, 'item')} here {count === 1 ? 'is a sample' : 'are samples'}.</span>
      <button type="button" onClick={() => void clear()} className="h-8 rounded-full px-2.5 font-medium whitespace-nowrap text-accent hover:bg-wash">
        Clear samples
      </button>
      <button
        type="button"
        aria-label="Hide this note"
        onClick={() => set({ hideSampleNote: true })}
        className="grid size-8 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink"
      >
        <X className="size-3.5" />
      </button>
    </aside>
  );
}
