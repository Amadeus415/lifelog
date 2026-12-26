import { ArrowUp, Camera, ChevronLeft, ChevronRight, CircleAlert, ImagePlus, LoaderCircle, PencilLine, RotateCw, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import { useAiStatus } from '../../hooks/useAi';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useLocation } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import type { Item, ItemFields } from '../../types';
import { readFilters } from '../../utils/filter';
import { cx, plural } from '../../utils/format';
import { ACCEPTED_PHOTOS, isPhoto, usablePhotos } from '../../utils/photos';
import { GooglePhotosIcon } from '../google/GooglePhotosIcon';
import { SectionPills } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { Field, FieldGroup } from '../ui/Controls';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';
import { ItemThumb } from '../ui/Photo';
import { TagInput } from '../ui/TagInput';
import { EMPTY_ITEM, ItemDetailFields } from './ItemFields';

const MAX_PER_ITEM = 12; // The server's limit for one request.
const UPLOADS_AT_ONCE = 3;

/** Photos on their way to becoming one item. */
interface Upload {
  id: number;
  files: File[];
  state: 'sending' | 'waiting' | 'failed';
}
let nextUpload = 1;

export function AddItemDialog({ files, onClose }: { files?: File[]; onClose: () => void }) {
  const { confirm } = useUI();
  const [typing, setTyping] = useState(false);
  const [dirty, setDirty] = useState(false);
  return (
    <Dialog
      label="Add items"
      onClose={onClose}
      canClose={() => !dirty || confirm({ title: 'Discard this item?', body: 'It hasn’t been saved yet.', confirmLabel: 'Discard' })}
      className="lg:w-[560px]"
    >
      {typing ? (
        <TypeItIn
          onDirty={setDirty}
          onBack={() => {
            setDirty(false);
            setTyping(false);
          }}
        />
      ) : (
        <FromPhotos initialFiles={files ?? []} onTypeItIn={() => setTyping(true)} />
      )}
    </Dialog>
  );
}

/** The sections being looked at: adding from Hiking most likely means a hiking item. */
function useCurrentSectionIds() {
  const { params } = useLocation();
  const { sections } = useCatalogue();
  const slugs = readFilters(params).sections;
  return sections.filter((s) => slugs.includes(s.slug)).map((s) => s.id);
}

