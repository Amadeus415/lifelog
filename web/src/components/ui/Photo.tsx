import { ImageOff } from 'lucide-react';
import { useCallback, useState } from 'react';
import { cx } from '../../utils/format';
import { sectionIcon } from '../../utils/sections';
import type { Item } from '../../types';

/** An image that fades in once decoded. Images already in the cache appear at once. */
export function Photo({ src, alt = '', className, eager }: { src: string; alt?: string; className?: string; eager?: boolean }) {
  const [state, setState] = useState<'loading' | 'ready' | 'broken'>('loading');
  const ref = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth) setState('ready');
  }, []);
  if (state === 'broken') {
    return (
      <span className="grid size-full place-items-center text-ink-3">
        <ImageOff className="size-5" strokeWidth={1.5} />
      </span>
    );
  }
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onLoad={() => setState('ready')}
      onError={() => setState('broken')}
      className={cx('size-full object-cover transition-opacity duration-500', state === 'loading' && 'opacity-0', className)}
    />
  );
}

/** An item's cover, or its section's icon when it has no photo yet. */
export function ItemThumb({ item, className, iconClass = 'size-5' }: { item: Item; className?: string; iconClass?: string }) {
  const Icon = sectionIcon(item.sections[0]?.icon ?? 'package');
  return (
    <span className={cx('block shrink-0 overflow-hidden bg-stage', className)}>
      {item.primaryPhoto ? (
        <Photo src={item.primaryPhoto.thumbUrl} alt="" key={item.primaryPhoto.thumbUrl} />
      ) : (
        <span className="grid size-full place-items-center text-ink-3">
          <Icon className={iconClass} strokeWidth={1.3} />
        </span>
      )}
    </span>
  );
}
