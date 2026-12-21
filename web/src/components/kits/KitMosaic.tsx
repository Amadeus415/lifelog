import { Layers } from 'lucide-react';
import { cx } from '../../utils/format';
import { Photo } from '../ui/Photo';

/** Up to four photos in one frame, laid out so there's never an empty cell. */
export function KitMosaic({ photos, className }: { photos: string[]; className?: string }) {
  if (!photos.length) {
    return (
      <div className={cx('grid place-items-center bg-stage text-ink-3', className)}>
        <Layers className="size-1/5 max-w-9" strokeWidth={1.2} />
      </div>
    );
  }
  return (
    <div className={cx('grid gap-0.5 overflow-hidden bg-canvas', photos.length > 1 && 'grid-cols-2', photos.length > 2 && 'grid-rows-2', className)}>
      {photos.map((src, i) => (
        <span key={src} className={cx('block min-h-0 min-w-0 overflow-hidden bg-stage', photos.length === 3 && i === 0 && 'row-span-2')}>
          <Photo src={src} />
        </span>
      ))}
    </div>
  );
}
