import { useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useUI } from '../../hooks/useUI';
import { Button } from '../ui/Button';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';

/** Free text on purpose: Claude reads it as it is, so there's no form to fit yourself into. */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const { about } = useCatalogue();
  const { confirm } = useUI();
  const [text, setText] = useState(about);
  return (
    <Dialog
      label="About you"
      onClose={onClose}
      canClose={() => text.trim() === about || confirm({ title: 'Discard your changes?', confirmLabel: 'Discard' })}
      className="lg:w-[560px]"
    >
      <Body text={text} onChange={setText} />
    </Dialog>
  );
}

function Body({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const close = useCloseDialog();
  const { saveAbout } = useCatalogue();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const ok = await saveAbout(text.trim());
    setSaving(false);
    if (ok) close();
  };
  return (
    <>
      <DialogHeader title="About you" />
      <DialogBody>
        <p className="mb-3 text-pretty text-ink-2">Anything a good shop assistant would ask. Claude reads this whenever you ask for advice or feedback.</p>
        <textarea
          autoFocus
          aria-label="About you"
          className="field [field-sizing:content] max-h-[45dvh] min-h-44 resize-none"
          maxLength={4000}
          placeholder={'183 cm. Medium in most tops, 32/32 jeans, size 43 shoes.\nI like room in the shoulders and trousers that sit just above the shoe.\nMostly navy, olive and grey. No big logos.'}
          value={text}
          onChange={(e) => onChange(e.target.value)}
        />
      </DialogBody>
      <DialogFooter>
        <Button variant="primary" busy={saving} onClick={() => void save()} className="min-w-24">
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
