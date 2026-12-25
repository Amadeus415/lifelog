import { Check, Heart } from 'lucide-react';
import { memo, useRef } from 'react';
import type { Item, SectionRef } from '../../types';
import { haptic } from '../../utils/device';
import { cx, STATUS_LABELS } from '../../utils/format';
import { ItemThumb } from '../ui/Photo';

interface ItemCardProps {
  item: Item;
  wall: boolean;
  weight: string | null;
  selecting: boolean;
  selected: boolean;
  onOpen: (id: string) => void;
  onSelect: (id: string) => void;
  onFavorite: (item: Item) => void;
  onSection: (section: SectionRef) => void;
}

const MAX_PILLS = 2;
const LONG_PRESS_MS = 450;

export const ItemCard = memo(function ItemCard({
  item, wall, weight, selecting, selected, onOpen, onSelect, onFavorite, onSection,
}: ItemCardProps) {
  const press = useRef<number | undefined>(undefined);
  const pressOrigin = useRef<{ x: number; y: number } | null>(null);
  const longPressed = useRef(false);
  const cancelPress = () => {
    window.clearTimeout(press.current);
    press.current = undefined;
    pressOrigin.current = null;
  };

  const working = item.intake === 'working';
  const facts = [item.brand, weight, item.size].filter(Boolean);
  const position = item.photos.findIndex((p) => p.id === item.primaryPhotoId) + 1;

  return (
    <article className="group/card relative min-w-0 [contain-intrinsic-size:auto_380px] [content-visibility:auto]">
      <div className={cx('relative aspect-[3/4] overflow-hidden bg-stage', !wall && 'rounded-xl', working && 'sweep')}>
        <button
          type="button"
          aria-label={selecting ? `Select ${item.title}` : `Open ${item.title}`}
          aria-pressed={selecting ? selected : undefined}
          className="absolute inset-0 select-none focus-visible:-outline-offset-3 [-webkit-touch-callout:none]"
          onClick={() => {
            if (longPressed.current) longPressed.current = false;
            else if (selecting) onSelect(item.id);
            else onOpen(item.id);
          }}
          // Press and hold to start selecting, as in a photo library.
          onPointerDown={(event) => {
            longPressed.current = false;
            if (event.pointerType !== 'touch' || selecting) return;
            pressOrigin.current = { x: event.clientX, y: event.clientY };
            press.current = window.setTimeout(() => {
              longPressed.current = true;
              haptic();
              onSelect(item.id);
            }, LONG_PRESS_MS);
          }}
          onPointerMove={(event) => {
            const origin = pressOrigin.current;
            if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancelPress();
          }}
          onPointerUp={cancelPress}
          onPointerCancel={cancelPress}
          onPointerLeave={cancelPress}
          onContextMenu={(event) => {
            if (longPressed.current || press.current) event.preventDefault();
          }}
        >
          <ItemThumb
            item={item}
            iconClass="size-9"
            className={cx(
              'size-full transition duration-500 ease-out',
              selected ? 'scale-[0.88] overflow-hidden rounded-xl' : !selecting && 'mouse:group-hover/card:scale-[1.025]',
            )}
          />
          {wall && (
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-3 pt-10 pb-2.5 text-left text-white opacity-0 transition-opacity duration-200 mouse:group-hover/card:opacity-100">
              <span className="line-clamp-1 font-medium">{item.title}</span>
              <span className="line-clamp-1 text-xs text-white/80">{facts.join(', ')}</span>
            </span>
          )}
        </button>

        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select ${item.title}`}
          onClick={() => onSelect(item.id)}
          className={cx(
            'absolute top-0 left-0 grid size-11 place-items-center transition-opacity duration-150',
            !selecting && 'pointer-events-none opacity-0 focus-visible:opacity-100 mouse:group-hover/card:pointer-events-auto mouse:group-hover/card:opacity-100',
          )}
        >
          <span
            className={cx(
              'grid size-5.5 place-items-center rounded-full border-2 shadow-sm transition',
              selected ? 'border-accent bg-accent text-on-accent' : 'border-white bg-black/20 text-transparent hover:bg-black/40',
            )}
          >
            <Check className="size-3.5" strokeWidth={3.2} />
          </span>
        </button>

        {!selecting && (
          <button
            type="button"
            aria-pressed={item.favorite}
            aria-label={item.favorite ? `Remove ${item.title} from favorites` : `Add ${item.title} to favorites`}
            onClick={() => {
              haptic();
              onFavorite(item);
            }}
            className={cx(
              'absolute top-0 right-0 grid size-11 place-items-center transition duration-150 active:scale-75',
              !item.favorite && (wall ? 'max-lg:hidden' : ''),
              !item.favorite && 'mouse:opacity-0 mouse:group-hover/card:opacity-100 focus-visible:opacity-100',
            )}
          >
            <span
              className={cx(
                'grid place-items-center rounded-full backdrop-blur-md transition',
                wall ? 'size-6.5' : 'size-8',
                item.favorite
                  ? 'bg-white/85 shadow-sm dark:bg-black/60'
                  : 'bg-black/25 hover:bg-black/40',
              )}
            >
              <Heart
                className={cx(
                  'transition-colors',
                  wall ? 'size-3.5' : 'size-4',
                  item.favorite ? 'fill-accent text-accent' : 'text-white',
                )}
                strokeWidth={2}
              />
            </span>
          </button>
        )}

        <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-end justify-between">
          {working ? (
            <span className={badge}>Tagging</span>
          ) : item.intake === 'failed' ? (
            <span className={badge}>Needs details</span>
          ) : item.status !== 'active' ? (
            <span className={badge}>{STATUS_LABELS[item.status]}</span>
          ) : (
            <span />
          )}
          {item.photos.length > 1 && (
            <span className={cx(badge, 'tabular-nums')} aria-label={`${item.photos.length} photos`}>
              {position}/{item.photos.length}
            </span>
          )}
        </div>
      </div>

      {!wall && working && (
        <div className="px-0.5 pt-3">
          <div className="skeleton h-4 w-3/4 rounded" />
          <div className="skeleton mt-2 h-3 w-1/2 rounded" />
        </div>
      )}
      {!wall && !working && (
        <div className="px-0.5 pt-2.5">
          <h3 className="line-clamp-2 leading-snug font-medium text-pretty">{item.title}</h3>
          {facts.length > 0 && <p className="mt-0.5 truncate text-[0.8125rem] text-ink-3 tabular-nums">{facts.join(', ')}</p>}
          {item.sections.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {item.sections.slice(0, MAX_PILLS).map((section) => (
                <button key={section.id} type="button" onClick={() => onSection(section)} title={`Show ${section.name}`} className={cx(miniPill, 'hover:border-line-strong hover:text-ink')}>
                  <span className="size-1.5 rounded-full" style={{ background: section.color }} />
                  <span className="truncate">{section.name}</span>
                </button>
              ))}
              {item.sections.length > MAX_PILLS && (
                <span className={miniPill} title={item.sections.slice(MAX_PILLS).map((s) => s.name).join(', ')}>
                  +{item.sections.length - MAX_PILLS}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
});

const badge = 'rounded-full bg-black/50 px-2 py-0.5 text-[0.6875rem] font-medium text-white backdrop-blur-sm';
const miniPill =
  'relative inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border bg-card px-2 text-xs text-ink-2 transition after:absolute after:-inset-1.5';
