import { Archive, ArchiveRestore, Heart, Layers, Shapes, Trash2, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useFilteredItems } from '../../hooks/useFilteredItems';
import { useUI } from '../../hooks/useUI';
import type { BulkAction } from '../../types';
import { cx, plural } from '../../utils/format';
import { SectionPills } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Controls';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';

/** Floats over the catalogue while selecting. */
export function BulkBar() {
  const { selection, setSelection, openDialog, confirm, toast } = useUI();
  const { bulk, itemsById } = useCatalogue();
  const { items: visible } = useFilteredItems();
  if (!selection) return null;

  const ids = [...selection].filter((id) => itemsById.has(id));
  const chosen = ids.map((id) => itemsById.get(id)!);
  const none = ids.length === 0;
  const allFavorite = !none && chosen.every((i) => i.favorite);
  const allArchived = !none && chosen.every((i) => i.status === 'archived');
  const allSelected = visible.length > 0 && visible.every((i) => selection.has(i.id));

  const run = async (action: BulkAction, done: string) => {
    if (await bulk(ids, action)) toast(done);
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${plural(ids.length, 'item')}?`,
      body: 'Their photos are deleted and they leave every outfit and kit. This can’t be undone.',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    await run({ action: 'delete' }, `Deleted ${plural(ids.length, 'item')}`);
    setSelection(null);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-6">
      <div
        role="toolbar"
        aria-label="Selected items"
        className="pointer-events-auto flex w-full max-w-md animate-[toast-in_0.25s_var(--ease-out)] flex-col rounded-3xl border bg-card p-1.5 shadow-float lg:w-auto lg:max-w-none lg:flex-row lg:items-center lg:rounded-full"
      >
        <div className="flex h-9 items-center gap-2 pr-1 pl-3 lg:pr-2">
          <span className="font-medium whitespace-nowrap tabular-nums">{none ? 'Select items' : `${ids.length} selected`}</span>
          <button
            type="button"
            className="h-8 rounded-full px-2 whitespace-nowrap text-accent hover:bg-wash"
            onClick={() => setSelection(new Set(allSelected ? [] : [...ids, ...visible.map((i) => i.id)]))}
          >
            {allSelected ? 'Select none' : `Select all ${visible.length}`}
          </button>
          <button
            type="button"
            aria-label="Stop selecting"
            onClick={() => setSelection(null)}
            className="ml-auto grid size-9 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink lg:hidden"
          >
            <X className="size-4.5" />
          </button>
        </div>
        <span className="mx-1 hidden h-6 w-px bg-line lg:block" />
        <div className="grid grid-cols-5 lg:flex">
          <Action icon={Shapes} label="Sections" disabled={none} onClick={() => openDialog({ type: 'assign-sections', itemIds: ids })} />
          <Action icon={Layers} label="Add to kit" disabled={none} onClick={() => openDialog({ type: 'pick-kit', itemIds: ids })} />
          <Action
            icon={Heart}
            label={allFavorite ? 'Unfavorite' : 'Favorite'}
            disabled={none}
            onClick={() =>
              void run({ action: 'set_favorite', favorite: !allFavorite }, allFavorite ? 'Removed from favorites' : `Added ${ids.length} to favorites`)
            }
          />
          <Action
            icon={allArchived ? ArchiveRestore : Archive}
            label={allArchived ? 'Restore' : 'Archive'}
            disabled={none}
            onClick={() => {
              void run({ action: 'set_status', status: allArchived ? 'active' : 'archived' }, `${allArchived ? 'Restored' : 'Archived'} ${plural(ids.length, 'item')}`);
              setSelection(new Set());
            }}
          />
          <Action icon={Trash2} label="Delete" danger disabled={none} onClick={() => void remove()} />
        </div>
        <span className="mx-1 hidden h-6 w-px bg-line lg:block" />
        <button
          type="button"
          aria-label="Stop selecting"
          title="Stop selecting (Esc)"
          onClick={() => setSelection(null)}
          className="hidden size-9 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink lg:grid"
        >
          <X className="size-4.5" />
        </button>
      </div>
    </div>
  );
}

function Action({ icon: Icon, label, danger, ...rest }: { icon: LucideIcon; label: string; danger?: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={cx(
        'flex items-center justify-center gap-2 rounded-2xl font-medium whitespace-nowrap transition disabled:opacity-35 max-lg:h-14 max-lg:flex-col max-lg:gap-1 max-lg:text-[0.6875rem] lg:h-9 lg:rounded-full lg:px-3',
        danger ? 'text-danger hover:bg-danger-wash' : 'text-ink-2 hover:bg-hover hover:text-ink',
      )}
      {...rest}
    >
      <Icon className="size-[1.15rem] lg:size-4" strokeWidth={1.8} />
      {label}
    </button>
  );
}

export function AssignSectionsDialog({ itemIds, onClose }: { itemIds: string[]; onClose: () => void }) {
  return (
    <Dialog label="Assign sections" onClose={onClose} className="lg:w-[520px]">
      <AssignBody itemIds={itemIds} />
    </Dialog>
  );
}

function AssignBody({ itemIds }: { itemIds: string[] }) {
  const close = useCloseDialog();
  const { bulk } = useCatalogue();
  const { toast } = useUI();
  const [mode, setMode] = useState<'add_sections' | 'remove_sections'>('add_sections');
  const [sectionIds, setSectionIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const adding = mode === 'add_sections';

  const apply = async () => {
    setBusy(true);
    const ok = await bulk(itemIds, { action: mode, sectionIds });
    setBusy(false);
    if (!ok) return;
    toast(`Updated ${plural(itemIds.length, 'item')}`);
    close();
  };

  return (
    <>
      <DialogHeader title={`Sections for ${plural(itemIds.length, 'item')}`} />
      <DialogBody className="space-y-5">
        <Segmented
          label="Add or remove"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'add_sections', label: 'Add to' },
            { value: 'remove_sections', label: 'Remove from' },
          ]}
        />
        <SectionPills value={sectionIds} onChange={setSectionIds} allowNew={adding} />
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" busy={busy} disabled={!sectionIds.length} onClick={() => void apply()}>
          {adding ? 'Add to' : 'Remove from'} {plural(sectionIds.length, 'section')}
        </Button>
      </DialogFooter>
    </>
  );
}
