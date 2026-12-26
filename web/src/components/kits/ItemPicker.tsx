import { Check, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import { haptic } from '../../utils/device';
import { cx, formatDay, plural } from '../../utils/format';
import { matchesSearch } from '../../utils/filter';
import { SectionIcon } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { pillClass } from '../ui/Controls';
import { Dialog, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';
import { ItemThumb } from '../ui/Photo';

/** Tap photos to put them in or take them out. Each tap saves. */
export function ItemPickerDialog({ kitId, onClose }: { kitId: string; onClose: () => void }) {
  return (
    <Dialog label="Add items" onClose={onClose} className="lg:h-[82vh] lg:w-[920px]">
      <KitItems kitId={kitId} />
    </Dialog>
  );
}

/** The same, for what someone has on in a photo. */
export function WornPickerDialog({ fitId, onClose }: { fitId: string; onClose: () => void }) {
  const { fits, updateFit } = useCatalogue();
  const fit = fits.find((f) => f.id === fitId);
  return (
    <Dialog label="What you’re wearing" onClose={onClose} className="lg:h-[82vh] lg:w-[920px]">
      <Picker
        title={fit ? `What you wore on ${formatDay(fit.wornOn)}` : 'What you’re wearing'}
        chosenIds={fit?.itemIds}
        onToggle={(id, on) => fit && void updateFit(fitId, { itemIds: on ? [...fit.itemIds, id] : fit.itemIds.filter((i) => i !== id) })}
      />
    </Dialog>
  );
}

function KitItems({ kitId }: { kitId: string }) {
  const { kits, kitEntries, loadKit, addToKit, removeFromKit } = useCatalogue();
  const { weight } = usePreferences();
  const kit = kits.find((k) => k.id === kitId);
  const entries = kitEntries(kitId);
  const loaded = entries !== undefined;
  useEffect(() => {
    if (!loaded) void loadKit(kitId);
  }, [loaded, loadKit, kitId]);

  return (
    <Picker
      title={kit ? `Add items to ${kit.name}` : 'Add items'}
      chosenIds={entries?.map((e) => e.item.id)}
      detail={kit?.weight.totalGrams ? weight(kit.weight.totalGrams) : undefined}
      onToggle={(id, on) => void (on ? addToKit(kitId, [id]) : removeFromKit(kitId, id))}
    />
  );
}

/** `chosenIds` is undefined until known. */
function Picker({ title, chosenIds, detail, onToggle }: { title: string; chosenIds?: string[]; detail?: string; onToggle: (id: string, on: boolean) => void }) {
  const close = useCloseDialog();
  const { items, sections } = useCatalogue();
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<string | null>(null);
  const chosen = new Set(chosenIds);
  const visible = items.filter(
    (item) => item.status !== 'archived' && (!section || item.sections.some((s) => s.id === section)) && matchesSearch(item, query),
  );

  return (
    <>
      <DialogHeader title={title} />
      <div className="shrink-0 space-y-3 border-b pt-4 pb-3">
        <div className="px-5">
          <div className="field flex items-center gap-2.5 !rounded-full !py-0 !pl-3.5">
            <Search className="size-4 text-ink-3" />
            <input aria-label="Search your catalogue" placeholder="Search your catalogue" value={query} onChange={(e) => setQuery(e.target.value)} className="h-10 flex-1 bg-transparent" />
          </div>
        </div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-5">
          <button type="button" aria-pressed={!section} onClick={() => setSection(null)} className={pillClass(!section)}>
            All
          </button>
          {sections
            .filter((s) => s.itemCount > 0)
            .map((s) => (
              <button key={s.id} type="button" aria-pressed={section === s.id} onClick={() => setSection(section === s.id ? null : s.id)} className={pillClass(section === s.id)}>
                <SectionIcon section={s} /> {s.name}
              </button>
            ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 max-lg:min-h-[45dvh] lg:p-5">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5 lg:gap-3">
          {visible.map((item) => {
            const on = chosen.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-label={item.title}
                disabled={!chosenIds}
                onClick={() => {
                  haptic();
                  onToggle(item.id, !on);
                }}
                className="group/pick min-w-0 rounded-lg text-left"
              >
                <span className={cx('relative block aspect-[3/4] overflow-hidden rounded-lg transition duration-150 group-active/pick:scale-[0.97]', on && 'ring-2 ring-accent ring-offset-2 ring-offset-card')}>
                  <ItemThumb item={item} className="size-full" iconClass="size-7" />
                  <span className={cx('absolute top-2 right-2 grid size-6 place-items-center rounded-full border-2 transition', on ? 'border-accent bg-accent text-on-accent' : 'border-white bg-black/20 text-transparent')}>
                    <Check className="size-3.5" strokeWidth={3.2} />
                  </span>
                </span>
                <span className="mt-1.5 line-clamp-1 text-xs font-medium">{item.title}</span>
              </button>
            );
          })}
        </div>
        {!visible.length && <p className="py-16 text-center text-ink-3">Nothing here matches. Try another word or section.</p>}
      </div>

      <DialogFooter>
        <span className="mr-auto text-ink-2 tabular-nums">
          {plural(chosen.size, 'item')}
          {detail && `, ${detail}`}
        </span>
        <Button variant="primary" onClick={close}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}
