import { execFile, execFileSync } from 'node:child_process';

function readScutil(key: 'ComputerName' | 'LocalHostName'): string | null {
  try {
    const value = execFileSync('/usr/sbin/scutil', ['--get', key], { encoding: 'utf8' }).trim();
    return value || null;
  } catch {
    return null;
  }
}

/**
 * Announces the server on the local network with macOS's own dns-sd, so the iPhone app finds it
 * without anyone typing an address. Returns a function that stops announcing.
 */
export function announce(port: number, host: string): () => void {
  if (process.platform !== 'darwin' || !['0.0.0.0', '::'].includes(host)) return () => {};
  const localHost = readScutil('LocalHostName');
  if (!localHost) return () => {};
  const displayName = readScutil('ComputerName') ?? localHost;
  try {
    const args = ['-R', displayName, '_lifelog._tcp', 'local', String(port), `url=http://${localHost}.local:${port}`];
    const child = execFile('/usr/bin/dns-sd', args, () => {});
    child.unref();
    const stop = () => {
      if (!child.killed) child.kill();
    };
    process.once('exit', stop);
    return () => {
      process.off('exit', stop);
      stop();
    };
  } catch {
    return () => {}; // The address can still be typed in.
  }
}
