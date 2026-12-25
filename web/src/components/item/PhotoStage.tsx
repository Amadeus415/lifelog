import { ChevronLeft, ChevronRight, Heart, ImagePlus, LoaderCircle, RotateCw, SlidersHorizontal, Star, Trash2, Undo2, WandSparkles } from 'lucide-react';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentProps, type Ref, type TouchEvent } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useUI } from '../../hooks/useUI';
import type { Item, Photo as PhotoType } from '../../types';
import { ACCEPTED_PHOTOS, usablePhotos } from '../../utils/photos';
import { haptic } from '../../utils/device';
import { cx } from '../../utils/format';
import { sectionIcon } from '../../utils/sections';
import { GooglePhotosIcon } from '../google/GooglePhotosIcon';
import { Button, IconButton } from '../ui/Button';
import { Menu, MenuDivider, MenuItem } from '../ui/Menu';
import { Photo } from '../ui/Photo';

export interface StageHandle {
  /** Moves by one photo. False when there isn't another in that direction. */
  step: (by: -1 | 1) => boolean;
}

interface PhotoStageProps {
  item: Item;
  ref: Ref<StageHandle>;
  onStep: (by: -1 | 1) => void;
  /** Straight to the next item, whatever photo is showing. */
  onStepItem: (by: -1 | 1) => void;
  canStep: { back: boolean; forward: boolean };
}

