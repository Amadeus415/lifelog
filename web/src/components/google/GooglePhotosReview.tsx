import { Check } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../../api/client';
import { useCatalogue } from '../../hooks/useCatalogue';
import { refreshGooglePhotos } from '../../hooks/useGooglePhotos';
import { useUI } from '../../hooks/useUI';
import type { GooglePhotosImport, ItemFields, PickedMedia } from '../../types';
import { cx, plural, titleFromFilename } from '../../utils/format';
import { ItemDetailFields } from '../item/ItemFields';
import { SectionPills } from '../sections/SectionPills';
import { Button } from '../ui/Button';
import { Disclosure, Field, FieldGroup, Segmented } from '../ui/Controls';
import { DialogBody, DialogFooter, useCloseDialog } from '../ui/Dialog';
import { Photo } from '../ui/Photo';
import { TagInput } from '../ui/TagInput';

const UNTITLED = 'Untitled item';

interface ReviewProps {
  sessionId: string;
  media: PickedMedia;
  /** Optional album or source title shown in the header. */
  sourceTitle?: string | null;
  /** Label for going back to pick another set of photos. */
  restartLabel?: string;
  /** Set when the photos join an existing item. */
  itemId?: string;
  fields: ItemFields;
  onChange: (patch: Partial<ItemFields>) => void;
  onRestart: () => void;
  onImporting: (on: boolean) => void;
  onImported?: () => void;
}

const isSyntheticName = (filename: string) => /^photo-\d+\.[a-z0-9]+$/i.test(filename);

