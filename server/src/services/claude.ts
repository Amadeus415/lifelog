import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type { AppConfig } from '../config.ts';
import type { DB } from '../db/database.ts';
import { HttpError } from '../middleware/error.ts';

const run = promisify(execFile);
const MODEL = 'claude-opus-5-5';
const STATUS_TTL_MS = 60_000;
const TIMEOUT_MS = 180_000;

export type ClaudeContent =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg'; data: string } };

export interface ClaudeStatus {
  /** Ready to use: installed, signed in and switched on. */
  ready: boolean;
  /** Whether the person wants AI at all. */
  enabled: boolean;
  /** Who is signed in, so it's clear whose plan is used and where photos go. */
  account: string | null;
  /** Why it isn't ready, in words fit for the screen. */
  reason: string;
}

interface AskOptions {
  system: string;
  content: ClaudeContent[];
  effort: 'low' | 'medium';
  signal?: AbortSignal;
}

const unavailable = (message: string) => new HttpError(503, 'AI_UNAVAILABLE', message);

/**
 * Talks to Claude through the Claude Code command already signed in on this computer, so there's no
 * API key to manage. It runs with every tool switched off: it can look and answer, nothing else.
 */
export class Claude {
  private checked: { at: number; status: Promise<Omit<ClaudeStatus, 'enabled'>> } | undefined;

  private readonly db: DB;
  private readonly config: AppConfig;

  constructor(db: DB, config: AppConfig) {
    this.db = db;
    this.config = config;
  }

  async status(): Promise<ClaudeStatus> {
    if (!this.checked || Date.now() - this.checked.at > STATUS_TTL_MS) this.checked = { at: Date.now(), status: this.check() };
    const status = await this.checked.status;
    if (!this.enabled) return { ...status, enabled: false, ready: false, reason: 'AI is switched off in Settings.' };
    return { ...status, enabled: true };
  }

  setEnabled(on: boolean): void {
    this.db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('ai_enabled', ?)").run(String(on));
    this.checked = undefined;
  }

  /** One answer in the shape of a JSON schema. */
  async askFor<T>(schema: object, options: AskOptions): Promise<T> {
    const result = await this.run(['--json-schema', JSON.stringify(schema)], options);
    if (!result.structured_output) throw unavailable('Claude’s answer didn’t make sense. Try again.');
    return result.structured_output as T;
  }

  /** Free text, handed over as it's written. */
  async stream(options: AskOptions & { onText: (text: string) => void }): Promise<void> {
    await this.run(['--include-partial-messages'], options, options.onText);
  }

  private get enabled(): boolean {
    const row = this.db.prepare("SELECT value FROM app_meta WHERE key = 'ai_enabled'").get() as { value: string } | undefined;
    return row?.value !== 'false';
  }

  private async check(): Promise<Omit<ClaudeStatus, 'enabled'>> {
    const off = (reason: string) => ({ ready: false, account: null, reason });
    if (!this.config.claudeBin) return off('AI isn’t set up on this server.');
    // Signed out, it still prints JSON but exits with an error.
    const output = await run(this.config.claudeBin, ['auth', 'status'], { timeout: 15_000, cwd: os.tmpdir() }).then(
      ({ stdout }) => stdout,
      (err: { stdout?: string }) => err.stdout ?? '',
    );
    try {
      const info = JSON.parse(output) as { loggedIn: boolean; email?: string };
      if (!info.loggedIn) return off('Claude Code is signed out. Run “claude auth login” on the computer running Lifelog.');
      return { ready: true, account: info.email ?? null, reason: '' };
    } catch {
      return off('Claude Code isn’t installed on the computer running Lifelog.');
    }
  }

  private async run(
    extra: string[],
    { system, content, effort, signal }: AskOptions,
    onText?: (text: string) => void,
  ): Promise<{ structured_output?: unknown }> {
    const status = await this.status();
    if (!status.ready) throw unavailable(status.reason);

    return new Promise((resolve, reject) => {
      const child = spawn(
        this.config.claudeBin,
        [
          '-p', '--safe-mode', '--no-session-persistence', '--strict-mcp-config', '--tools', '',
          '--model', MODEL, '--effort', effort, '--system-prompt', system,
          '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...extra,
        ],
        { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], signal, timeout: TIMEOUT_MS },
      );
      let pending = '';
      let result: { is_error?: boolean; result?: string; structured_output?: unknown } | undefined;

      const read = (line: string) => {
        if (!line.trim()) return;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          return;
        }
        if (message.type === 'result') result = message;
        const delta = message.type === 'stream_event' ? message.event?.delta : undefined;
        if (delta?.type === 'text_delta') onText?.(delta.text);
      };

      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        const lines = (pending + chunk).split('\n');
        pending = lines.pop()!;
        lines.forEach(read);
      });
      child.on('error', reject);
      child.on('close', () => {
        read(pending);
        if (result && !result.is_error) resolve(result);
        else {
          this.checked = undefined; // Signing out is a likely cause, so look again next time.
          reject(unavailable(result?.result?.slice(0, 200) || 'Claude didn’t answer. Try again in a moment.'));
        }
      });
      child.stdin.on('error', () => {}); // It may exit before reading everything; 'close' reports that.
      child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
    });
  }
}
