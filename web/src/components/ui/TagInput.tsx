import { Plus, X } from 'lucide-react';
import { useId, useState } from 'react';

const clean = (raw: string) => raw.trim().toLowerCase().replace(/^#+/, '').slice(0, 40);
const MAX_TAGS = 30;

interface TagInputProps {
  value: string[];
  suggestions: string[];
  onChange: (tags: string[]) => void;
  /** Makes each tag a link to everything that shares it. */
  onOpen?: (tag: string) => void;
}

export function TagInput({ value, suggestions, onChange, onOpen }: TagInputProps) {
  const [text, setText] = useState('');
  const id = useId();

  const add = (raw: string) => {
    const tag = clean(raw);
    if (tag && !value.includes(tag) && value.length < MAX_TAGS) onChange([...value, tag]);
    setText('');
  };

  const typed = clean(text);
  const offered = suggestions.filter((t) => !value.includes(t) && t.includes(typed)).slice(0, typed ? 6 : 5);

  return (
    <div>
      <div className="field flex flex-wrap items-center gap-1.5 !px-2 !py-1.5" onClick={(e) => e.target === e.currentTarget && document.getElementById(id)?.focus()}>
        {value.map((tag) => (
          <span key={tag} className="inline-flex h-9 items-center gap-0.5 rounded-full bg-hover pr-1 pl-3 lg:h-7 lg:pl-2.5">
            {onOpen ? (
              <button type="button" title={`Show everything tagged ${tag}`} onClick={() => onOpen(tag)} className="h-full hover:text-accent">
                {tag}
              </button>
            ) : (
              tag
            )}
            <button
              type="button"
              aria-label={`Remove tag ${tag}`}
              onClick={() => onChange(value.filter((t) => t !== tag))}
              className="grid h-9 w-8 place-items-center lg:size-5 rounded-full text-ink-3 hover:bg-hover hover:text-ink"
            >
              <X className="size-3" strokeWidth={2.4} />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          aria-label="Add a tag"
          placeholder={value.length ? 'Add another' : 'Add a tag'}
          autoCapitalize="none"
          enterKeyHint="done"
          className="h-9 min-w-24 lg:h-7 flex-1 bg-transparent px-1"
          onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setText(e.target.value))}
          onBlur={() => add(text)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
        />
      </div>
      {offered.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {offered.map((tag) => (
            <button
              key={tag}
              type="button"
              // Keep focus in the input so its blur doesn't also add what was half-typed.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => add(tag)}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 lg:h-7 lg:px-2 text-[0.8125rem] text-ink-3 transition hover:border-accent hover:text-accent"
            >
              <Plus className="size-3" /> {tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
