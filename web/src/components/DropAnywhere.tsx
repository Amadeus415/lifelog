import { Images } from 'lucide-react';
import { useEffect, useState } from 'react';
import { looksLikeGooglePhotosShareUrl } from '../hooks/useGooglePhotos';
import { overlayOpen } from '../hooks/useOverlay';
import { useLocation } from '../hooks/useRouter';
import { addDialog, onFits, useUI } from '../hooks/useUI';
import { isPhoto } from '../utils/photos';

/** Drop or paste photos (or a Google Photos share link) anywhere in the window to start adding them. */
export function DropAnywhere() {
  const { openDialog } = useUI();
  const { path } = useLocation();
  const [over, setOver] = useState(false);

  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault(); // Otherwise a missed drop replaces the app with the photo.
      if (overlayOpen()) e.dataTransfer!.dropEffect = 'none';
      else setOver(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      setOver(false);
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      if (!overlayOpen()) openDialog(addDialog(path, [...e.dataTransfer!.files]));
    };
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || overlayOpen()) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;

      const files = [...(e.clipboardData?.files ?? [])].filter(isPhoto);
      if (files.length > 0) {
        e.preventDefault();
        openDialog(addDialog(path, files));
        return;
      }

      const text = e.clipboardData?.getData('text/plain')?.trim() ?? '';
      if (text && looksLikeGooglePhotosShareUrl(text)) {
        e.preventDefault();
        openDialog({ type: 'google-photos', initialUrl: text });
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
    };
  }, [openDialog, path]);

  if (!over) return null;
  return (
    <div className="pointer-events-none fixed inset-3 z-[60] grid animate-[fade-in_0.15s] place-items-center rounded-3xl border-2 border-dashed border-accent bg-canvas/85 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-4">
        <Images className="size-10 text-accent" strokeWidth={1.3} />
        <p className="title text-3xl">Drop to add to your {onFits(path) ? 'fits' : 'catalogue'}</p>
      </div>
    </div>
  );
}
