import { Check, Plus } from 'lucide-react';
import { useCatalogue } from '../../hooks/useCatalogue';
import { useUI } from '../../hooks/useUI';
import type { SectionRef } from '../../types';
import { cx } from '../../utils/format';
import { sectionIcon } from '../../utils/sections';
import { pillClass } from '../ui/Controls';

/** Puts something in one or many sections. */
export function SectionPills({ value, onChange, allowNew }: { value: string[]; onChange: (ids: string[]) => void; allowNew?: boolean }) {
  const { sections } = useCatalogue();
  const { openDialog } = useUI();
  return (
    <div className="flex flex-wrap gap-1.5">
      {sections.map((section) => {
        const on = value.includes(section.id);
        return (
          <button
            key={section.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((id) => id !== section.id) : [...value, section.id])}
            className={pillClass(on)}
          >
            {on ? <Check className="size-4" strokeWidth={2.3} /> : <SectionIcon section={section} />}
            {section.name}
          </button>
        );
      })}
      {allowNew && (
        <button
          type="button"
          onClick={() => openDialog({ type: 'section-form', onCreated: (section) => onChange([...value, section.id]) })}
          className={cx(pillClass(false), 'border-dashed !border-line-strong')}
        >
          <Plus className="size-4" /> New section
        </button>
      )}
    </div>
  );
}

export function SectionIcon({ section, className = 'size-4' }: { section: Pick<SectionRef, 'icon' | 'color'>; className?: string }) {
  const Icon = sectionIcon(section.icon);
  return <Icon className={cx('section-ink shrink-0', className)} strokeWidth={1.8} style={{ ['--section' as string]: section.color }} />;
}