export function GooglePhotosReview({
  sessionId,
  media,
  sourceTitle,
  restartLabel = 'Pick different photos',
  itemId,
  fields,
  onChange,
  onRestart,
  onImporting,
  onImported,
}: ReviewProps) {
  const close = useCloseDialog();
  const { itemsById, tags, refresh } = useCatalogue();
  const { toast, openItem } = useUI();
  const alreadyCount = media.mediaItems.filter((photo) => photo.alreadyImported).length;
  const hasNew = alreadyCount < media.mediaItems.length;
  const [picked, setPicked] = useState(() =>
    media.mediaItems.map((photo) => ({
      photo,
      on: !photo.alreadyImported,
      title: isSyntheticName(photo.filename) ? '' : titleFromFilename(photo.filename),
    })),
  );
  // A title typed beforehand describes one thing.
  const [separate, setSeparate] = useState(!fields.title.trim());
  const [showDetails, setShowDetails] = useState(false);
  const [busy, setBusy] = useState(false);

  const item = itemId ? itemsById.get(itemId) : undefined;
  const chosen = picked.filter((p) => p.on);
  const count = chosen.length;
  const batch = !itemId && separate && count > 1;
  const suggested = chosen[0]?.title || UNTITLED;
  const update = (id: string, patch: Partial<(typeof picked)[number]>) =>
    setPicked((list) => list.map((p) => (p.photo.id === id ? { ...p, ...patch } : p)));
  const selectAll = () => setPicked((list) => list.map((p) => ({ ...p, on: true })));
  const selectNewOnly = () => setPicked((list) => list.map((p) => ({ ...p, on: !p.photo.alreadyImported })));

  const request = (): GooglePhotosImport => {
    const mediaItems = chosen.map((p) => ({ id: p.photo.id }));
    if (itemId) return { mode: 'attach_to_item', itemId, mediaItems };
    if (!batch) return { mode: 'one_item', ...fields, title: fields.title.trim() || suggested, mediaItems };
    return {
      mode: 'separate_items',
      // Only what the form shows for a batch applies to all of them.
      notes: '', brand: '', color: '', size: '', weightGrams: null, season: 'all-season',
      tags: fields.tags,
      sectionIds: fields.sectionIds,
      mediaItems: chosen.map((p) => ({ id: p.photo.id, title: p.title.trim() || UNTITLED })),
    };
  };

  const run = async () => {
    setBusy(true);
    onImporting(true);
    try {
      const { items, importedCount } = await api.googlePhotos.import(sessionId, request());
      await refresh();
      const only = items.length === 1 ? items[0] : undefined;
      if (itemId) toast(`Added ${plural(importedCount, 'photo')} to ${only?.title ?? 'the item'}`);
      else
        toast(
          `Imported ${plural(items.length, 'item')} from Google Photos`,
          only && { action: { label: 'View', onClick: () => openItem(only.id) } },
        );
      onImported?.();
      close(); // Still "importing", so closing leaves the finished session to the server.
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Those photos didn’t import. Try again.', { tone: 'error' });
      if (err instanceof ApiError && err.status === 401) void refreshGooglePhotos();
      setBusy(false);
      onImporting(false);
    }
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        if (count && !busy) void run();
      }}
    >
      <DialogBody>
        <fieldset disabled={busy} className="contents">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div className="min-w-0">
              {sourceTitle && <p className="mb-0.5 truncate text-[0.8125rem] font-medium text-ink-3">{sourceTitle}</p>}
              <p className="font-medium tabular-nums" aria-live="polite">
                {count === picked.length ? plural(count, 'photo') : `${count} of ${picked.length} photos`}
                {item && <span className="font-normal text-ink-2"> for {item.title}</span>}
              </p>
              {alreadyCount > 0 && (
                <p className="mt-0.5 text-[0.8125rem] text-ink-3">
                  {hasNew
                    ? `${plural(alreadyCount, 'photo')} already in Lifelog ${alreadyCount === 1 ? 'was' : 'were'} unchecked.`
                    : 'All photos in this link were already imported. Select any to import again.'}{' '}
                  <button
                    type="button"
                    onClick={count === picked.length && hasNew ? selectNewOnly : selectAll}
                    className="font-medium text-accent hover:underline"
                  >
                    {count === picked.length && hasNew ? 'New only' : 'Select all'}
                  </button>
                </p>
              )}
              {media.skippedVideosCount > 0 && (
                <p className="mt-0.5 text-[0.8125rem] text-ink-3">
                  {media.skippedVideosCount === 1 ? '1 video was' : `${media.skippedVideosCount} videos were`} skipped. Lifelog catalogues photos.
                </p>
              )}
            </div>
            <button type="button" onClick={onRestart} className="shrink-0 font-medium text-accent hover:underline">
              {restartLabel}
            </button>
          </div>

          {!itemId && count > 1 && (
            <Segmented
              label="What these photos are"
              className="mb-5 flex w-full lg:w-96"
              value={separate ? 'separate' : 'one'}
              onChange={(v) => setSeparate(v === 'separate')}
              options={[
                { value: 'separate', label: `${count} separate items` },
                { value: 'one', label: 'One item' },
              ]}
            />
          )}

          <div className={cx('grid gap-x-3', batch ? 'grid-cols-2 gap-y-5 lg:grid-cols-4 lg:gap-x-4' : itemId ? 'grid-cols-3 gap-y-3' : 'grid-cols-3 gap-y-3 lg:grid-cols-6')}>
            {picked.map(({ photo, on, title }, i) => (
              <div key={photo.id} className="min-w-0">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  aria-label={title || `Photo ${i + 1}`}
                  onClick={() => update(photo.id, { on: !on })}
                  className="relative block aspect-[3/4] w-full overflow-hidden rounded-xl bg-stage"
                >
                  <span className={cx('block size-full transition duration-200', !on && 'scale-[0.88] overflow-hidden rounded-lg opacity-40 grayscale')}>
                    <Photo src={photo.previewUrl} />
                  </span>
                  <span
                    className={cx(
                      'absolute top-2.5 left-2.5 grid size-5.5 place-items-center rounded-full border-2 shadow-sm transition',
                      on ? 'border-accent bg-accent text-on-accent' : 'border-white bg-black/20 text-transparent',
                    )}
                  >
                    <Check className="size-3.5" strokeWidth={3.2} />
                  </span>
                  {photo.alreadyImported && (
                    <span className="absolute right-2 bottom-2 rounded-full bg-black/60 px-2 py-0.5 text-[0.6875rem] font-medium text-white backdrop-blur-sm">
                      Imported
                    </span>
                  )}
                  {!itemId && !batch && count > 1 && photo === chosen[0]?.photo && (
                    <span className="absolute bottom-2 left-2 rounded-full bg-black/50 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm">Cover</span>
                  )}
                </button>
                {batch && (
                  <input
                    className={cx('field mt-2', !on && 'opacity-40')}
                    aria-label={`Title for photo ${i + 1}`}
                    placeholder={UNTITLED}
                    maxLength={140}
                    disabled={!on}
                    value={title}
                    onChange={(e) => update(photo.id, { title: e.target.value })}
                  />
                )}
              </div>
            ))}
          </div>

          {!itemId && (
            <div className="mt-7 space-y-6">
              {!batch && (
                <Field label="Title">
                  <input className="field" maxLength={140} placeholder={suggested} value={fields.title} onChange={(e) => onChange({ title: e.target.value })} />
                </Field>
              )}
              <FieldGroup label={batch ? 'Sections for all of them' : 'Sections'}>
                <p className="-mt-1 mb-2.5 text-[0.8125rem] text-ink-3">Pick every one it belongs in, such as Hiking and Fishing.</p>
                <SectionPills allowNew value={fields.sectionIds} onChange={(sectionIds) => onChange({ sectionIds })} />
              </FieldGroup>
              <FieldGroup label={batch ? 'Tags for all of them' : 'Tags'}>
                <TagInput value={fields.tags} suggestions={tags} onChange={(next) => onChange({ tags: next })} />
              </FieldGroup>
              {!batch && (
                <Disclosure label="Details" hint="brand, weight, season, notes" open={showDetails} onToggle={() => setShowDetails((open) => !open)}>
                  <ItemDetailFields value={fields} onChange={onChange} />
                </Disclosure>
              )}
            </div>
          )}
        </fieldset>
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" type="submit" disabled={!count} busy={busy} className="max-w-full min-w-28 !shrink">
          <span className="truncate">
            {busy
              ? `Importing ${plural(count, 'photo')}`
              : itemId
                ? `Add ${plural(count, 'photo')} to ${item?.title ?? 'item'}`
                : `Import ${batch ? `${count} items` : 'item'}`}
          </span>
        </Button>
      </DialogFooter>
    </form>
  );
}
