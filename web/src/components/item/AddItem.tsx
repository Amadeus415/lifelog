import { Camera, ChevronDown, ImagePlus, Images, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { useLocation } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Item, ItemFields } from '../../types';
import { readFilters } from '../../utils/filter';
import { cx, plural, titleFromFilename } from '../../utils/format';
import { ACCEPTED_PHOTOS, usablePhotos } from '../../utils/photos';
import { SectionPills } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { Field, FieldGroup, Segmented } from '../ui/Controls';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';
import { TagInput } from '../ui/TagInput';
import { ItemDetailFields } from './ItemFields';

interface Shot {
  id: number;
  file: File;
  /** Only used when each photo becomes its own item. */
  title: string;
}

const EMPTY: ItemFields = {
  title: '', notes: '', brand: '', color: '', size: '', weightGrams: null, season: 'all-season', tags: [], sectionIds: [],
};
const MAX_PER_ITEM = 12; // The server's limit for one request.
const UNTITLED = 'Untitled item';

let nextShot = 1;
const toShots = (files: File[]): Shot[] => files.map((file) => ({ id: nextShot++, file, title: titleFromFilename(file.name) }));

export function AddItemDialog({ files, onClose }: { files?: File[]; onClose: () => void }) {
  const { confirm } = useUI();
  const [dirty, setDirty] = useState(false);
  return (
    <Dialog
      label="Add item"
      onClose={onClose}
      canClose={() => !dirty || confirm({ title: 'Discard this item?', body: 'It hasn’t been saved yet.', confirmLabel: 'Discard' })}
      className="lg:w-[880px]"
    >
      <Body initialFiles={files ?? []} onDirty={setDirty} />
    </Dialog>
  );
}

