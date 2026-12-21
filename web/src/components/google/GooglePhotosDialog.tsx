import { ImageOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api/client';
import { useCatalogue } from '../../hooks/useCatalogue';
import { connectGooglePhotos, openWindow, refreshGooglePhotos, useGooglePhotos } from '../../hooks/useGooglePhotos';
import { useLocation } from '../../hooks/useRouter';
import { useUI, type GooglePhotosTarget } from '../../hooks/useUI';
import type { GooglePhotosStatus, ItemFields, PickedMedia, PickerSession } from '../../types';
import { readFilters } from '../../utils/filter';
import { cx } from '../../utils/format';
import { EMPTY_ITEM } from '../item/ItemFields';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/Controls';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';
import { GooglePhotosIcon } from './GooglePhotosIcon';
import { GooglePhotosReview } from './GooglePhotosReview';
import { GooglePhotosSetup, LocalOnlyNote } from './GooglePhotosSetup';

const MAX_PHOTOS = 50; // The server's limit for one import.
const PATIENCE = 5; // Failed checks in a row before giving up.

type Progress = 'waiting' | 'reviewing' | 'importing';

/** Set up, connect, pick in Google Photos, then review and import. Each step leads to the next by itself. */
export function GooglePhotosDialog({ target, onImported, onClose }: { target: GooglePhotosTarget; onImported?: () => void; onClose: () => void }) {
  const { confirm } = useUI();
  const [progress, setProgress] = useState<Progress>('waiting');
  const canClose = () => {
    if (progress === 'importing') return false;
    if (progress === 'waiting') return true;
    return confirm({ title: 'Leave without importing?', body: 'Your photos stay in Google Photos. You’d need to pick them again.', confirmLabel: 'Leave' });
  };
  return (
    <Dialog
      label="Google Photos"
      onClose={onClose}
      canClose={canClose}
      className={cx('lg:transition-[width] lg:duration-300', progress === 'waiting' || target.itemId ? 'lg:w-[520px]' : 'lg:w-[880px]')}
    >
      <Body target={target} onProgress={setProgress} onImported={onImported} />
    </Dialog>
  );
}

function Body({ target, onProgress, onImported }: { target: GooglePhotosTarget; onProgress: (progress: Progress) => void; onImported?: () => void }) {
  const { params } = useLocation();
  const { sections } = useCatalogue();
  const { status, error } = useGooglePhotos({ watch: true });
  const [editing, setEditing] = useState(false);
  const [round, setRound] = useState(0);
  // Kept here so picking different photos doesn't lose what was filled in.
  const [fields, setFields] = useState<ItemFields>(() => {
    const slugs = readFilters(params).sections;
    return {
      ...EMPTY_ITEM,
      ...target.initialFields,
      sectionIds: target.initialSectionIds ?? sections.filter((s) => slugs.includes(s.slug)).map((s) => s.id),
    };
  });
  const change = useCallback((patch: Partial<ItemFields>) => setFields((f) => ({ ...f, ...patch })), []);

  // What a full-tab sign-in on a phone needs to carry on from here.
  const resume: GooglePhotosTarget = target.itemId ? { itemId: target.itemId } : { initialSectionIds: fields.sectionIds, initialFields: fields };

  return (
    <>
      <DialogHeader title="Google Photos" />
      {!status ? (
        <DialogBody className="pb-safe min-h-64">
          {error && (
            <EmptyState icon={ImageOff} title="Can’t check Google Photos" action={<Button onClick={() => void refreshGooglePhotos()}>Try again</Button>}>
              {error}
            </EmptyState>
          )}
        </DialogBody>
      ) : !status.configured || editing ? (
        <DialogBody className="pb-safe">
          <h2 className="title mb-2 text-2xl">{editing ? 'Change credentials' : 'Set up Google Photos'}</h2>
          <p className="mb-6 text-pretty text-ink-2">
            {editing
              ? 'Paste both again to replace the saved ones.'
              : 'Lifelog runs on your own machine, so it needs its own key to ask Google for photos. It takes a few minutes, once.'}
          </p>
          <GooglePhotosSetup status={status} target={resume} onDone={() => setEditing(false)} />
          {editing && (
            <Button variant="ghost" className="mt-2 max-lg:w-full lg:-mt-9 lg:float-left" onClick={() => setEditing(false)}>
              Back
            </Button>
          )}
        </DialogBody>
      ) : !status.connected ? (
        <Connect status={status} target={resume} onEdit={() => setEditing(true)} />
      ) : (
        <Picker
          key={round}
          account={status.accountEmail}
          itemId={target.itemId}
          fields={fields}
          onChange={change}
          onProgress={onProgress}
          onImported={onImported}
          onRestart={() => setRound((n) => n + 1)}
        />
      )}
    </>
  );
}

function Connect({ status, target, onEdit }: { status: GooglePhotosStatus; target: GooglePhotosTarget; onEdit: () => void }) {
  const { toast } = useUI();
  const { connecting } = useGooglePhotos();
  const connect = () =>
    connectGooglePhotos(target).catch((err: unknown) => toast(err instanceof Error ? err.message : 'Couldn’t reach Google. Try again.', { tone: 'error' }));

  return (
    <DialogBody className="pb-safe">
      <div className="mx-auto flex max-w-sm flex-col items-center py-8 text-center">
        <GooglePhotosIcon className="mb-5 size-11" />
        <h2 className="title mb-2.5 text-[1.75rem]">Add from Google Photos</h2>
        <p className="text-pretty text-ink-2">
          You pick the photos in Google’s own window. Lifelog only ever sees the ones you choose, never the rest of your library.
        </p>
        <LocalOnlyNote status={status} />
        <Button variant="primary" className="mt-7 max-lg:w-full" onClick={() => void connect()}>
          {connecting ? 'Open sign-in again' : 'Connect Google Photos'}
        </Button>
        <p role="status" className="mt-3 min-h-5 text-[0.8125rem] text-ink-3">
          {connecting && 'Finish signing in in the Google window.'}
        </p>
        {status.source === 'database' && (
          <button type="button" onClick={onEdit} className="mt-1 h-9 text-[0.8125rem] font-medium text-ink-3 hover:text-ink hover:underline">
            Edit OAuth credentials
          </button>
        )}
      </div>
    </DialogBody>
  );
}

interface PickerProps {
  account: string | null;
  itemId?: string;
  fields: ItemFields;
  onChange: (patch: Partial<ItemFields>) => void;
  onProgress: (progress: Progress) => void;
  onImported?: () => void;
  onRestart: () => void;
}

/** One picking session, from opening Google's window to importing what came back. Remount for another. */
function Picker({ account, itemId, fields, onChange, onProgress, onImported, onRestart }: PickerProps) {
  const { session, media, failure, check, open, importing } = usePickerSession();

  useEffect(() => {
    onProgress(media?.mediaItems.length ? 'reviewing' : 'waiting');
    return () => onProgress('waiting');
  }, [media, onProgress]);

  if (failure) {
    return (
      <DialogBody className="pb-safe">
        <EmptyState icon={ImageOff} title="That didn’t work" action={<Button variant="primary" onClick={onRestart}>Start again</Button>}>
          {failure}
        </EmptyState>
      </DialogBody>
    );
  }
  if (!session || !media) return <Waiting session={session} account={account} onOpen={open} onCheck={check} />;
  if (!media.mediaItems.length) {
    return (
      <DialogBody className="pb-safe">
        <EmptyState icon={ImageOff} title="No photos came through" action={<Button variant="primary" onClick={onRestart}>Pick again</Button>}>
          {media.skippedVideosCount ? 'You picked only videos, and Lifelog catalogues photos.' : 'Choose at least one photo in Google Photos, then tap Done.'}
        </EmptyState>
      </DialogBody>
    );
  }
  return (
    <GooglePhotosReview
      sessionId={session.sessionId}
      media={media}
      itemId={itemId}
      fields={fields}
      onChange={onChange}
      onRestart={onRestart}
      onImporting={(on) => {
        importing.current = on;
        onProgress(on ? 'importing' : 'reviewing');
      }}
      onImported={onImported}
    />
  );
}

/** Starts a session, opens Google's picker, and asks after it until photos arrive. Cleans up on unmount. */
function usePickerSession() {
  const [session, setSession] = useState<PickerSession | null>(null);
  const [media, setMedia] = useState<PickedMedia | null>(null);
  const [failure, setFailure] = useState('');
  const { toast } = useUI();
  const picker = useRef<Window | null>(null);
  /** An import finishes, and tidies up after itself, even if the dialog closes first. */
  const importing = useRef(false);
  const checkNow = useRef<() => Promise<boolean>>(async () => false);

  /** True if the error was dealt with here. Losing the connection takes the dialog back to Connect. */
  const handleFatal = useCallback(
    (err: unknown) => {
      if (!(err instanceof ApiError) || err.status < 400 || err.status >= 500) return false;
      if (err.status === 401) {
        toast(err.message, { tone: 'error' });
        void refreshGooglePhotos();
      } else {
        setFailure(err.status === 404 ? 'This picking session has ended.' : err.message);
      }
      return true;
    },
    [toast],
  );

  useEffect(() => {
    let live = true;
    let id = '';
    // Deferred a tick, so React's development double-mount doesn't start two sessions.
    const timer = window.setTimeout(async () => {
      try {
        const started = await api.googlePhotos.startSession(MAX_PHOTOS);
        id = started.sessionId;
        if (!live) return end();
        setSession(started);
        // Without a recent click the browser would only block this, so leave it to the button.
        if (navigator.userActivation?.isActive !== false) picker.current = openPicker(started);
      } catch (err) {
        if (live && !handleFatal(err)) setFailure(err instanceof Error ? err.message : 'Google Photos didn’t answer.');
      }
    });
    const end = () => void api.googlePhotos.endSession(id).catch(() => {});
    return () => {
      live = false;
      window.clearTimeout(timer);
      if (!id || importing.current) return;
      picker.current?.close();
      end();
    };
  }, [handleFatal]);

  useEffect(() => {
    if (!session || media) return;
    let live = true;
    let timer: number | undefined;
    let running: Promise<boolean> | null = null;
    let misses = 0;
    const deadline = Date.now() + session.timeoutMs;

    const ask = async () => {
      try {
        const latest = await api.googlePhotos.session(session.sessionId);
        misses = 0;
        if (!latest.mediaItemsSet) {
          if (live && Date.now() > deadline) setFailure('Google Photos waited a while for you, then gave up.');
          return false;
        }
        const picked = await api.googlePhotos.media(session.sessionId);
        if (live) {
          picker.current?.close();
          setMedia(picked);
        }
        return true;
      } catch (err) {
        if (!live) return false;
        misses += 1;
        if (handleFatal(err)) live = false;
        else if (misses >= PATIENCE) setFailure(err instanceof Error ? err.message : 'Google Photos stopped answering.');
        return false;
      }
    };
    const check = () => {
      window.clearTimeout(timer);
      running ??= ask().finally(() => {
        running = null;
        if (live) timer = window.setTimeout(check, session.pollIntervalMs);
      });
      return running;
    };
    checkNow.current = check;
    timer = window.setTimeout(check, session.pollIntervalMs);

    // Phones pause timers in the background; look straight away when you come back.
    const onVisible = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session, media, handleFatal]);

  return {
    session,
    media,
    failure,
    importing,
    check: () => checkNow.current(),
    open: () => {
      if (session) picker.current = openPicker(session);
      return picker.current !== null;
    },
  };
}

const openPicker = (session: PickerSession) => openWindow(session.autocloseUri || session.pickerUri, 'lifelog-google-picker', 1040, 780);

interface WaitingProps {
  session: PickerSession | null;
  account: string | null;
  onOpen: () => boolean;
  onCheck: () => Promise<boolean>;
}

function Waiting({ session, account, onOpen, onCheck }: WaitingProps) {
  const close = useCloseDialog();
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState('');

  const check = async () => {
    setChecking(true);
    const arrived = await onCheck();
    setChecking(false);
    if (!arrived) setNote('Nothing yet. Tap Done in Google Photos once you’ve chosen.');
  };

  return (
    <>
      <DialogBody>
        <div className="mx-auto flex max-w-sm flex-col items-center pt-4 pb-3 text-center">
          {/* Where the photos will land. */}
          <div aria-hidden className="relative mb-7 flex items-end gap-2">
            {[0, 1, 2].map((i) => (
              <span key={i} className={cx('skeleton aspect-[3/4] rounded-xl', i === 1 ? 'w-24' : 'w-20')} style={{ animationDelay: `${i * 0.18}s` }} />
            ))}
            <span className="absolute inset-0 grid place-items-center">
              <GooglePhotosIcon className="size-9" />
            </span>
          </div>
          <h2 className="title mb-2.5 text-[1.75rem]">Pick your photos</h2>
          <p className="text-pretty text-ink-2">Choose them in Google Photos and tap Done. They’ll appear right here.</p>
          {session ? (
            // A real link, so it works even where scripts may not open windows.
            <a
              href={session.autocloseUri || session.pickerUri}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => onOpen() && e.preventDefault()}
              className="mt-7 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-accent px-5 font-medium text-on-accent transition hover:bg-accent-strong active:scale-[0.97] max-lg:h-11 max-lg:w-full"
            >
              Open Google Photos
            </a>
          ) : (
            <Button variant="primary" busy className="mt-7 px-5 max-lg:h-11 max-lg:w-full lg:h-10">
              Getting ready
            </Button>
          )}
          <p role="status" className="mt-3 min-h-5 text-[0.8125rem] text-pretty text-ink-3">
            {note || (account && `Use the same account you connected: ${account}`)}
          </p>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" className="mr-auto" onClick={close}>
          Cancel
        </Button>
        <Button busy={checking} disabled={!session} onClick={() => void check()}>
          Check now
        </Button>
      </DialogFooter>
    </>
  );
}
