import { ArrowUpRight, Check, Copy, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { connectGooglePhotos } from '../../hooks/useGooglePhotos';
import { useUI, type GooglePhotosTarget } from '../../hooks/useUI';
import type { GooglePhotosStatus } from '../../types';
import { Button } from '../ui/Button';
import { Field } from '../ui/Controls';

/** Three steps to give Lifelog its own Google credentials. */
export function GooglePhotosSetup({ status, target, onDone }: { status: GooglePhotosStatus; target?: GooglePhotosTarget; onDone?: () => void }) {
  const { toast } = useUI();
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const jsonInput = useRef<HTMLInputElement>(null);

  const importJsonFile = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as {
        web?: { client_id?: string; client_secret?: string };
        installed?: { client_id?: string; client_secret?: string };
        client_id?: string;
        client_secret?: string;
      };
      const block = parsed.web ?? parsed.installed ?? parsed;
      const id = block.client_id?.trim() ?? '';
      const secret = block.client_secret?.trim() ?? '';
      if (!id || !secret) {
        toast('That JSON file is missing client_id or client_secret.', { tone: 'error' });
        return;
      }
      setClientId(id);
      setClientSecret(secret);
      toast('Loaded credentials from JSON file');
    } catch {
      toast('Could not read that JSON file. Download the OAuth client JSON from Google Cloud Console.', { tone: 'error' });
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      await connectGooglePhotos(target, { clientId: clientId.trim(), clientSecret: clientSecret.trim() });
      onDone?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Those credentials didn’t save. Try again.', { tone: 'error' });
    }
    setBusy(false);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
    >
      <ol className="space-y-6">
        <Step n={1} title="Turn on the Picker API">
          <p className="text-ink-2">
            In Google Cloud Console, open{' '}
            <ExternalLink href="https://console.cloud.google.com/apis/library/photospicker.googleapis.com">Google Photos Picker API</ExternalLink> and
            choose Enable.
          </p>
        </Step>
        <Step n={2} title="Create a web client">
          <p className="text-ink-2">
            Under <ExternalLink href="https://console.cloud.google.com/apis/credentials">Credentials</ExternalLink>, create an OAuth client ID of type
            Web application, with this authorized redirect URI. While your app is in testing, add yourself as a test user too.
          </p>
          <CopyField value={status.redirectUri} label="Authorized redirect URI" />
          <LocalOnlyNote status={status} />
        </Step>
        <Step n={3} title="Upload JSON or paste credentials">
          <input
            ref={jsonInput}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importJsonFile(file);
              e.target.value = '';
            }}
          />
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button icon={Upload} onClick={() => jsonInput.current?.click()}>
              Import client_secret.json
            </Button>
            <span className="text-[0.8125rem] text-ink-3">or paste below</span>
          </div>
          <div className="mt-1 space-y-3">
            <Field label="Client ID">
              <input
                className="field"
                required
                maxLength={300}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={status.clientIdPreview ?? '….apps.googleusercontent.com'}
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
            </Field>
            <Field label="Client secret">
              <input
                className="field"
                type="password"
                required
                maxLength={300}
                autoComplete="off"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
              />
            </Field>
          </div>
          <p className="mt-3 text-[0.8125rem] text-ink-3">
            They stay on the machine running Lifelog, in <code className="text-xs">data/lifelog.db</code>.
          </p>
        </Step>
      </ol>
      <div className="mt-6 flex justify-end">
        <Button variant="primary" type="submit" busy={busy} disabled={!clientId.trim() || !clientSecret.trim()} className="max-lg:w-full">
          Save and connect
        </Button>
      </div>
    </form>
  );
}

const Step = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <li className="flex gap-3.5">
    <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-wash text-xs font-semibold text-accent-strong tabular-nums">
      {n}
    </span>
    <div className="min-w-0 flex-1 pt-0.5">
      <h3 className="mb-1 font-medium">{title}</h3>
      {children}
    </div>
  </li>
);

const ExternalLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
    {children}
    <ArrowUpRight className="ml-0.5 inline size-3.5 align-[-0.15em]" aria-hidden />
  </a>
);

function CopyField({ value, label }: { value: string; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    input.current?.select();
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // No clipboard API over plain http, as on a phone on the home network.
      if (!document.execCommand('copy')) return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="field mt-2.5 flex items-center gap-2 !bg-rail !py-1 !pr-1">
      <input
        ref={input}
        readOnly
        aria-label={label}
        value={value}
        onFocus={(e) => e.target.select()}
        className="min-w-0 flex-1 bg-transparent text-ellipsis lg:text-[0.8125rem]"
      />
      <button
        type="button"
        onClick={() => void copy()}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-card px-2.5 text-[0.8125rem] font-medium transition hover:bg-hover lg:h-7.5"
      >
        {copied ? <Check className="size-3.5 text-accent" strokeWidth={2.4} /> : <Copy className="size-3.5" />}
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}

/** Google only returns to https addresses and localhost, so a phone on the home network can't sign in itself. */
export function LocalOnlyNote({ status }: { status: GooglePhotosStatus }) {
  const { protocol, hostname } = new URL(status.redirectUri);
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname);
  if (local || (protocol === 'https:' && !/^[\d.]+$/.test(hostname))) return null;
  return (
    <p className="mt-3 rounded-xl bg-wash px-3.5 py-3 text-left text-[0.8125rem] text-pretty text-ink-2">
      Google won’t sign in through <span className="font-medium break-all text-ink">{hostname}</span>. On the computer that runs Lifelog, open it at{' '}
      <span className="font-medium text-ink">localhost</span> and connect there once. This device is then connected too.
    </p>
  );
}
