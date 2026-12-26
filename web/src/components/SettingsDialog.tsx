import { ChevronRight, Download, FolderHeart, Heart, Moon, Search, Shapes, Sun, Trash2, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api } from '../api/client';
import { setAiEnabled, useAiStatus } from '../hooks/useAi';
import { useCatalogue } from '../hooks/useCatalogue';
import { connectGooglePhotos, deleteSavedGooglePhotosAlbum, disconnectGooglePhotos, useGooglePhotos } from '../hooks/useGooglePhotos';
import { usePreferences } from '../hooks/usePreferences';
import { navigate } from '../hooks/useRouter';
import { useUI } from '../hooks/useUI';
import { changeServer, inApp } from '../utils/device';
import { plural } from '../utils/format';
import { useClearSamples } from './catalogue/SampleNote';
import { GooglePhotosIcon } from './google/GooglePhotosIcon';
import { GooglePhotosSetup, LocalOnlyNote } from './google/GooglePhotosSetup';
import { Button } from './ui/Button';
import { Segmented } from './ui/Controls';
import { Dialog, DialogBody, DialogHeader, useCloseDialog } from './ui/Dialog';

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog label="Settings" onClose={onClose} className="lg:w-[540px]">
      <Body />
    </Dialog>
  );
}

function Body() {
  const close = useCloseDialog();
  const { items, kits, sections, fits, restoreSamples } = useCatalogue();
  const { theme, unit, set } = usePreferences();
  const { toast, openDialog } = useUI();
  const clearSamples = useClearSamples();
  const [restoring, setRestoring] = useState(false);
  const samples = items.filter((i) => i.isDemo).length;
  const photos = items.reduce((sum, i) => sum + i.photos.length, fits.length);

  const go = (path: string) => () => {
    close();
    navigate(path);
  };
  const restore = async () => {
    setRestoring(true);
    const ok = await restoreSamples();
    setRestoring(false);
    if (ok) {
      set({ hideSampleNote: false });
      toast('Samples restored');
    }
  };

  return (
    <>
      <DialogHeader title="Settings" />
      <DialogBody className="pb-safe !px-0 !pt-2">
        <div className="border-b px-2 pb-2 lg:hidden">
          <Link icon={Heart} label="Favorites" onClick={go('/favorites')} />
          <Link icon={Shapes} label="Sections" onClick={go('/sections')} />
          <Link
            icon={Search}
            label="Search everything"
            onClick={() => {
              close();
              openDialog({ type: 'palette' });
            }}
          />
        </div>
        <Row title="Theme">
          <Segmented
            label="Theme"
            value={theme}
            onChange={(value) => set({ theme: value })}
            options={[
              { value: 'light', label: 'Light', icon: Sun },
              { value: 'dark', label: 'Dark', icon: Moon },
            ]}
          />
        </Row>
        <Row title="Weights" detail={unit === 'g' ? 'Grams and kilograms' : 'Ounces and pounds'}>
          <Segmented
            label="Weight units"
            value={unit}
            onChange={(value) => set({ unit: value })}
            options={[
              { value: 'g', label: 'g' },
              { value: 'oz', label: 'oz' },
            ]}
          />
        </Row>
        <Row title="Sections" detail={`${sections.length} in use. Rename, reorder or add more.`}>
          <Button icon={Shapes} onClick={go('/sections')}>
            Manage
          </Button>
        </Row>
        {inApp && (
          <Row title="Server" detail="The computer Lifelog runs on.">
            <Button onClick={changeServer}>Change</Button>
          </Row>
        )}
        <AiSettings />
        <GooglePhotosSettings />
        <Row
          title="Sample catalogue"
          detail={
            samples
              ? `${plural(samples, 'item')} came with Lifelog so you could look around. Clearing them keeps everything you added.`
              : 'Bring back the starter items, outfits and kits. Yours aren’t affected.'
          }
        >
          {samples ? (
            <Button onClick={() => void clearSamples()}>Clear samples</Button>
          ) : (
            <Button busy={restoring} onClick={() => void restore()}>
              Restore
            </Button>
          )}
        </Row>
        <Row
          title="Backup"
          detail={`Downloads the details of ${plural(items.length, 'item')}, ${plural(kits.length, 'outfit or kit', 'outfits and kits')} and ${plural(fits.length, 'fit')} as JSON.${photos ? ` Your ${plural(photos, 'photo')} aren’t in it: copy the data/uploads folder on the server too.` : ''}`}
        >
          <a
            href={api.exportUrl}
            download={`lifelog-${new Date().toISOString().slice(0, 10)}.json`}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line-strong bg-card px-4 font-medium transition hover:bg-hover active:scale-[0.97] lg:h-9"
          >
            <Download className="size-4" strokeWidth={1.9} /> Export
          </a>
        </Row>
      </DialogBody>
    </>
  );
}