/** Take or choose photos and that's it. Each shows up below, cleaning itself up and filling itself in. */
function FromPhotos({ initialFiles, onTypeItIn }: { initialFiles: File[]; onTypeItIn: () => void }) {
  const close = useCloseDialog();
  const { items, addFromPhotos } = useCatalogue();
  const { toast, openItem, openDialog } = useUI();
  const ai = useAiStatus();
  const sectionIds = useCurrentSectionIds();
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [choosing, setChoosing] = useState<File[]>([]);

  // Whatever wasn't here when this opened was added from here.
  const [before] = useState(() => new Set(items.map((i) => i.id)));
  const added = items.filter((i) => !before.has(i.id));
  const waiting = useRef<Upload[]>([]);
  const active = useRef(0);

  const pump = () => {
    while (active.current < UPLOADS_AT_ONCE && waiting.current.length) {
      const upload = waiting.current.shift()!;
      active.current += 1;
      void addFromPhotos(upload.files, sectionIds).then((item) => {
        active.current -= 1;
        setUploads((list) =>
          item && item !== 'waiting' ? list.filter((u) => u.id !== upload.id) : list.map((u) => (u.id === upload.id ? { ...u, state: item ?? 'failed' } : u)),
        );
        pump();
      });
    }
  };
  const send = (groups: File[][]) => {
    const next = groups.map((files) => ({ id: nextUpload++, files, state: 'sending' as const }));
    setUploads((list) => [...next, ...list]);
    waiting.current.push(...next);
    setChoosing([]);
    pump();
  };
  const retry = (upload: Upload) => {
    setUploads((list) => list.map((u) => (u.id === upload.id ? { ...u, state: 'sending' } : u)));
    waiting.current.push(upload);
    pump();
  };
  const receive = (files: File[]) => {
    const usable = usablePhotos(files, toast);
    if (usable.length === 1) send([usable]);
    else if (usable.length) setChoosing(usable);
  };

  const received = useRef(false);
  useEffect(() => {
    if (!received.current && initialFiles.length) receive(initialFiles);
    received.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const latest = useRef(receive);
  useEffect(() => {
    latest.current = receive;
  });
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])].filter(isPhoto);
      if (!files.length) return;
      event.preventDefault();
      latest.current(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const open = (item: Item) => {
    close();
    openItem(item.id, added.map((i) => i.id));
  };
  const count = uploads.length + added.length;
  const busy = uploads.some((u) => u.state === 'sending') || added.some((i) => i.intake === 'working');

  if (choosing.length) {
    return <OneOrMany files={choosing} onBack={() => setChoosing([])} onSeparate={() => send(choosing.map((f) => [f]))} onTogether={() => send([choosing])} />;
  }

  return (
    <>
      <DialogHeader title="Add items" />
      <DialogBody className={cx(!count && 'pb-safe')}>
        <Capture compact={count > 0} onFiles={receive}>
          Lifelog cleans up the photo, then names, tags and files the item. Lay several things out in one photo and each becomes its own item.
        </Capture>
        <Describe sectionIds={sectionIds} />
        <div className="mt-2 flex flex-wrap justify-center gap-x-1">
          <Button variant="ghost" className="!px-3" icon={GooglePhotosIcon} onClick={() => openDialog({ type: 'google-photos', initialSectionIds: sectionIds })}>
            Google Photos
          </Button>
          <Button variant="ghost" className="!px-3" icon={PencilLine} onClick={onTypeItIn}>
            Fill in a form
          </Button>
        </div>
        {ai && !ai.ready && (
          <p className="mt-3 rounded-xl bg-rail px-4 py-3 text-[0.8125rem] text-pretty text-ink-2">
            Photos will be cleaned up and descriptions kept as they are, but you’ll need to fill in the details yourself. {ai.reason}
          </p>
        )}
        {count > 0 && (
          <ul className="mt-4 divide-y border-t" aria-label="Just added">
            {uploads.map((upload) => (
              <li key={upload.id} className="flex items-center gap-4 py-3">
                <span className="aspect-[3/4] w-15 shrink-0 overflow-hidden rounded-lg bg-stage">
                  <Preview file={upload.files[0]!} />
                </span>
                {upload.state === 'waiting' ? (
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">Kept on this device</span>
                    <span className="text-[0.8125rem] text-ink-3">It uploads when Lifelog is back in reach.</span>
                  </span>
                ) : upload.state === 'failed' ? (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">Didn’t upload</span>
                      <span className="text-[0.8125rem] text-ink-3">The photo is still on your device.</span>
                    </span>
                    <Button icon={RotateCw} onClick={() => retry(upload)}>
                      Retry
                    </Button>
                  </>
                ) : (
                  <Step>Uploading</Step>
                )}
              </li>
            ))}
            {added.map((item) => (
              <li key={item.id}>
                <Added item={item} onOpen={() => open(item)} />
              </li>
            ))}
          </ul>
        )}
      </DialogBody>
      {count > 0 && (
        <DialogFooter>
          <p className="mr-auto text-[0.8125rem] text-pretty text-ink-3">{busy ? 'You can close this. It carries on by itself.' : added.length ? `${plural(added.length, 'item')} added` : ''}</p>
          <Button variant="primary" onClick={close} className="min-w-24">
            Done
          </Button>
        </DialogFooter>
      )}
    </>
  );
}

