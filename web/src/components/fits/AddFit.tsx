import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { fitPath, navigate } from '../../hooks/useRouter';
import { useUI } from '../../hooks/useUI';
import { plural } from '../../utils/format';
import { isPhoto, usablePhotos } from '../../utils/photos';
import { Capture } from '../item/AddItem';
import { Dialog, DialogBody, DialogHeader, useCloseDialog } from '../ui/Dialog';

export function AddFitDialog({ files, onClose }: { files?: File[]; onClose: () => void }) {
  return (
    <Dialog label="Add a fit" onClose={onClose} className="lg:w-[560px]">
      <Body initialFiles={files ?? []} />
    </Dialog>
  );
}

/** One photo opens its fit straight away; several each become their own. */
function Body({ initialFiles }: { initialFiles: File[] }) {
  const close = useCloseDialog();
  const { addFit } = useCatalogue();
  const { toast } = useUI();
  const [sending, setSending] = useState(0);
  const open = useRef(true);

  const receive = async (files: File[]) => {
    const photos = usablePhotos(files, toast);
    if (!photos.length || sending) return;
    setSending(photos.length);
    const added: Array<Awaited<ReturnType<typeof addFit>>> = [];
    for (const photo of photos) added.push(await addFit(photo));
    setSending(0);

    const saved = added.filter((fit) => fit !== null);
    if (!saved.length) return; // Already reported; stay open to try again.
    const [first] = saved;
    if (saved.some((fit) => fit === 'waiting')) toast('Kept on this device. It uploads when Lifelog is back in reach.');
    else if (saved.length > 1) toast(`Added ${plural(saved.length, 'fit')}`);
    if (!open.current) return;
    close();
    if (photos.length === 1 && first && first !== 'waiting') navigate(fitPath(first.id));
  };

  const latest = useRef(receive);
  useEffect(() => {
    latest.current = receive;
  });
  const received = useRef(false);
  useEffect(() => {
    open.current = true;
    if (!received.current && initialFiles.length) void latest.current(initialFiles);
    received.current = true;
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])].filter(isPhoto);
      if (!files.length) return;
      event.preventDefault();
      void latest.current(files);
    };
    window.addEventListener('paste', onPaste);
    return () => {
      open.current = false;
      window.removeEventListener('paste', onPaste);
    };
  }, [initialFiles]);

  return (
    <>
      <DialogHeader title="Add a fit" />
      <DialogBody className="pb-safe">
        {sending ? (
          <p role="status" className="flex h-56 items-center justify-center gap-2.5 text-ink-2">
            <LoaderCircle className="size-4 animate-spin text-accent" /> Adding {plural(sending, 'photo')}
          </p>
        ) : (
          <Capture onFiles={(files) => void receive(files)}>
            Stand back so you’re in the frame from head to toe. A straight-on photo at chest height shows the fit best.
          </Capture>
        )}
      </DialogBody>
    </>
  );
}
