import { Check } from 'lucide-react';
import { useState } from 'react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { useUI } from '../../hooks/useUI';
import type { Section, SectionFields } from '../../types';
import { cx } from '../../utils/format';
import { SECTION_COLORS, SECTION_ICONS } from '../../utils/sections';
import { Button } from '../ui/Button';
import { Field, FieldGroup } from '../ui/Controls';
import { Dialog, DialogBody, DialogFooter, DialogHeader, useCloseDialog } from '../ui/Dialog';

interface SectionFormProps {
  section?: Section;
  onCreated?: (section: Section) => void;
}

export function SectionFormDialog({ onClose, ...props }: SectionFormProps & { onClose: () => void }) {
  return (
    <Dialog label={props.section ? 'Edit section' : 'New section'} onClose={onClose}>
      <Body {...props} />
    </Dialog>
  );
}

function Body({ section, onCreated }: SectionFormProps) {
  const close = useCloseDialog();
  const { createSection, updateSection } = useCatalogue();
  const { toast } = useUI();
  const isDesktop = useIsDesktop();
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<SectionFields>({
    name: section?.name ?? '',
    icon: section?.icon ?? 'folder',
    color: section?.color ?? SECTION_COLORS[0]!,
    description: section?.description ?? '',
  });
  const change = (patch: Partial<SectionFields>) => setFields((f) => ({ ...f, ...patch }));
  // Keep a colour set elsewhere selectable.
  const colors = SECTION_COLORS.some((c) => c.toLowerCase() === fields.color.toLowerCase()) ? SECTION_COLORS : [fields.color, ...SECTION_COLORS];

  const save = async () => {
    setBusy(true);
    const saved = section ? await updateSection(section.id, fields) : await createSection(fields);
    setBusy(false);
    if (!saved) return;
    if (typeof saved === 'object') onCreated?.(saved);
    toast(section ? 'Changes saved' : `Created ${fields.name.trim()}`);
    close();
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation(); // This can open from inside the add form.
        void save();
      }}
    >
      <DialogHeader title={section ? 'Edit section' : 'New section'} />
      <DialogBody className="space-y-5">
        <Field label="Name">
          <input className="field" required autoFocus={isDesktop} maxLength={60} placeholder="Climbing" value={fields.name} onChange={(e) => change({ name: e.target.value })} />
        </Field>
        <Field label="Description">
          <input className="field" maxLength={240} value={fields.description} onChange={(e) => change({ description: e.target.value })} />
        </Field>
        <FieldGroup label="Color">
          <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-1">
            {colors.map((color) => {
              const on = color.toLowerCase() === fields.color.toLowerCase();
              return (
                <button key={color} type="button" role="radio" aria-checked={on} aria-label={color} onClick={() => change({ color })} className="grid size-10 place-items-center rounded-full lg:size-9">
                  <span
                    className={cx('grid size-7 place-items-center rounded-full text-white transition', on && 'ring-2 ring-offset-2 ring-offset-card')}
                    style={{ background: color, ['--tw-ring-color' as string]: color }}
                  >
                    {on && <Check className="size-4" strokeWidth={2.8} />}
                  </span>
                </button>
              );
            })}
          </div>
        </FieldGroup>
        <FieldGroup label="Icon">
          <div role="radiogroup" aria-label="Icon" className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1" style={{ ['--section' as string]: fields.color }}>
            {Object.entries(SECTION_ICONS).map(([name, Icon]) => (
              <button
                key={name}
                type="button"
                role="radio"
                aria-checked={name === fields.icon}
                aria-label={name.replace('-', ' ')}
                title={name.replace('-', ' ')}
                onClick={() => change({ icon: name })}
                className={cx('grid h-11 place-items-center rounded-xl transition', name === fields.icon ? 'section-ink bg-[color-mix(in_oklab,var(--section)_16%,transparent)]' : 'text-ink-3 hover:bg-hover hover:text-ink')}
              >
                <Icon className="size-5" strokeWidth={1.7} />
              </button>
            ))}
          </div>
        </FieldGroup>
      </DialogBody>
      <DialogFooter>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" type="submit" busy={busy} disabled={!fields.name.trim()}>
          {section ? 'Save changes' : 'Create section'}
        </Button>
      </DialogFooter>
    </form>
  );
}
