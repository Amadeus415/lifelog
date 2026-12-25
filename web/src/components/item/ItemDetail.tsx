import { Archive, ArchiveRestore, ChevronDown, ChevronUp, Ellipsis, Heart, Layers, LoaderCircle, Pencil, Plus, RotateCw, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import { goBack, kitPath, navigate, setParams, useLocation } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Item, ItemPatch } from '../../types';
import { haptic } from '../../utils/device';
import { cx, formatDate, SEASON_LABELS } from '../../utils/format';
import { STATUS_OPTIONS } from '../catalogue/FilterBar';
import { SectionPills } from '../sections/SectionPills';
import { Button, IconButton } from '../ui/Button';
import { ChoicePills, Field, FieldGroup, pillClass } from '../ui/Controls';
import { Dialog, useCloseDialog } from '../ui/Dialog';
import { Menu, MenuDivider, MenuItem } from '../ui/Menu';
import { TagInput } from '../ui/TagInput';
import { ItemDetailFields } from './ItemFields';
import { PhotoStage, type StageHandle } from './PhotoStage';

export function ItemDetail({ id }: { id: string }) {
  const { path, params } = useLocation();
  const { itemsById } = useCatalogue();
  const { confirm } = useUI();
  const [dirty, setDirty] = useState(false);
  const item = itemsById.get(id);

  const onClose = () => {
    const rest = new URLSearchParams(params);
    rest.delete('item');
    goBack(path + (rest.size ? `?${rest}` : ''));
  };

  return (
    <Dialog
      variant="full"
      label={item?.title ?? 'Item'}
      onClose={onClose}
      canClose={() => !dirty || confirm({ title: 'Discard your edits?', confirmLabel: 'Discard' })}
      className="lg:h-[min(88vh,860px)] lg:w-[calc(min(88vh,860px)*0.75+440px)]"
    >
      {item ? <Content key={id} item={item} onDirty={setDirty} dirty={dirty} /> : <Missing />}
    </Dialog>
  );
}

function Missing() {
  const close = useCloseDialog();
  return (
    <div className="m-auto p-10 text-center">
      <p className="mb-5 text-ink-2">This item is no longer in your catalogue.</p>
      <Button onClick={close}>Back to the catalogue</Button>
    </div>
  );
}

