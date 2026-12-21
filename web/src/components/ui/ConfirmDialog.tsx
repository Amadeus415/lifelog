import type { ConfirmOptions } from '../../hooks/useUI';
import { Button } from './Button';
import { Dialog, useCloseDialog } from './Dialog';

export function ConfirmDialog({ options, resolve, onClose }: { options: ConfirmOptions; resolve: (ok: boolean) => void; onClose: () => void }) {
  return (
    <Dialog
      label={options.title}
      className="lg:w-[400px]"
      onClose={() => {
        resolve(false); // No effect if already confirmed.
        onClose();
      }}
    >
      <Body options={options} onConfirm={() => resolve(true)} />
    </Dialog>
  );
}

function Body({ options, onConfirm }: { options: ConfirmOptions; onConfirm: () => void }) {
  const close = useCloseDialog();
  return (
    <div className="pb-safe p-6 lg:pb-6">
      <h2 className="mb-1.5 text-base font-semibold">{options.title}</h2>
      {options.body && <p className="text-pretty text-ink-2">{options.body}</p>}
      <div className="mt-6 flex justify-end gap-2 max-lg:*:flex-1">
        <Button autoFocus onClick={close}>Cancel</Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            close();
          }}
        >
          {options.confirmLabel}
        </Button>
      </div>
    </div>
  );
}
