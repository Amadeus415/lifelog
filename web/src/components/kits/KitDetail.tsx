import { ArrowLeft, Check, Ellipsis, Heart, Minus, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { usePreferences } from '../../hooks/usePreferences';
import { goBack, navigate, sectionPath } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Kit, KitEntry } from '../../types';
import { haptic } from '../../utils/device';
import { cx, plural, SEASON_LABELS } from '../../utils/format';
import { weighKit } from '../../utils/kits';
import { OfflineNote } from '../layout/OfflineNote';
import { Button, IconButton } from '../ui/Button';
import { EmptyState, Segmented } from '../ui/Controls';
import { Menu, MenuDivider, MenuItem } from '../ui/Menu';
import { ItemThumb } from '../ui/Photo';
import { Progress } from './KitsView';

export function KitDetail({ id }: { id: string }) {
  const { kits, status, kitEntries, loadKit, updateKit, removeKit, resetKit } = useCatalogue();
  const { openDialog, confirm, toast } = useUI();
  const kit = kits.find((k) => k.id === id);
  const entries = kitEntries(id);
  const [tab, setTab] = useState<'look' | 'checklist' | null>(null);

  useEffect(() => {
    void loadKit(id);
    const onVisible = () => document.visibilityState === 'visible' && void loadKit(id);
    const onPull = () => void loadKit(id);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('lifelog:refresh', onPull);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('lifelog:refresh', onPull);
    };
    // loadKit changes identity when sections change; the kit itself hasn't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const back = () => goBack('/outfits');

  if (!kit) {
    return status === 'ready' ? (
      <EmptyState icon={X} title="This outfit or kit is gone" action={<Button onClick={() => navigate('/outfits', { replace: true })}>See all outfits and kits</Button>} />
    ) : (
      <div className="p-10">
        <div className="skeleton h-10 w-72 rounded-lg" />
      </div>
    );
  }

  const noun = kit.type === 'kit' ? 'kit' : 'outfit';
  const view = tab ?? (kit.type === 'kit' ? 'checklist' : 'look');
  const addItems = () => openDialog({ type: 'pick-items', kitId: id });

  const remove = async () => {
    const ok = await confirm({ title: `Delete ${kit.name}?`, body: 'The items in it stay in your catalogue.', confirmLabel: `Delete ${noun}` });
    if (!ok) return;
    if (await removeKit(id)) {
      navigate('/outfits', { replace: true });
      toast(`Deleted ${kit.name}`);
    }
  };

  const facts = [kit.occasion, kit.season !== 'all-season' && SEASON_LABELS[kit.season]].filter(Boolean).join(', ');

  return (
    <>
      <div className="pt-safe sticky top-0 z-20 border-b bg-canvas/85 backdrop-blur-xl">
        <OfflineNote />
        <div className="flex h-14 items-center gap-1 px-2 lg:h-16 lg:px-8">
          <button type="button" onClick={back} className="flex h-10 items-center gap-2 rounded-full pr-4 pl-3 font-medium text-ink-2 hover:bg-hover hover:text-ink">
            <ArrowLeft className="size-[1.1rem]" strokeWidth={1.9} /> Outfits & kits
          </button>
          <span className="ml-auto" />
          <IconButton icon={Plus} label="Add items" className="lg:hidden" onClick={addItems} />
          <IconButton
            icon={Heart}
            label={kit.favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={kit.favorite}
            className={kit.favorite ? '[&_svg]:fill-accent [&_svg]:text-accent' : ''}
            onClick={() => {
              haptic();
              void updateKit(id, { favorite: !kit.favorite });
            }}
          />
          <Menu trigger={(props) => <IconButton icon={Ellipsis} label="More" {...props} />}>
            <MenuItem icon={Pencil} onSelect={() => openDialog({ type: 'kit-form', kit })}>
              Edit {noun}
            </MenuItem>
            <MenuDivider />
            <MenuItem icon={Trash2} danger onSelect={() => void remove()}>
              Delete {noun}
            </MenuItem>
          </Menu>
          <Button icon={Plus} onClick={addItems} className="max-lg:hidden">
            Add items
          </Button>
        </div>
      </div>

      <main className="px-4 pb-32 lg:px-10 lg:pb-20">
        <header className="max-w-3xl pt-6 pb-6 lg:pt-9 lg:pb-8">
          <h1 className="title text-[2rem] lg:text-[2.75rem]">{kit.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-3">
            {kit.section && (
              <button type="button" onClick={() => navigate(sectionPath(kit.section!.slug))} className="tap inline-flex items-center gap-1.5 font-medium text-ink-2 hover:text-ink">
                <span className="size-1.5 rounded-full" style={{ background: kit.section.color }} /> {kit.section.name}
              </button>
            )}
            {facts && <span>{facts}</span>}
          </p>
          {kit.description && <p className="mt-3 text-[0.9375rem] leading-relaxed text-pretty text-ink-2">{kit.description}</p>}
        </header>

        {!entries ? (
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_460px]">
            <div className="skeleton aspect-square rounded-2xl" />
            <div className="skeleton h-80 rounded-2xl" />
          </div>
        ) : !entries.length ? (
          <div className="rounded-2xl border border-dashed border-line-strong">
            <EmptyState
              icon={Plus}
              title={kit.type === 'kit' ? 'Nothing packed yet' : 'Start with one piece'}
              action={
                <Button variant="primary" icon={Plus} onClick={addItems}>
                  Add items
                </Button>
              }
            >
              Pick from your catalogue and see it all side by side.
            </EmptyState>
          </div>
        ) : (
          <>
            <Segmented
              label="View"
              className="mb-5 flex lg:hidden"
              value={view}
              onChange={setTab}
              options={[
                { value: 'look', label: 'Look' },
                { value: 'checklist', label: 'Checklist' },
              ]}
            />
            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(380px,460px)]">
              <div className={cx('lg:sticky lg:top-24', view !== 'look' && 'max-lg:hidden')}>
                <Lookbook entries={entries} onAdd={addItems} />
              </div>
              <div className={cx(view !== 'checklist' && 'max-lg:hidden')}>
                <Checklist
                  kit={kit}
                  entries={entries}
                  onReset={async () => {
                    if (await resetKit(id)) toast('Checklist reset');
                  }}
                />
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}

/** Every piece side by side, like a flat lay. The add tile fills whatever is left of the last row. */
function Lookbook({ entries, onAdd }: { entries: KitEntry[]; onAdd: () => void }) {
  const { openItem } = useUI();
  const cells = entries.length + 1;
  const columns = cells <= 4 ? 2 : cells <= 12 ? 3 : 4;
  const left = columns - (entries.length % columns);
  return (
    <div className="grid gap-0.5 overflow-hidden rounded-2xl lg:gap-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {entries.map(({ item, packed, quantity }) => (
        <button
          key={item.id}
          type="button"
          aria-label={`Open ${item.title}`}
          onClick={() => openItem(item.id, entries.map((e) => e.item.id))}
          className="group/tile relative aspect-[3/4] overflow-hidden bg-stage focus-visible:-outline-offset-3"
        >
          <ItemThumb item={item} className="size-full transition-transform duration-500 ease-out mouse:group-hover/tile:scale-[1.025]" iconClass="size-8" />
          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-3 pt-10 pb-2.5 text-left text-[0.8125rem] font-medium text-white opacity-0 transition-opacity mouse:group-hover/tile:opacity-100">
            <span className="line-clamp-2">{item.title}</span>
          </span>
          {quantity > 1 && <span className="absolute top-2.5 left-2.5 rounded-full bg-black/50 px-2 py-0.5 text-xs font-medium text-white tabular-nums">{quantity}×</span>}
          {packed && (
            <span className="absolute top-2.5 right-2.5 grid size-5.5 place-items-center rounded-full bg-accent text-on-accent" title="Packed">
              <Check className="size-3.5" strokeWidth={3} />
            </span>
          )}
        </button>
      ))}
      <button
        type="button"
        onClick={onAdd}
        style={{ gridColumn: `span ${left}` }}
        className={cx('flex items-center justify-center gap-2 bg-rail font-medium text-ink-3 transition hover:bg-wash hover:text-accent-strong focus-visible:-outline-offset-3', left === columns && 'h-16')}
      >
        <Plus className="size-4" /> Add items
      </button>
    </div>
  );
}

function Checklist({ kit, entries, onReset }: { kit: Kit; entries: KitEntry[]; onReset: () => void }) {
  const { weight: format } = usePreferences();
  const weight = weighKit(entries);
  const done = weight.packedCount === weight.totalItemCount;
  const word = kit.type === 'kit' ? 'packed' : 'ready';
  return (
    <section aria-label="Checklist" className="rounded-2xl border bg-card">
      <div className="p-5">
        <div className="flex h-8 items-center justify-between">
          <h2 className="text-base font-semibold tabular-nums">
            {done ? (kit.type === 'kit' ? 'All packed' : 'Ready to go') : `${weight.packedCount} of ${weight.totalItemCount} ${word}`}
          </h2>
          <Button variant="ghost" icon={RotateCcw} disabled={!weight.packedCount} className="-mr-3 !px-3 lg:!h-8" onClick={onReset}>
            Reset checklist
          </Button>
        </div>
        <div className="mt-3 flex">
          <Progress value={weight.packedCount} of={weight.totalItemCount} />
        </div>

        {kit.type === 'kit' && weight.totalGrams > 0 && (
          <dl className="mt-5 grid grid-cols-3 gap-3 tabular-nums">
            <Weight label="Base pack" value={format(weight.basePackGrams)} strong />
            <Weight label="Worn" value={format(weight.wornGrams)} />
            <Weight label="Total" value={format(weight.totalGrams)} />
          </dl>
        )}
      </div>
      <ul className="divide-y border-t">
        {entries.map((entry) => (
          <Row key={entry.item.id} kitId={kit.id} kitType={kit.type} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

const Weight = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div>
    <dt className="text-xs text-ink-3">{label}</dt>
    <dd className={cx('mt-0.5 text-base font-medium', strong && 'text-accent-strong')}>{value}</dd>
  </div>
);

function Row({ kitId, kitType, entry }: { kitId: string; kitType: Kit['type']; entry: KitEntry }) {
  const { updateKitEntry, removeFromKit, addToKit } = useCatalogue();
  const { openItem, toast } = useUI();
  const { weight } = usePreferences();
  const { item, packed, worn, quantity, note } = entry;
  const update = (patch: Parameters<typeof updateKitEntry>[2]) => void updateKitEntry(kitId, item.id, patch);

  const remove = async () => {
    if (!(await removeFromKit(kitId, item.id))) return;
    toast(`Removed ${item.title}`, {
      action: {
        label: 'Undo',
        onClick: () => void addToKit(kitId, [item.id]).then((ok) => ok && updateKitEntry(kitId, item.id, { packed, worn, quantity, note })),
      },
    });
  };

  return (
    <li className="group/row flex gap-1 py-3 pr-3 pl-2">
      <button
        type="button"
        role="checkbox"
        aria-checked={packed}
        aria-label={`${item.title} packed`}
        onClick={() => {
          haptic();
          update({ packed: !packed });
        }}
        className="grid size-11 shrink-0 place-items-center rounded-full transition active:scale-85"
      >
        <span className={cx('grid size-6 place-items-center rounded-full border-2 transition duration-200', packed ? 'border-accent bg-accent text-on-accent' : 'border-line-strong text-transparent hover:border-accent')}>
          <Check className="size-3.5" strokeWidth={3.2} />
        </span>
      </button>
      <button type="button" aria-label={`Open ${item.title}`} onClick={() => openItem(item.id)} className="h-15 w-11.5 shrink-0 overflow-hidden rounded-md">
        <ItemThumb item={item} className="size-full" />
      </button>

      <div className="min-w-0 flex-1 pl-2.5">
        <div className="flex items-start gap-2">
          <p className={cx('flex-1 leading-snug font-medium text-pretty transition-colors', packed && 'text-ink-3')}>{item.title}</p>
          {kitType === 'kit' ? (
            <span className="shrink-0 text-[0.8125rem] text-ink-3 tabular-nums">{item.weightGrams !== null && weight(item.weightGrams * quantity)}</span>
          ) : (
            item.size && <span className="shrink-0 text-[0.8125rem] text-ink-3">{item.size}</span>
          )}
          <button
            type="button"
            aria-label={`Remove ${item.title}`}
            title="Remove"
            onClick={() => void remove()}
            className="-mt-2.5 -mr-2 grid size-10 shrink-0 lg:-mt-1 lg:-mr-1 lg:size-7 place-items-center rounded-full text-ink-3 transition hover:bg-hover hover:text-ink focus-visible:opacity-100 mouse:opacity-0 mouse:group-hover/row:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        </div>
        <NoteInput key={note} note={note} title={item.title} onSave={(next) => update({ note: next })} />
        {kitType === 'kit' && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Segmented
              label={`How you carry ${item.title}`}
              className="lg:-mr-3 lg:origin-left lg:scale-90"
              value={worn ? 'worn' : 'pack'}
              onChange={(v) => update({ worn: v === 'worn' })}
              options={[
                { value: 'pack', label: 'In pack' },
                { value: 'worn', label: 'Worn' },
              ]}
            />
            <div className="ml-auto flex items-center tabular-nums">
              <Step icon={Minus} label={`One fewer ${item.title}`} disabled={quantity <= 1} onClick={() => update({ quantity: quantity - 1 })} />
              <span className="w-6 text-center" aria-label={`Quantity ${plural(quantity, 'item')}`}>
                {quantity}
              </span>
              <Step icon={Plus} label={`One more ${item.title}`} disabled={quantity >= 99} onClick={() => update({ quantity: quantity + 1 })} />
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

const Step = ({ icon: Icon, label, ...rest }: { icon: typeof Plus; label: string; disabled: boolean; onClick: () => void }) => (
  <button
    type="button"
    aria-label={label}
    className="grid size-9 place-items-center rounded-full text-ink-3 transition hover:bg-hover hover:text-ink active:scale-90 disabled:pointer-events-none disabled:opacity-30 lg:size-7"
    {...rest}
  >
    <Icon className="size-3.5" strokeWidth={2.2} />
  </button>
);

function NoteInput({ note, title, onSave }: { note: string; title: string; onSave: (note: string) => void }) {
  const [text, setText] = useState(note);
  return (
    <input
      value={text}
      maxLength={240}
      aria-label={`Note for ${title}`}
      placeholder="Add a note"
      enterKeyHint="done"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== note && onSave(text.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className="-ml-1.5 h-9 w-full lg:h-7 rounded-md bg-transparent px-1.5 text-[0.8125rem] text-ink-2 transition hover:bg-hover focus:bg-hover"
    />
  );
}