function Content({ item, dirty, onDirty }: { item: Item; dirty: boolean; onDirty: (dirty: boolean) => void }) {
  const close = useCloseDialog();
  const { updateItem, removeItem, fillIn, tags } = useCatalogue();
  const { weight } = usePreferences();
  const { confirm, toast, openDialog, browseIds } = useUI();
  const [editing, setEditing] = useState(false);
  const stage = useRef<StageHandle>(null);

  const at = browseIds.indexOf(item.id);
  const canStep = { back: at > 0, forward: at >= 0 && at < browseIds.length - 1 };
  const stepItem = (by: -1 | 1) => {
    const next = at >= 0 ? browseIds[at + by] : undefined;
    if (next && !dirty) setParams({ item: next }, { replace: true });
  };
  /** Through this item's photos, then on to the next item. */
  const step = (by: -1 | 1) => {
    if (!stage.current?.step(by)) stepItem(by);
  };

  const keys = useRef(step);
  useEffect(() => {
    keys.current = step;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, [role=menu], [role=radiogroup]') || document.querySelectorAll('[role=dialog]').length > 1) return;
      if (event.key === 'ArrowLeft') keys.current(-1);
      if (event.key === 'ArrowRight') keys.current(1);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const archived = item.status === 'archived';
  const archive = async () => {
    const previous = item.status;
    if (!(await updateItem(item.id, { status: archived ? 'active' : 'archived' }))) return;
    toast(archived ? 'Restored' : 'Archived', archived ? undefined : { action: { label: 'Undo', onClick: () => void updateItem(item.id, { status: previous }) } });
    if (!archived) close();
  };
  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${item.title}?`,
      body: `Its photos are deleted${item.kits.length ? ' and it leaves every outfit and kit' : ''}. This can’t be undone.`,
      confirmLabel: 'Delete item',
    });
    if (!ok) return;
    close();
    if (await removeItem(item.id)) toast('Item deleted');
  };

  const facts = [
    ['Brand', item.brand],
    ['Color', item.color],
    ['Size', item.size],
    ['Weight', item.weightGrams === null ? '' : weight(item.weightGrams)],
    ['Season', SEASON_LABELS[item.season]],
  ].filter(([, value]) => value);

  const controls = (glass: boolean) => (
    <>
      {browseIds.length > 1 && at >= 0 && (
        <span className="flex max-lg:hidden">
          <IconButton icon={ChevronUp} label="Previous item" disabled={!canStep.back || dirty} onClick={() => stepItem(-1)} />
          <IconButton icon={ChevronDown} label="Next item" disabled={!canStep.forward || dirty} onClick={() => stepItem(1)} />
        </span>
      )}
      <span className="ml-auto" />
      <button
        type="button"
        aria-pressed={item.favorite}
        aria-label={item.favorite ? 'Remove from favorites' : 'Add to favorites'}
        title={item.favorite ? 'Remove from favorites' : 'Add to favorites'}
        onClick={() => {
          haptic();
          void updateItem(item.id, { favorite: !item.favorite });
        }}
        className={cx(
          'grid size-10 place-items-center rounded-full transition duration-150 active:scale-75 lg:size-9',
          glass ? 'bg-white/80 text-[#13343b] shadow-sm backdrop-blur-md dark:bg-black/55 dark:text-white' : 'text-ink-2 hover:bg-hover',
        )}
      >
        <Heart className={cx('size-[1.15rem]', item.favorite && 'fill-accent text-accent')} strokeWidth={1.8} />
      </button>
      <Menu trigger={(props) => <IconButton glass={glass} icon={Ellipsis} label="More" {...props} />}>
        <MenuItem icon={Pencil} onSelect={() => setEditing(true)}>
          Edit details
        </MenuItem>
        {item.photos.length > 0 && (
          <MenuItem icon={Sparkles} disabled={item.intake === 'working'} onSelect={() => void fillIn(item.id)}>
            Fill in from photo
          </MenuItem>
        )}
        <MenuItem icon={Layers} onSelect={() => openDialog({ type: 'pick-kit', itemIds: [item.id] })}>
          Add to outfit or kit
        </MenuItem>
        <MenuItem icon={archived ? ArchiveRestore : Archive} onSelect={() => void archive()}>
          {archived ? 'Restore' : 'Archive'}
        </MenuItem>
        <MenuDivider />
        <MenuItem icon={Trash2} danger onSelect={() => void remove()}>
          Delete
        </MenuItem>
      </Menu>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col max-lg:overflow-y-auto max-lg:overscroll-contain lg:grid lg:grid-cols-[minmax(0,1fr)_440px] lg:grid-rows-[minmax(0,1fr)]">
      <div className="relative shrink-0 max-lg:aspect-[3/4] max-lg:max-h-[68dvh] max-lg:w-full lg:min-h-0">
        <PhotoStage key={item.id} ref={stage} item={item} onStep={step} onStepItem={stepItem} canStep={canStep} />
        <div className="absolute inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] flex gap-1.5 lg:hidden">
          <CloseButton glass />
          {controls(true)}
        </div>
      </div>

      <div className="flex min-h-0 flex-col lg:border-l">
        <div className="flex shrink-0 items-center gap-0.5 px-3 pt-3 max-lg:hidden">
          {controls(false)}
          <CloseButton />
        </div>
        <div className="min-h-0 flex-1 px-5 pt-5 pb-[max(2rem,calc(env(safe-area-inset-bottom)+1rem))] lg:overflow-y-auto lg:px-7 lg:pt-2 lg:pb-8">
          {editing ? (
            <Editor
              item={item}
              onDirty={onDirty}
              onDone={() => {
                onDirty(false);
                setEditing(false);
              }}
            />
          ) : (
            <>
              <h2 className="title text-[1.75rem] text-pretty">{item.title}</h2>
              {item.intake === 'working' && (
                <p role="status" className="mt-3 flex items-center gap-2 text-ink-2">
                  <LoaderCircle className="size-4 shrink-0 animate-spin text-accent" /> Filling in the details from the photo
                </p>
              )}
              {item.intake === 'failed' && (
                <div className="mt-4 rounded-xl bg-rail p-4">
                  <p className="text-pretty text-ink-2">{item.intakeError || 'The details couldn’t be filled in from the photo.'}</p>
                  <Button icon={RotateCw} className="mt-3" onClick={() => void fillIn(item.id)}>
                    Try again
                  </Button>
                </div>
              )}
              <dl className="mt-4 grid grid-cols-3 gap-x-4 gap-y-3">
                {facts.map(([name, value]) => (
                  <div key={name} className="min-w-0">
                    <dt className="text-xs text-ink-3">{name}</dt>
                    <dd className="mt-0.5 font-medium break-words tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
              {item.notes && <p className="mt-5 leading-relaxed text-pretty whitespace-pre-wrap text-ink-2">{item.notes}</p>}
              <Button icon={Pencil} className="mt-5" onClick={() => setEditing(true)}>
                Edit details
              </Button>
            </>
          )}

          <div className="mt-7 space-y-6 border-t pt-6">
            <FieldGroup label="Sections">
              <SectionPills
                allowNew
                value={item.sections.map((s) => s.id)}
                onChange={(sectionIds) => void updateItem(item.id, { sectionIds })}
              />
            </FieldGroup>
            <FieldGroup label="Status">
              <ChoicePills label="Status" options={STATUS_OPTIONS} value={item.status} onChange={(status) => void updateItem(item.id, { status })} />
            </FieldGroup>
            <FieldGroup label="Outfits and kits">
              <div className="flex flex-wrap gap-1.5">
                {item.kits.map((kit) => (
                  <button key={kit.id} type="button" onClick={() => navigate(kitPath(kit.id))} className={cx(pillClass(false), 'max-w-full')}>
                    <span className="truncate">{kit.name}</span>
                  </button>
                ))}
                <button type="button" onClick={() => openDialog({ type: 'pick-kit', itemIds: [item.id] })} className={cx(pillClass(false), 'border-dashed !border-line-strong')}>
                  <Plus className="size-4" /> Add to outfit or kit
                </button>
              </div>
            </FieldGroup>
            <FieldGroup label="Tags">
              <TagInput value={item.tags} suggestions={tags} onChange={(next) => void updateItem(item.id, { tags: next })} onOpen={(tag) => navigate(`/?tag=${encodeURIComponent(tag)}`)} />
            </FieldGroup>
            <p className="text-[0.8125rem] text-ink-3">
              Added {formatDate(item.createdAt)}
              {item.isDemo && '. This is a sample item.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function CloseButton({ glass }: { glass?: boolean }) {
  return <IconButton glass={glass} icon={X} label="Close" onClick={useCloseDialog()} />;
}

function Editor({ item, onDirty, onDone }: { item: Item; onDirty: (dirty: boolean) => void; onDone: () => void }) {
  const { updateItem } = useCatalogue();
  const { toast } = useUI();
  const [patch, setPatch] = useState<ItemPatch>({});
  const [busy, setBusy] = useState(false);
  const draft = useMemo(() => ({ ...item, ...patch }), [item, patch]);
  const change = (next: ItemPatch) => {
    setPatch((p) => ({ ...p, ...next }));
    onDirty(true);
  };

  const save = async () => {
    setBusy(true);
    const ok = !Object.keys(patch).length || (await updateItem(item.id, patch));
    setBusy(false);
    if (!ok) return;
    if (Object.keys(patch).length) toast('Changes saved');
    onDone();
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field label="Title">
        <input className="field" autoFocus required maxLength={140} value={draft.title} onChange={(e) => change({ title: e.target.value })} />
      </Field>
      <ItemDetailFields value={draft} onChange={change} />
      <div className="flex justify-end gap-2">
        <Button onClick={onDone}>Cancel</Button>
        <Button variant="primary" type="submit" busy={busy} disabled={!draft.title.trim()}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

