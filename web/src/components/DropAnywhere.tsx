import { Images } from 'lucide-react';
import { useEffect, useState } from 'react';
import { overlayOpen } from '../hooks/useOverlay';
import { useUI } from '../hooks/useUI';

/** Drop photos anywhere in the window to start adding them. */
export function DropAnywhere() {
  const { openDialog } = useUI();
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
      if (!overlayOpen()) openDialog({ type: 'add', files: [...e.dataTransfer!.files] });
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [openDialog]);

  if (!over) return null;
  return (
    <div className="pointer-events-none fixed inset-3 z-[60] grid animate-[fade-in_0.15s] place-items-center rounded-3xl border-2 border-dashed border-accent bg-canvas/85 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-4">
        <Images className="size-10 text-accent" strokeWidth={1.3} />
        <p className="title text-3xl">Drop to add to your catalogue</p>
      </div>
    </div>
  );
}
