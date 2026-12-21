import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  uploadsDir: string;
  displayDir: string;
  thumbsDir: string;
  originalsDir: string;
  /** Where the compiled photo helper is kept. */
  binDir: string;
  nativeDir: string;
  /** The Claude Code command, used for tagging and advice. Empty turns AI off. */
  claudeBin: string;
  seedAssetsDir: string;
  webDistDir: string;
  maxUploadBytes: number;
  autoSeed: boolean;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRedirectUri?: string;
  fetchImpl?: typeof fetch;
}

export function createConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const repoRoot = path.resolve(__dirname, '..', '..');
  const dataDir = overrides.dataDir ?? process.env.LIFELOG_DATA_DIR ?? path.join(repoRoot, 'data');
  const uploadsDir = overrides.uploadsDir ?? path.join(dataDir, 'uploads');

  return {
    port: overrides.port ?? Number(process.env.PORT ?? 3001),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    dataDir,
    dbPath: overrides.dbPath ?? process.env.LIFELOG_DB_PATH ?? path.join(dataDir, 'lifelog.db'),
    uploadsDir,
    displayDir: overrides.displayDir ?? path.join(uploadsDir, 'display'),
    thumbsDir: overrides.thumbsDir ?? path.join(uploadsDir, 'thumbs'),
    originalsDir: overrides.originalsDir ?? path.join(uploadsDir, 'originals'),
    binDir: overrides.binDir ?? path.join(dataDir, 'bin'),
    nativeDir: overrides.nativeDir ?? path.join(repoRoot, 'server', 'native'),
    claudeBin: overrides.claudeBin ?? process.env.LIFELOG_CLAUDE_BIN ?? 'claude',
    seedAssetsDir: overrides.seedAssetsDir ?? path.join(repoRoot, 'server', 'seed-assets'),
    webDistDir: overrides.webDistDir ?? path.join(repoRoot, 'web', 'dist'),
    maxUploadBytes: overrides.maxUploadBytes ?? 25 * 1024 * 1024, // 25MB per image
    autoSeed: overrides.autoSeed ?? process.env.LIFELOG_AUTO_SEED !== 'false',
    googleClientId: overrides.googleClientId ?? process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: overrides.googleClientSecret ?? process.env.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: overrides.googleRedirectUri ?? process.env.GOOGLE_REDIRECT_URI,
    fetchImpl: overrides.fetchImpl,
  };
}
