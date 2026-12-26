import { useCatalogue } from '../../hooks/useCatalogue';
import { cx, plural } from '../../utils/format';

/** Says when this is the last copy, and that nothing taken meanwhile is lost. */
export function OfflineNote({ className }: { className?: string }) {
  const { status, offline, waiting, retry } = useCatalogue();
  if (status !== 'ready' || (!offline && !waiting)) return null;
  const photos = waiting > 0 && `${plural(waiting, 'new addition')} ${offline ? 'will upload later' : 'uploading'}`;
  const text = [offline && 'Lifelog is out of reach. Showing your last copy', photos].filter(Boolean).join('. ');
  return (
    <div role="status" className={cx('flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b bg-rail px-4 py-1.5 text-center text-[0.8125rem] text-ink-2', className)}>
      <span>{text}.</span>
      {offline && (
        <button type="button" onClick={() => void retry()} className="tap font-medium text-accent hover:underline">
          Retry
        </button>
      )}
    </div>
  );
}