/** Type or dictate what it is. Phones and laptops both dictate into any text field, so there's no recorder of our own. */
function Describe({ sectionIds }: { sectionIds: string[] }) {
  const { addFromWords } = useCatalogue();
  const { toast } = useUI();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    const item = await addFromWords(text.trim(), sectionIds);
    setSending(false);
    if (!item) return; // Already reported; the words stay so they can be sent again.
    setText('');
    if (item === 'waiting') toast('Kept on this device. It’s added when Lifelog is back in reach.');
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-5">
      <div className="flex items-end gap-2 rounded-3xl border border-line-strong bg-canvas py-1 pr-1 pl-4 transition focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/10">
        <textarea
          rows={1}
          value={text}
          readOnly={sending}
          maxLength={2000}
          enterKeyHint="send"
          aria-label="Describe what to add"
          placeholder="Navy sweatpants, medium"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void submit();
          }}
          className="[field-sizing:content] max-h-32 min-w-0 flex-1 resize-none self-center bg-transparent py-1.5"
        />
        <button
          type="submit"
          aria-label="Add from description"
          title="Add"
          disabled={!text.trim() || sending}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition active:scale-90 disabled:opacity-35 lg:size-9"
        >
          {sending ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowUp className="size-5" strokeWidth={2.2} />}
        </button>
      </div>
      <p className="mt-2 text-center text-[0.8125rem] text-pretty text-ink-3">Or describe it. To say it out loud, use the microphone on your keyboard.</p>
    </form>
  );
}

function Added({ item, onOpen }: { item: Item; onOpen: () => void }) {
  const working = item.intake === 'working';
  return (
    <button type="button" onClick={onOpen} disabled={working} className="group flex w-full items-center gap-4 py-3 text-left disabled:cursor-default">
      <ItemThumb item={item} className="aspect-[3/4] w-15 rounded-lg" />
      {working ? (
        <Step>{!item.photos.length ? `Filing “${item.title}”` : item.primaryPhoto?.look === 'clean' ? 'Working out what it is' : 'Cleaning up the photo'}</Step>
      ) : (
        <>
          <span className="min-w-0 flex-1 animate-[fade-in_0.4s]">
            <span className="block truncate font-medium">{item.title}</span>
            {item.intake === 'failed' ? (
              <span className="flex items-start gap-1.5 text-[0.8125rem] text-ink-2">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-danger" /> Needs a name and details
              </span>
            ) : (
              <>
                <span className="block truncate text-[0.8125rem] text-ink-2">{[item.brand, item.color].filter(Boolean).join(', ')}</span>
                <span className="block truncate text-[0.8125rem] text-ink-3">{item.sections.map((s) => s.name).join(', ') || 'No section yet'}</span>
              </>
            )}
          </span>
          <ChevronRight className="size-4 shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-ink" />
        </>
      )}
    </button>
  );
}

const Step = ({ children }: { children: string }) => (
  <span className="flex min-w-0 flex-1 items-center gap-2 text-ink-2" role="status">
    <LoaderCircle className="size-4 shrink-0 animate-spin text-accent" /> <span className="line-clamp-2">{children}</span>
  </span>
);

/** Camera and library on a phone; a drop target on a laptop. Shrinks once there's something to show below. */
export function Capture({ compact = false, onFiles, children }: { compact?: boolean; onFiles: (files: File[]) => void; children: ReactNode }) {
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
        onFiles([...(e.target.files ?? [])]);
        e.target.value = '';
      }}
    />
  );

  return (
    <div
      onDragOver={(e) => {
        if (!carriesFiles(e)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!carriesFiles(e)) return;
        e.preventDefault();
        onFiles([...e.dataTransfer.files]);
      }}
    >
      {input(library, { multiple: true })}
      {input(camera, { capture: 'environment' })}

      <div className="grid grid-cols-2 gap-3 lg:hidden">
        <BigButton primary icon={Camera} compact={compact} onClick={() => camera.current?.click()}>
          {compact ? 'Take another' : 'Take photo'}
        </BigButton>
        <BigButton icon={ImagePlus} compact={compact} onClick={() => library.current?.click()}>
          Choose photos
        </BigButton>
      </div>

      <button
        type="button"
        autoFocus
        onClick={() => library.current?.click()}
        className={cx(
          'flex w-full flex-col items-center justify-center rounded-2xl border border-dashed transition max-lg:hidden',
          compact ? 'h-24' : 'h-56',
          over ? 'border-accent bg-wash' : 'border-line-strong bg-canvas hover:border-accent',
        )}
      >
        {!compact && <ImagePlus className="mb-4 size-8 text-accent" strokeWidth={1.4} />}
        <span className="font-medium">Drop{compact ? ' more' : ''} photos here, or click to choose</span>
      </button>

      {!compact && (
        <p className="mx-auto mt-4 max-w-sm text-center text-[0.8125rem] text-pretty text-ink-3">
          {children}
        </p>
      )}
    </div>
  );
}