function Body({ initialFiles, onDirty }: { initialFiles: File[]; onDirty: (dirty: boolean) => void }) {
  const close = useCloseDialog();
  const { params } = useLocation();
  const { sections, tags, createItem } = useCatalogue();
  const { toast, openItem } = useUI();
  const isDesktop = useIsDesktop();

  const [shots, setShots] = useState<Shot[]>(() => toShots(initialFiles));
  const [separate, setSeparate] = useState(false);
  const [showDetails, setShowDetails] = useState(isDesktop);
  const [saving, setSaving] = useState<{ done: number; of: number } | null>(null);
  const [round, setRound] = useState(0);
  // Adding while looking at Hiking most likely means a hiking item.
  const [fields, setFields] = useState<ItemFields>(() => {
    const slugs = readFilters(params).sections;
    return { ...EMPTY, sectionIds: sections.filter((s) => slugs.includes(s.slug)).map((s) => s.id) };
  });
  const change = (patch: Partial<ItemFields>) => setFields((f) => ({ ...f, ...patch }));

  const batch = separate && shots.length > 1;
  const suggested = shots[0]?.title || UNTITLED;
  const ready = shots.length > 0 || fields.title.trim() !== '';

  useEffect(() => onDirty(ready), [ready, onDirty]);

  const addFiles = (incoming: File[]) => {
    const usable = usablePhotos(incoming, toast);
    setShots((current) => [...current, ...toShots(usable)]);
  };

  const saveOne = async (): Promise<Item | null> => {
    if (shots.length > MAX_PER_ITEM) {
      toast(`An item can start with up to ${MAX_PER_ITEM} photos. Remove a few, or make separate items.`, { tone: 'error' });
      return null;
    }
    setSaving({ done: 0, of: 1 });
    const item = await createItem({ ...fields, title: fields.title.trim() || suggested }, shots.map((s) => s.file));
    setSaving(null);
    return item;
  };

  const saveBatch = async () => {
    let done = 0;
    setSaving({ done, of: shots.length });
    // Reversed, so the first photo ends up newest and leads the grid.
    for (const shot of [...shots].reverse()) {
      const item = await createItem({ ...fields, title: shot.title.trim() || UNTITLED }, [shot.file]);
      if (!item) break;
      done += 1;
      setSaving({ done, of: shots.length });
      setShots((list) => list.filter((s) => s.id !== shot.id));
    }
    setSaving(null);
    if (done) toast(`Added ${plural(done, 'item')}`);
    if (done === shots.length) close();
  };

  const save = async (another: boolean) => {
    if (batch) return saveBatch();
    const item = await saveOne();
    if (!item) return;
    toast(`Added ${item.title}`, { action: { label: 'View', onClick: () => openItem(item.id) } });
    if (!another) return close();
    setShots([]);
    setFields({ ...EMPTY, sectionIds: fields.sectionIds });
    setRound((n) => n + 1);
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !saving) void save(false);
      }}
    >
      <DialogHeader title="Add item" />
      <DialogBody className={cx(!batch && 'lg:grid lg:grid-cols-[320px_1fr] lg:gap-8')} key={round}>
        <div className="space-y-3">
          {shots.length > 1 && (
            <Segmented
              label="What these photos are"
              className="flex w-full"
              value={separate ? 'separate' : 'one'}
              onChange={(v) => setSeparate(v === 'separate')}
              options={[
                { value: 'one', label: 'One item' },
                { value: 'separate', label: `${shots.length} separate items` },
              ]}
            />
          )}
          {batch ? (
            <BatchList shots={shots} onChange={setShots} onAdd={addFiles} disabled={saving !== null} />
          ) : (
            <PhotoTray shots={shots} onChange={setShots} onAdd={addFiles} />
          )}
        </div>

        <div className="mt-6 space-y-6 lg:mt-0" style={batch ? { marginTop: '1.5rem' } : undefined}>
          <FieldGroup label={batch ? 'Sections for all of them' : 'Sections'}>
            <p className="-mt-1 mb-2.5 text-[0.8125rem] text-ink-3">Pick every one it belongs in, such as Hiking and Fishing.</p>
            <SectionPills allowNew value={fields.sectionIds} onChange={(sectionIds) => change({ sectionIds })} />
          </FieldGroup>

          {batch ? (
            <FieldGroup label="Tags for all of them">
              <TagInput value={fields.tags} suggestions={tags} onChange={(next) => change({ tags: next })} />
            </FieldGroup>
          ) : (
            <>
              <Field label="Title">
                <input
                  className="field"
                  maxLength={140}
                  autoFocus={isDesktop && shots.length > 0}
                  required={!shots.length}
                  placeholder={shots.length ? suggested : 'What is it?'}
                  value={fields.title}
                  onChange={(e) => change({ title: e.target.value })}
                />
              </Field>
              <div>
                <button
                  type="button"
                  aria-expanded={showDetails}
                  onClick={() => setShowDetails((open) => !open)}
                  className="flex h-9 items-center gap-1.5 rounded font-medium text-ink-2 hover:text-ink"
                >
                  <ChevronDown className={cx('size-4 transition-transform duration-200', !showDetails && '-rotate-90')} />
                  Details
                  {!showDetails && <span className="font-normal text-ink-3">brand, weight, season, tags, notes</span>}
                </button>
                {showDetails && (
                  <div className="mt-3 space-y-4">
                    <ItemDetailFields value={fields} onChange={change} />
                    <FieldGroup label="Tags">
                      <TagInput value={fields.tags} suggestions={tags} onChange={(next) => change({ tags: next })} />
                    </FieldGroup>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        {!batch && (
          <Button variant="ghost" className="mr-auto" disabled={!ready || saving !== null} onClick={() => void save(true)}>
            Save and add another
          </Button>
        )}
        <Button variant="primary" type="submit" disabled={!ready} busy={saving !== null} className="min-w-28">
          {saving && saving.of > 1 ? `Saving ${saving.done + 1} of ${saving.of}` : batch ? `Save ${shots.length} items` : 'Save item'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Opens the camera or the photo library, or takes files dropped on it. */
function usePhotoSource(onAdd: (files: File[]) => void) {
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const carriesFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');

  const input = (ref: typeof library, extra: { capture?: 'environment'; multiple?: boolean }) => (
    <input
      ref={ref}
      type="file"
      accept={ACCEPTED_PHOTOS}
      hidden
      {...extra}
      onChange={(e) => {
        onAdd([...(e.target.files ?? [])]);
        e.target.value = '';
      }}
    />
  );

  return {
    over,
    openLibrary: () => library.current?.click(),
    openCamera: () => camera.current?.click(),
    inputs: (
      <>
        {input(library, { multiple: true })}
        {input(camera, { capture: 'environment' })}
      </>
    ),
    dropProps: {
      onDragOver: (e: DragEvent) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false);
        if (!carriesFiles(e)) return;
        e.preventDefault();
        onAdd([...e.dataTransfer.files]);
      },
    },
  };
}

interface TrayProps {
  shots: Shot[];
  onChange: (update: (shots: Shot[]) => Shot[]) => void;
  onAdd: (files: File[]) => void;
}

/** The first photo is the cover. Click or drag another into its place. */
function PhotoTray({ shots, onChange, onAdd }: TrayProps) {
  const source = usePhotoSource(onAdd);
  const dragging = useRef<number | null>(null);

  const move = (id: number, to: number) =>
    onChange((list) => {
      const from = list.findIndex((s) => s.id === id);
      if (from < 0 || from === to) return list;
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  if (!shots.length) {
    return (
      <div {...source.dropProps}>
        {source.inputs}
        <div
          className={cx(
            'flex flex-col items-center justify-center rounded-2xl border border-dashed px-5 py-8 text-center transition lg:aspect-[3/4]',
            source.over ? 'border-accent bg-wash' : 'border-line-strong bg-canvas',
          )}
        >
          <Images className="mb-3 size-8 text-accent" strokeWidth={1.4} />
          <p className="font-medium max-lg:hidden">Drop photos here</p>
          <p className="mt-1 mb-5 text-[0.8125rem] text-ink-3">Add several for one item, or one each for many.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" icon={Camera} className="lg:hidden" onClick={source.openCamera}>
              Take photo
            </Button>
            <Button icon={ImagePlus} onClick={source.openLibrary}>
              Choose photos
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div {...source.dropProps}>
      {source.inputs}
      <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5 lg:mx-0 lg:grid lg:grid-cols-4 lg:px-0">
        {shots.map((shot, i) => (
          <div
            key={shot.id}
            draggable
            onDragStart={(e) => {
              dragging.current = shot.id;
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => (dragging.current = null)}
            onDragOver={(e) => {
              if (dragging.current === null) return;
              e.preventDefault();
              move(dragging.current, i);
            }}
            className={cx(
              'relative aspect-[3/4] shrink-0 overflow-hidden rounded-xl bg-stage max-lg:h-52',
              i === 0 ? 'lg:col-span-4' : 'max-lg:self-end max-lg:!h-40 lg:rounded-lg',
            )}
          >
            <button
              type="button"
              className="size-full"
              disabled={i === 0}
              title={i === 0 ? undefined : 'Make this the cover'}
              aria-label={i === 0 ? 'Cover photo' : `Make photo ${i + 1} the cover`}
              onClick={() => move(shot.id, 0)}
            >
              <Preview file={shot.file} />
            </button>
            {i === 0 && shots.length > 1 && (
              <span className="absolute bottom-2 left-2 rounded-full bg-black/50 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">Cover</span>
            )}
            <RemoveButton onClick={() => onChange((list) => list.filter((s) => s.id !== shot.id))} />
          </div>
        ))}
        <AddTile onClick={source.openLibrary} label="Add photos" className="aspect-[3/4] max-lg:h-40 max-lg:self-end">
          <ImagePlus className="size-5" strokeWidth={1.7} />
        </AddTile>
        <AddTile onClick={source.openCamera} label="Take another photo" className="aspect-[3/4] max-lg:h-40 max-lg:self-end lg:hidden">
          <Camera className="size-5" strokeWidth={1.7} />
        </AddTile>
      </div>
    </div>
  );
}

function BatchList({ shots, onChange, onAdd, disabled }: TrayProps & { disabled: boolean }) {
  const source = usePhotoSource(onAdd);
  return (
    <div {...source.dropProps} className="grid gap-x-6 gap-y-3 lg:grid-cols-2">
      {source.inputs}
      {shots.map((shot) => (
        <div key={shot.id} className="flex items-center gap-3">
          <div className="aspect-[3/4] w-14 shrink-0 overflow-hidden rounded-lg bg-stage">
            <Preview file={shot.file} />
          </div>
          <input
            className="field"
            aria-label="Title"
            placeholder={UNTITLED}
            maxLength={140}
            disabled={disabled}
            value={shot.title}
            onChange={(e) => onChange((list) => list.map((s) => (s.id === shot.id ? { ...s, title: e.target.value } : s)))}
          />
          <button
            type="button"
            aria-label="Remove photo"
            disabled={disabled}
            onClick={() => onChange((list) => list.filter((s) => s.id !== shot.id))}
            className="grid size-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <AddTile onClick={source.openLibrary} label="Add more photos" className="h-[4.65rem] gap-2">
        <ImagePlus className="size-4" /> Add more
      </AddTile>
    </div>
  );
}

const AddTile = ({ children, label, className, onClick }: { children: ReactNode; label: string; className?: string; onClick: () => void }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className={cx(
      'flex shrink-0 items-center justify-center rounded-lg border border-dashed border-line-strong text-ink-3 transition hover:border-accent hover:text-accent',
      className,
    )}
  >
    {children}
  </button>
);

const RemoveButton = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    aria-label="Remove photo"
    onClick={onClick}
    className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/70"
  >
    <X className="size-3.5" strokeWidth={2.4} />
  </button>
);

/** Shows a photo from disk before it's uploaded. */
function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url && <img src={url} alt="" draggable={false} className="size-full animate-[fade-in_0.3s] object-cover" />;
}