function AiSettings() {
  const { toast } = useUI();
  const ai = useAiStatus();
  const detail = !ai
    ? 'Checking…'
    : ai.enabled
      ? ai.ready
        ? `Names and tags new items, answers questions, and looks at a fit when you ask. What it needs goes to Claude${ai.account ? ` through ${ai.account}` : ''}: item photos, your catalogue, what you say about yourself, and any fit you ask about.`
        : ai.reason
      : 'Off. Photos are still cleaned up on this computer, and nothing is sent to Claude.';
  return (
    <Row title="Claude" detail={detail}>
      {ai && (
        <Segmented
          label="Claude"
          value={ai.enabled ? 'on' : 'off'}
          onChange={(value) =>
            void setAiEnabled(value === 'on').catch((err: unknown) => toast(err instanceof Error ? err.message : 'That didn’t work. Try again.', { tone: 'error' }))
          }
          options={[
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
        />
      )}
    </Row>
  );
}

function GooglePhotosSettings() {
  const close = useCloseDialog();
  const { toast, confirm, openDialog } = useUI();
  const { status, error, connecting } = useGooglePhotos({ watch: true });
  const [showSetup, setShowSetup] = useState(false);
  if (!status) return <Row title="Google Photos" detail={error || 'Checking…'} />;

  const { configured, connected, accountEmail, source, savedAlbums } = status;
  const report = (err: unknown) => toast(err instanceof Error ? err.message : 'That didn’t work. Try again.', { tone: 'error' });
  const disconnect = async () => {
    const ok = await confirm({
      title: 'Disconnect Google Photos?',
      body: 'Photos you’ve already imported stay in Lifelog.',
      confirmLabel: 'Disconnect',
    });
    if (ok) await disconnectGooglePhotos().then(() => toast('Disconnected Google Photos'), report);
  };

  const summary = connected
    ? `Connected as ${accountEmail ?? 'your Google account'}`
    : savedAlbums.length
      ? `Ready via share link · ${plural(savedAlbums.length, 'saved album')}`
      : 'Ready via share link · no setup needed';

  return (
    <section aria-label="Google Photos" className="border-b px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-start gap-3">
          <GooglePhotosIcon className="mt-2 size-6 shrink-0" />
          <div className="min-w-0">
            <h3 className="font-medium">Google Photos</h3>
            <p className="mt-0.5 text-[0.8125rem] break-words text-ink-3">{summary}</p>
            {source !== 'env' && (
              <button
                type="button"
                aria-expanded={showSetup}
                onClick={() => setShowSetup((open) => !open)}
                className="mt-0.5 h-7 text-[0.8125rem] font-medium text-ink-3 hover:text-ink hover:underline"
              >
                {showSetup
                  ? 'Hide direct sign-in setup'
                  : source === 'database'
                    ? 'Change direct sign-in credentials'
                    : 'Set up direct Google sign-in (optional)'}
              </button>
            )}
          </div>
        </div>
        <div className="ml-auto flex gap-2">
          {connected ? (
            <>
              <Button variant="ghost" onClick={() => void disconnect()}>
                Disconnect
              </Button>
              <Button
                onClick={() => {
                  close();
                  openDialog({ type: 'google-photos' });
                }}
              >
                Import photos
              </Button>
            </>
          ) : (
            <>
              {configured && (
                <Button onClick={() => void connectGooglePhotos().catch(report)}>
                  {connecting ? 'Open sign-in again' : 'Sign in'}
                </Button>
              )}
              <Button
                variant="primary"
                onClick={() => {
                  close();
                  openDialog({ type: 'google-photos' });
                }}
              >
                Import photos
              </Button>
            </>
          )}
        </div>
      </div>
      {savedAlbums.length > 0 && (
        <ul className="mt-3 divide-y overflow-hidden rounded-xl border bg-canvas">
          {savedAlbums.map((album) => (
            <li key={album.id} className="flex items-center gap-2.5 px-3 py-2 text-[0.8125rem]">
              <FolderHeart className="size-4 shrink-0 text-accent" strokeWidth={1.8} />
              <span className="min-w-0 flex-1 truncate font-medium">{album.title}</span>
              <span className="shrink-0 text-xs text-ink-3 tabular-nums">{plural(album.photoCount, 'photo')}</span>
              <button
                type="button"
                onClick={() => {
                  close();
                  openDialog({ type: 'google-photos', initialUrl: album.url });
                }}
                className="shrink-0 font-medium text-accent hover:underline"
              >
                Sync
              </button>
              <button
                type="button"
                aria-label={`Remove ${album.title}`}
                onClick={() => void deleteSavedGooglePhotosAlbum(album.id).then(() => toast(`Removed ${album.title}`), report)}
                className="grid size-7 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-danger"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {configured && !connected && <LocalOnlyNote status={status} />}
      {source === 'env' && (
        <p className="mt-3 text-[0.8125rem] text-ink-3">The server supplies the credentials, through its GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET settings.</p>
      )}
      {showSetup && source !== 'env' && (
        <div className="mt-4 border-t pt-5">
          <GooglePhotosSetup status={status} onDone={() => setShowSetup(false)} />
        </div>
      )}
    </section>
  );
}

const Row = ({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) => (
  <div className="flex items-center justify-between gap-6 border-b px-5 py-4 last:border-0">
    <div>
      <h3 className="font-medium">{title}</h3>
      {detail && <p className="mt-0.5 text-[0.8125rem] text-pretty text-ink-3">{detail}</p>}
    </div>
    {children}
  </div>
);

const Link = ({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="flex h-12 w-full items-center gap-3 rounded-xl px-3 font-medium hover:bg-hover">
    <Icon className="size-[1.15rem] text-ink-2" strokeWidth={1.8} />
    {label}
    <ChevronRight className="ml-auto size-4 text-ink-3" />
  </button>
);