/** Swipe on touch, arrows on a laptop, double-tap to favorite. */
export function PhotoStage({ item, ref, onStep, onStepItem, canStep }: PhotoStageProps) {
  const { addPhotos, removePhoto, restylePhoto, updateItem } = useCatalogue();
  const { confirm, toast, openDialog } = useUI();
  const strip = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [index, setIndex] = useState(() => Math.max(0, item.photos.findIndex((p) => p.id === item.primaryPhotoId)));
  const [uploading, setUploading] = useState(false);
  const [restyling, setRestyling] = useState(false);
  const [burst, setBurst] = useState(0);

  const { photos } = item;
  const at = Math.min(index, Math.max(0, photos.length - 1));
  const photo = photos[at];

  const show = useCallback((to: number, behavior: ScrollBehavior = 'smooth') => {
    const el = strip.current;
    if (el) el.scrollTo({ left: to * el.clientWidth, behavior });
    setIndex(to);
  }, []);

  // Open on the cover, wherever it sits in the strip.
  useEffect(() => {
    show(at, 'instant');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    step: (by) => {
      if (!photos[at + by]) return false;
      show(at + by);
      return true;
    },
  }));

  const upload = async (files: File[]) => {
    const usable = usablePhotos(files, toast);
    if (!usable.length) return;
    setUploading(true);
    const first = photos.length;
    const ok = await addPhotos(item.id, usable.slice(0, 12));
    setUploading(false);
    if (!ok) return;
    toast(usable.length === 1 ? 'Photo added' : `${usable.length} photos added`);
    requestAnimationFrame(() => show(first));
  };

  const favorite = () => {
    setBurst((n) => n + 1);
    haptic();
    if (!item.favorite) void updateItem(item.id, { favorite: true });
  };

  // Swiping past the first or last photo carries on to the next item. The far left is iOS's Back gesture.
  // Also handles touch double-tap to favorite, since iOS WebKit doesn't reliably fire dblclick on divs.
  const touch = useRef<{ x: number; y: number; first: boolean; last: boolean } | null>(null);
  const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const touchFavoritedAt = useRef(0);
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, [role=menu]')) {
      touch.current = null;
      return;
    }
    const { clientX: x, clientY: y } = event.touches[0]!;
    const el = strip.current;
    const left = el?.scrollLeft ?? 0;
    touch.current =
      event.touches.length > 1 || x < 32 ? null : { x, y, first: left < 2, last: !el || left > el.scrollWidth - el.clientWidth - 2 };
  };
  const onTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const from = touch.current;
    touch.current = null;
    if (!from) return;
    const end = event.changedTouches[0]!;
    const dx = end.clientX - from.x;
    const dy = end.clientY - from.y;
    if (Math.abs(dx) < 14 && Math.abs(dy) < 14 && photos.length) {
      const now = event.timeStamp;
      const prev = lastTap.current;
      if (prev && now - prev.at < 320 && Math.hypot(end.clientX - prev.x, end.clientY - prev.y) < 44) {
        lastTap.current = null;
        touchFavoritedAt.current = Date.now();
        favorite();
      } else {
        lastTap.current = { x: end.clientX, y: end.clientY, at: now };
      }
      return;
    }
    if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    if (dx > 0 && from.first && canStep.back) {
      haptic();
      onStepItem(-1);
    }
    if (dx < 0 && from.last && canStep.forward) {
      haptic();
      onStepItem(1);
    }
  };

  const openPicker = () => picker.current?.click();
  const openGooglePhotos = () => {
    const first = photos.length;
    openDialog({ type: 'google-photos', itemId: item.id, onImported: () => requestAnimationFrame(() => show(first)) });
  };

  const addButton = (props: ComponentProps<'button'>) => (
    <button
      type="button"
      aria-label="Add photo"
      title="Add photo"
      disabled={uploading}
      className={cx(
        'flex shrink-0 items-center justify-center gap-2 text-[#13343b] transition hover:bg-white dark:text-white dark:hover:bg-white/15',
        photos.length > 1 ? 'h-12 w-9 rounded-md' : 'h-10 rounded-full px-4 text-[0.8125rem] font-medium lg:h-9',
      )}
      {...props}
    >
      {uploading ? <LoaderCircle className="size-4 animate-spin" /> : <ImagePlus className="size-4" strokeWidth={1.9} />}
      {photos.length === 1 && 'Add photo'}
    </button>
  );

  const restyle = async (target: PhotoType, change: { look?: PhotoType['look']; turnBy?: 90 }) => {
    setRestyling(true);
    await restylePhoto(item.id, target.id, change);
    setRestyling(false);
  };

  const remove = async (target: PhotoType) => {
    const ok = await confirm({ title: 'Delete this photo?', body: 'This can’t be undone.', confirmLabel: 'Delete photo' });
    if (ok && (await removePhoto(item.id, target.id))) {
      toast('Photo deleted');
      show(Math.max(0, at - 1), 'instant');
    }
  };

  const Placeholder = sectionIcon(item.sections[0]?.icon ?? 'package');
  const isCover = photo?.id === item.primaryPhotoId;

  return (
    <div className="group/stage relative h-full overflow-hidden bg-stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => (touch.current = null)}>
      {photos.length ? (
        <div
          ref={strip}
          className="no-scrollbar flex h-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
          onScroll={(e) => {
            const { scrollLeft, clientWidth } = e.currentTarget;
            const nearest = scrollLeft / clientWidth;
            // Only settle on a photo once it's mostly in view.
            if (Math.abs(nearest - Math.round(nearest)) < 0.2) setIndex(Math.round(nearest));
          }}
          onDoubleClick={() => {
            if (Date.now() - touchFavoritedAt.current < 400) return;
            favorite();
          }}
        >
          {photos.map((p, i) => (
            <div
              key={p.id}
              className={cx('h-full w-full shrink-0 snap-center snap-always bg-contain bg-center bg-no-repeat', i === at && (restyling || item.intake === 'working') && 'sweep')}
              // The thumbnail is already cached, so it stands in while the full photo loads.
              style={{ backgroundImage: `url(${p.thumbUrl})` }}
            >
              <Photo key={p.url} src={p.url} alt={i === 0 ? item.title : `${item.title}, photo ${i + 1}`} eager={i === at} className="!object-contain" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <button type="button" onClick={openPicker} className="grid size-full place-items-center text-ink-3 transition hover:text-ink">
            <span className="flex flex-col items-center gap-4">
              <Placeholder className="size-14" strokeWidth={1} />
              <span className="flex items-center gap-2 font-medium">
                <ImagePlus className="size-4" /> Add a photo
              </span>
            </span>
          </button>
          <Button icon={GooglePhotosIcon} onClick={openGooglePhotos} className="absolute top-[calc(50%+4.5rem)] left-1/2 -translate-x-1/2">
            Google Photos
          </Button>
        </>
      )}

      {burst > 0 && (
        <span key={burst} className="pointer-events-none absolute inset-0 grid animate-[heart-burst_0.8s_ease-out_forwards] place-items-center">
          <Heart className="size-24 fill-white text-white drop-shadow-[0_4px_16px_#0005]" />
        </span>
      )}

      {(photos.length > 1 || canStep.back || canStep.forward) && (
        <div className="hidden lg:block">
          <IconButton
            glass
            icon={ChevronLeft}
            label={at > 0 ? 'Previous photo' : 'Previous item'}
            disabled={at === 0 && !canStep.back}
            onClick={() => onStep(-1)}
            className="absolute top-1/2 left-4 -translate-y-1/2 opacity-0 group-hover/stage:opacity-100 focus-visible:opacity-100"
          />
          <IconButton
            glass
            icon={ChevronRight}
            label={at < photos.length - 1 ? 'Next photo' : 'Next item'}
            disabled={at >= photos.length - 1 && !canStep.forward}
            onClick={() => onStep(1)}
            className="absolute top-1/2 right-4 -translate-y-1/2 opacity-0 group-hover/stage:opacity-100 focus-visible:opacity-100"
          />
        </div>
      )}

      {photo && (
        <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-3 lg:inset-x-4 lg:bottom-4">
          <div className={cx(
              'no-scrollbar flex min-w-0 overflow-x-auto bg-white/80 shadow-sm backdrop-blur-md dark:bg-black/55',
              photos.length > 1 ? 'gap-1.5 rounded-xl p-1.5' : 'rounded-full',
            )}>
            {photos.length > 1 &&
              photos.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  aria-label={`Photo ${i + 1}${p.id === item.primaryPhotoId ? ', cover' : ''}`}
                  aria-current={i === at}
                  onClick={() => show(i)}
                  className={cx('h-12 w-9 shrink-0 overflow-hidden rounded-md transition', i === at ? 'ring-2 ring-accent' : 'opacity-65 hover:opacity-100')}
                >
                  <Photo key={p.thumbUrl} src={p.thumbUrl} />
                </button>
              ))}
            <Menu align="start" trigger={addButton}>
              <MenuItem icon={ImagePlus} onSelect={openPicker}>
                From this device
              </MenuItem>
              <MenuItem icon={GooglePhotosIcon} onSelect={openGooglePhotos}>
                Google Photos
              </MenuItem>
            </Menu>
          </div>

          <div className="flex shrink-0 gap-1.5">
            {photo.look === 'original' && item.intake !== 'working' && (
              <button
                type="button"
                disabled={restyling}
                onClick={() => void restyle(photo, { look: 'clean' })}
                className="flex h-10 items-center gap-1.5 rounded-full bg-white/80 px-3.5 text-[0.8125rem] font-medium text-[#13343b] shadow-sm backdrop-blur-md transition hover:bg-white lg:h-9 dark:bg-black/55 dark:text-white dark:hover:bg-black/75"
              >
                <WandSparkles className="size-3.5" /> Clean up
              </button>
            )}
            <Menu trigger={(props) => <IconButton glass icon={SlidersHorizontal} label="Photo options" disabled={restyling} {...props} />}>
              {photo.look === 'clean' ? (
                <MenuItem icon={Undo2} onSelect={() => void restyle(photo, { look: 'original' })}>
                  Show original
                </MenuItem>
              ) : (
                <MenuItem icon={WandSparkles} onSelect={() => void restyle(photo, { look: 'clean' })}>
                  Clean up photo
                </MenuItem>
              )}
              <MenuItem icon={RotateCw} onSelect={() => void restyle(photo, { turnBy: 90 })}>
                Turn
              </MenuItem>
              {photos.length > 1 && (
                <MenuItem
                  icon={Star}
                  disabled={isCover}
                  onSelect={() => {
                    void updateItem(item.id, { primaryPhotoId: photo.id });
                    toast('Cover updated');
                  }}
                >
                  {isCover ? 'This is the cover' : 'Set as cover'}
                </MenuItem>
              )}
              <MenuDivider />
              <MenuItem icon={Trash2} danger onSelect={() => void remove(photo)}>
                Delete photo
              </MenuItem>
            </Menu>
          </div>
        </div>
      )}

      <input
        ref={picker}
        type="file"
        accept={ACCEPTED_PHOTOS}
        multiple
        hidden
        onChange={(e) => {
          void upload([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
