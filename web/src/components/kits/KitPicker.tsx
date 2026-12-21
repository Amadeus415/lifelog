import { Check, Plus } from 'lucide-react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { kitPath, navigate } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Kit } from '../../types';
import { cx, plural } from '../../utils/format';
import { Dialog, DialogBody, DialogHeader, useCloseDialog } from '../ui/Dialog';
import { KitMosaic } from './KitMosaic';

/** Chooses which outfits and kits some items belong to. */
export function KitPickerDialog({ itemIds, onClose }: { itemIds: string[]; onClose: () => void }) {
  return (
    <Dialog label="Add to outfit or kit" onClose={onClose} className="lg:w-[440px]">
      <Body itemIds={itemIds} />
    </Dialog>
  );
}

function Body({ itemIds }: { itemIds: string[] }) {
  const close = useCloseDialog();
  const { kits, itemsById, addToKit, removeFromKit } = useCatalogue();
  const { toast, openDialog } = useUI();
  const single = itemIds.length === 1;

  const toggle = async (kit: Kit, missing: string[]) => {
    if (missing.length) {
      if (await addToKit(kit.id, missing))
        toast(`Added ${single ? 'to' : `${plural(missing.length, 'item')} to`} ${kit.name}`, {
          action: {
            label: 'View',
            onClick: () => {
              close();
              navigate(kitPath(kit.id));
            },
          },
        });
    } else if (single && (await removeFromKit(kit.id, itemIds[0]!))) {
      toast(`Removed from ${kit.name}`);
    }
  };

  return (
    <>
      <DialogHeader title={single ? 'Add to outfit or kit' : `Add ${itemIds.length} items to`} />
      <DialogBody className="pb-safe !p-2">
        <button
          type="button"
          onClick={() => {
            close();
            openDialog({ type: 'kit-form', itemIds });
          }}
          className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left font-medium text-accent transition hover:bg-hover"
        >
          <span className="grid size-13 place-items-center rounded-lg border border-dashed border-accent/50">
            <Plus className="size-5" />
          </span>
          New outfit or kit
        </button>
        {kits.map((kit) => {
          const missing = itemIds.filter((id) => !itemsById.get(id)?.kits.some((k) => k.id === kit.id));
          const inKit = missing.length === 0;
          return (
            <button
              key={kit.id}
              type="button"
              aria-pressed={inKit}
              disabled={inKit && !single}
              onClick={() => void toggle(kit, missing)}
              className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:bg-hover"
            >
              <KitMosaic photos={kit.previewPhotos} className="size-13 shrink-0 rounded-lg !gap-px" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{kit.name}</span>
                <span className="block text-[0.8125rem] text-ink-3">
                  {kit.type === 'kit' ? 'Gear kit' : 'Outfit'}, {plural(kit.itemCount, 'item')}
                </span>
              </span>
              <span className={cx('grid size-6 shrink-0 place-items-center rounded-full border-2 transition', inKit ? 'border-accent bg-accent text-on-accent' : 'border-line-strong text-transparent')}>
                <Check className="size-3.5" strokeWidth={3.2} />
              </span>
            </button>
          );
        })}
      </DialogBody>
    </>
  );
}