const BigButton = ({ icon: Icon, primary, compact, onClick, children }: { icon: LucideIcon; primary?: boolean; compact: boolean; onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    onClick={onClick}
    className={cx(
      'flex items-center justify-center gap-2.5 rounded-2xl font-medium transition duration-150 active:scale-[0.97]',
      compact ? 'h-14' : 'h-32 flex-col',
      primary ? 'bg-accent text-on-accent' : 'border border-line-strong bg-canvas',
    )}
  >
    <Icon className={compact ? 'size-5' : 'size-7'} strokeWidth={1.6} />
    {children}
  </button>
);

/** The one thing worth asking about several photos. */
function OneOrMany({ files, onBack, onSeparate, onTogether }: { files: File[]; onBack: () => void; onSeparate: () => void; onTogether: () => void }) {
  return (
    <>
      <DialogHeader title={plural(files.length, 'photo')} />
      <DialogBody>
        <div className="grid grid-cols-4 gap-2 lg:grid-cols-6">
          {files.map((file, i) => (
            <span key={i} className="aspect-[3/4] overflow-hidden rounded-lg bg-stage">
              <Preview file={file} />
            </span>
          ))}
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" icon={ChevronLeft} onClick={onBack} className="mr-auto !px-3 max-lg:hidden">
          Back
        </Button>
        <Button
          onClick={onTogether}
          disabled={files.length > MAX_PER_ITEM}
          title={files.length > MAX_PER_ITEM ? `An item can start with up to ${MAX_PER_ITEM} photos` : undefined}
          className="max-lg:h-12 max-lg:flex-1"
        >
          All one item
        </Button>
        <Button variant="primary" autoFocus onClick={onSeparate} className="max-lg:h-12 max-lg:flex-1">
          {files.length} separate items
        </Button>
      </DialogFooter>
    </>
  );
}

/** For something with no photo yet. */
function TypeItIn({ onDirty, onBack }: { onDirty: (dirty: boolean) => void; onBack: () => void }) {
  const close = useCloseDialog();
  const { tags, createItem } = useCatalogue();
  const { toast, openItem } = useUI();
  const sectionIds = useCurrentSectionIds();
  const [fields, setFields] = useState<ItemFields>({ ...EMPTY_ITEM, sectionIds });
  const [saving, setSaving] = useState(false);
  const ready = fields.title.trim() !== '';
  const change = (patch: Partial<ItemFields>) => {
    setFields((f) => ({ ...f, ...patch }));
    onDirty(true);
  };

  const save = async () => {
    setSaving(true);
    const item = await createItem(fields);
    setSaving(false);
    if (!item) return;
    toast(`Added ${item.title}`, { action: { label: 'View', onClick: () => openItem(item.id) } });
    close();
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !saving) void save();
      }}
    >
      <DialogHeader title="Add without a photo" />
      <DialogBody className="space-y-6">
        <Field label="Title">
          <input className="field" autoFocus required maxLength={140} placeholder="What is it?" value={fields.title} onChange={(e) => change({ title: e.target.value })} />
        </Field>
        <FieldGroup label="Sections">
          <SectionPills allowNew value={fields.sectionIds} onChange={(next) => change({ sectionIds: next })} />
        </FieldGroup>
        <ItemDetailFields value={fields} onChange={change} />
        <FieldGroup label="Tags">
          <TagInput value={fields.tags} suggestions={tags} onChange={(next) => change({ tags: next })} />
        </FieldGroup>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" icon={ChevronLeft} onClick={onBack} className="mr-auto !px-3">
          Back
        </Button>
        <Button variant="primary" type="submit" disabled={!ready} busy={saving} className="min-w-28">
          Save item
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Shows a photo from disk before it's uploaded. */
function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  // Not every browser can draw HEIC; the plain backdrop stands in.
  return url && <img src={url} alt="" draggable={false} className="size-full object-cover" onError={(e) => (e.currentTarget.hidden = true)} />;
}
