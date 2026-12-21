import { ServerCrash } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { AssignSectionsDialog, BulkBar } from './components/catalogue/BulkBar';
import { CatalogueView } from './components/catalogue/CatalogueView';
import { FilterSheet } from './components/catalogue/FilterSheet';
import { CommandPalette } from './components/CommandPalette';
import { DropAnywhere } from './components/DropAnywhere';
import { GooglePhotosDialog } from './components/google/GooglePhotosDialog';
import { AddItemDialog } from './components/item/AddItem';
import { ItemDetail } from './components/item/ItemDetail';
import { ItemPickerDialog } from './components/kits/ItemPicker';
import { KitDetail } from './components/kits/KitDetail';
import { KitFormDialog } from './components/kits/KitForm';
import { KitPickerDialog } from './components/kits/KitPicker';
import { KitsView } from './components/kits/KitsView';
import { Rail } from './components/layout/Rail';
import { TabBar } from './components/layout/TabBar';
import { SectionFormDialog } from './components/sections/SectionForm';
import { SectionsView } from './components/sections/SectionsView';
import { SettingsDialog } from './components/SettingsDialog';
import { Button } from './components/ui/Button';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { EmptyState } from './components/ui/Controls';
import { Toasts } from './components/ui/Toasts';
import { useCatalogue } from './hooks/useCatalogue';
import { useGooglePhotos, useGooglePhotosReturn } from './hooks/useGooglePhotos';
import { overlayOpen } from './hooks/useOverlay';
import { useLocation } from './hooks/useRouter';
import { useUI, type DialogSpec } from './hooks/useUI';
import { ACCEPTED_PHOTOS } from './utils/photos';

export function App() {
  const { path, params, scrollY } = useLocation();
  const { status, error, refresh } = useCatalogue();
  const { dialogs, closeDialog, openDialog, selection, setSelection, setQuery } = useUI();
  const googlePhotos = useGooglePhotos();
  const picker = useRef<HTMLInputElement>(null);
  const itemId = params.get('item');
  const kitId = path.match(/^\/outfits\/([^/]+)/)?.[1];
  const inCatalogue = !kitId && path !== '/outfits' && path !== '/sections';

  // A new page starts clean, at the top; going back returns to where you were.
  const page = `${path}?${params.get('section') ?? ''}`;
  useLayoutEffect(() => {
    window.scrollTo({ top: scrollY, behavior: 'instant' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  useEffect(() => {
    setQuery('');
    setSelection(null);
  }, [path, setQuery, setSelection]);

  useGooglePhotosReturn(status !== 'loading');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!overlayOpen()) openDialog({ type: 'palette' });
        return;
      }
      const typing = (event.target as HTMLElement).closest('input, textarea');
      if (overlayOpen() || typing || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'n') {
        event.preventDefault();
        openDialog({ type: 'add' });
      }
      if (event.key === 'Escape') setSelection(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [openDialog, setSelection]);

  // Cancelling the picker still opens the form: a photo can come later.
  useEffect(() => {
    const input = picker.current;
    const onCancel = () => openDialog({ type: 'add' });
    input?.addEventListener('cancel', onCancel);
    return () => input?.removeEventListener('cancel', onCancel);
  }, [openDialog]);

  // The phone's own photo picker opens at once, unless Google Photos is set up to choose from too.
  const addPhotos = () =>
    googlePhotos.status?.connected || googlePhotos.status?.savedAlbums.length ? openDialog({ type: 'add' }) : picker.current?.click();

  return (
    <div className="flex min-h-dvh">
      <Rail />
      <div className="min-w-0 flex-1">
        {status === 'error' ? (
          <div className="grid min-h-dvh place-items-center">
            <EmptyState
              icon={ServerCrash}
              title="Lifelog isn’t connected"
              action={
                <Button variant="primary" onClick={() => void refresh()}>
                  Try again
                </Button>
              }
            >
              {error}
            </EmptyState>
          </div>
        ) : kitId ? (
          <KitDetail key={kitId} id={kitId} />
        ) : path === '/outfits' ? (
          <KitsView />
        ) : path === '/sections' ? (
          <SectionsView />
        ) : (
          <CatalogueView key={path} />
        )}
      </div>

      {selection && inCatalogue ? <BulkBar /> : <TabBar onAdd={addPhotos} />}
      <input
        ref={picker}
        type="file"
        accept={ACCEPTED_PHOTOS}
        multiple
        hidden
        onChange={(e) => {
          openDialog({ type: 'add', files: [...(e.target.files ?? [])] });
          e.target.value = '';
        }}
      />

      {itemId && status === 'ready' && <ItemDetail id={itemId} />}
      {dialogs.map((dialog) => (
        <DialogHost key={dialog.key} dialog={dialog} onClose={() => closeDialog(dialog.key)} />
      ))}
      <DropAnywhere />
      <Toasts />
    </div>
  );
}

function DialogHost({ dialog, onClose }: { dialog: DialogSpec; onClose: () => void }) {
  switch (dialog.type) {
    case 'add':
      return <AddItemDialog files={dialog.files} onClose={onClose} />;
    case 'google-photos':
      return <GooglePhotosDialog target={dialog} onImported={dialog.onImported} onClose={onClose} />;
    case 'palette':
      return <CommandPalette onClose={onClose} />;
    case 'settings':
      return <SettingsDialog onClose={onClose} />;
    case 'filters':
      return <FilterSheet onClose={onClose} />;
    case 'section-form':
      return <SectionFormDialog section={dialog.section} onCreated={dialog.onCreated} onClose={onClose} />;
    case 'assign-sections':
      return <AssignSectionsDialog itemIds={dialog.itemIds} onClose={onClose} />;
    case 'kit-form':
      return <KitFormDialog kit={dialog.kit} itemIds={dialog.itemIds} defaultType={dialog.defaultType} onClose={onClose} />;
    case 'pick-kit':
      return <KitPickerDialog itemIds={dialog.itemIds} onClose={onClose} />;
    case 'pick-items':
      return <ItemPickerDialog kitId={dialog.kitId} onClose={onClose} />;
    case 'confirm':
      return <ConfirmDialog options={dialog.options} resolve={dialog.resolve} onClose={onClose} />;
  }
}
