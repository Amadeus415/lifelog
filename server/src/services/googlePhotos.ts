import crypto from 'node:crypto';
import type { AppConfig } from '../config.js';
import type { DB } from '../db/database.js';
import { badRequest, HttpError, notFound } from '../middleware/error.js';
import type { ItemDTO, PhotoDTO, Season } from '../types.js';
import type { ItemService } from './items.js';
import type { MediaService } from './media.js';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const PICKER_API_BASE = 'https://photospicker.googleapis.com/v1';

const SCOPES = [
  'https://www.googleapis.com/auth/photospicker.mediaitems.readonly',
  'openid',
  'email',
].join(' ');

const META_CONFIG_KEY = 'google_photos_config';
const META_TOKENS_KEY = 'google_photos_tokens';
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;
const SESSION_CACHE_TTL_MS = 60 * 60 * 1000;

interface StoredOAuthConfig {
  clientId: string;
  clientSecret: string;
}

interface StoredTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // unix ms
  accountEmail?: string;
}

interface PendingAuthState {
  verifier: string;
  redirectUri: string;
  createdAt: number;
}

export interface PickedPhotoItem {
  id: string;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  createTime: string | null;
  previewUrl: string;
}

interface CachedMediaRecord extends PickedPhotoItem {
  baseUrl: string;
}

interface SessionMediaCacheEntry {
  items: Map<string, CachedMediaRecord>;
  skippedVideosCount: number;
  cachedAt: number;
}

export interface GooglePhotosStatusDTO {
  configured: boolean;
  source: 'database' | 'env' | 'none';
  clientIdPreview: string | null;
  connected: boolean;
  accountEmail: string | null;
  redirectUri: string;
}

export interface PickerSessionDTO {
  sessionId: string;
  pickerUri: string;
  autocloseUri: string;
  mediaItemsSet: boolean;
  pollIntervalMs: number;
  timeoutMs: number;
  expireTime: string | null;
}

export interface ImportGooglePhotosInput {
  mode: 'one_item' | 'separate_items' | 'attach_to_item';
  itemId?: string;
  title?: string;
  notes?: string;
  brand?: string;
  color?: string;
  size?: string;
  weightGrams?: number | null;
  season?: Season;
  tags?: string[];
  sectionIds?: string[];
  mediaItems: Array<{
    id: string;
    title?: string;
  }>;
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function parseGoogleDurationMs(duration: unknown, fallbackMs: number): number {
  if (typeof duration !== 'string') return fallbackMs;
  const match = duration.trim().match(/^(\d+(?:\.\d+)?)s$/);
  if (!match) return fallbackMs;
  const ms = Math.round(Number(match[1]) * 1000);
  return Number.isFinite(ms) && ms > 0 ? ms : fallbackMs;
}

function titleFromFilename(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt
    .replace(/^PXL_\d{8}_\d+/i, '')
    .replace(/^IMG[_-]?\d+/i, '')
    .replace(/^DSC[_-]?\d+/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function maskClientId(clientId: string): string {
  const trimmed = clientId.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 10)}…${trimmed.slice(-18)}`;
}

export class GooglePhotosService {
  private readonly pendingStates = new Map<string, PendingAuthState>();
  private readonly sessionMediaCache = new Map<string, SessionMediaCacheEntry>();
  private readonly fetchFn: typeof fetch;

  constructor(
    private readonly db: DB,
    private readonly config: AppConfig,
    private readonly media: MediaService,
    private readonly items: ItemService,
  ) {
    this.fetchFn = config.fetchImpl ?? globalThis.fetch;
  }

  getStatus(origin: string): GooglePhotosStatusDTO {
    const resolved = this.resolveOAuthConfig();
    const tokens = this.getStoredTokens();
    const redirectUri = this.resolveRedirectUri(origin);

    return {
      configured: resolved.config !== null,
      source: resolved.source,
      clientIdPreview: resolved.config ? maskClientId(resolved.config.clientId) : null,
      connected: Boolean(resolved.config && tokens?.accessToken),
      accountEmail: tokens?.accountEmail ?? null,
      redirectUri,
    };
  }

  saveConfig(input: { clientId: string; clientSecret: string }): void {
    const clientId = input.clientId.trim();
    const clientSecret = input.clientSecret.trim();
    if (!clientId || !clientSecret) {
      throw badRequest('Both Google Client ID and Client Secret are required');
    }

    const prev = this.getStoredConfig();
    this.setMeta(META_CONFIG_KEY, { clientId, clientSecret } satisfies StoredOAuthConfig);

    // If clientId changed, clear any stale tokens from the previous client
    if (prev && prev.clientId !== clientId) {
      this.deleteMeta(META_TOKENS_KEY);
    }
  }

  createAuthUrl(origin: string): { url: string; redirectUri: string } {
    const { config } = this.resolveOAuthConfig();
    if (!config) {
      throw badRequest('Google Photos OAuth Client ID and Secret are not configured yet');
    }

    this.pruneExpiredStates();

    const state = base64Url(crypto.randomBytes(24));
    const verifier = base64Url(crypto.randomBytes(32));
    const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
    const redirectUri = this.resolveRedirectUri(origin);

    this.pendingStates.set(state, {
      verifier,
      redirectUri,
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPES,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });

    return {
      url: `${GOOGLE_AUTH_URL}?${params.toString()}`,
      redirectUri,
    };
  }

  async handleCallback(params: { code?: string; state?: string; error?: string }): Promise<{
    accountEmail: string | null;
  }> {
    if (params.error) {
      throw badRequest(
        params.error === 'access_denied'
          ? 'Google sign-in was cancelled'
          : `Google sign-in failed: ${params.error}`,
      );
    }

    if (!params.code || !params.state) {
      throw badRequest('Missing OAuth authorization code or state');
    }

    this.pruneExpiredStates();
    const pending = this.pendingStates.get(params.state);
    if (!pending) {
      throw badRequest('OAuth sign-in session expired or is invalid. Please try connecting again.');
    }
    this.pendingStates.delete(params.state);

    const { config } = this.resolveOAuthConfig();
    if (!config) {
      throw badRequest('Google Photos OAuth credentials are not configured');
    }

    const tokenRes = await this.fetchFn(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: params.code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: pending.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: pending.verifier,
      }),
    });

    const tokenBody = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenBody.access_token) {
      throw new HttpError(
        502,
        'GOOGLE_OAUTH_ERROR',
        tokenBody.error_description ?? tokenBody.error ?? 'Failed to exchange Google authorization code',
      );
    }

    const existing = this.getStoredTokens();
    const accessToken = tokenBody.access_token;
    const refreshToken = tokenBody.refresh_token ?? existing?.refreshToken;
    const expiresInSec = Number(tokenBody.expires_in ?? 3600);
    const expiresAt = Date.now() + expiresInSec * 1000;

    let accountEmail: string | undefined = existing?.accountEmail;
    try {
      const userRes = await this.fetchFn(GOOGLE_USERINFO_URL, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (userRes.ok) {
        const profile = (await userRes.json()) as { email?: string };
        if (profile.email) accountEmail = profile.email;
      }
    } catch {
      // Best-effort profile lookup
    }

    this.setMeta(META_TOKENS_KEY, {
      accessToken,
      refreshToken,
      expiresAt,
      accountEmail,
    } satisfies StoredTokens);

    return { accountEmail: accountEmail ?? null };
  }

  async disconnect(options: { clearConfig?: boolean } = {}): Promise<void> {
    const tokens = this.getStoredTokens();
    const tokenToRevoke = tokens?.refreshToken ?? tokens?.accessToken;
    if (tokenToRevoke) {
      try {
        await this.fetchFn(GOOGLE_REVOKE_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: tokenToRevoke }),
        });
      } catch {
        // Best-effort remote revoke
      }
    }
    this.deleteMeta(META_TOKENS_KEY);
    if (options.clearConfig) {
      this.deleteMeta(META_CONFIG_KEY);
    }
    this.sessionMediaCache.clear();
  }

  async createPickerSession(options: { maxItemCount?: number } = {}): Promise<PickerSessionDTO> {
    const accessToken = await this.getValidAccessToken();
    const body: Record<string, unknown> = {};
    if (options.maxItemCount && options.maxItemCount > 0) {
      body.pickingConfig = { maxItemCount: String(Math.min(50, Math.round(options.maxItemCount))) };
    }

    const res = await this.fetchFn(`${PICKER_API_BASE}/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    const data = await this.parseGoogleApiJson<GooglePickerSessionRaw>(res, 'create Google Photos session');
    return this.mapPickerSession(data);
  }

  async getPickerSession(sessionId: string): Promise<PickerSessionDTO> {
    const accessToken = await this.getValidAccessToken();
    const res = await this.fetchFn(`${PICKER_API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    const data = await this.parseGoogleApiJson<GooglePickerSessionRaw>(res, 'check Google Photos session');
    return this.mapPickerSession(data);
  }

  async deletePickerSession(sessionId: string): Promise<void> {
    this.sessionMediaCache.delete(sessionId);
    try {
      const accessToken = await this.getValidAccessToken();
      await this.fetchFn(`${PICKER_API_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      // Best-effort cleanup
    }
  }

  async listSessionMedia(sessionId: string): Promise<{
    mediaItems: PickedPhotoItem[];
    skippedVideosCount: number;
  }> {
    this.pruneExpiredSessionCaches();
    const cached = this.sessionMediaCache.get(sessionId);
    if (cached) {
      return {
        mediaItems: [...cached.items.values()].map(stripBaseUrl),
        skippedVideosCount: cached.skippedVideosCount,
      };
    }

    const accessToken = await this.getValidAccessToken();
    const collected = new Map<string, CachedMediaRecord>();
    let skippedVideosCount = 0;
    let pageToken: string | undefined;

    for (let page = 0; page < 5; page++) {
      const url = new URL(`${PICKER_API_BASE}/mediaItems`);
      url.searchParams.set('sessionId', sessionId);
      url.searchParams.set('pageSize', '100');
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const res = await this.fetchFn(url.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      const data = await this.parseGoogleApiJson<{
        mediaItems?: GooglePickedMediaItemRaw[];
        nextPageToken?: string;
      }>(res, 'list selected Google Photos');

      for (const raw of data.mediaItems ?? []) {
        const mimeType = raw.mediaFile?.mimeType ?? '';
        const isPhoto = raw.type === 'PHOTO' || (!raw.type && mimeType.startsWith('image/'));
        if (!isPhoto) {
          skippedVideosCount += 1;
          continue;
        }
        const baseUrl = raw.mediaFile?.baseUrl;
        if (!raw.id || !baseUrl) continue;

        const filename = raw.mediaFile?.filename || `${raw.id}.jpg`;
        const width = Number(raw.mediaFile?.mediaFileMetadata?.width ?? 0);
        const height = Number(raw.mediaFile?.mediaFileMetadata?.height ?? 0);

        collected.set(raw.id, {
          id: raw.id,
          filename,
          mimeType: mimeType || 'image/jpeg',
          width: Number.isFinite(width) ? width : 0,
          height: Number.isFinite(height) ? height : 0,
          createTime: raw.createTime ?? null,
          previewUrl: `/api/v1/integrations/google-photos/sessions/${encodeURIComponent(sessionId)}/preview/${encodeURIComponent(raw.id)}`,
          baseUrl,
        });
      }

      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    this.sessionMediaCache.set(sessionId, {
      items: collected,
      skippedVideosCount,
      cachedAt: Date.now(),
    });

    return {
      mediaItems: [...collected.values()].map(stripBaseUrl),
      skippedVideosCount,
    };
  }

  async fetchPreviewImage(
    sessionId: string,
    mediaItemId: string,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const record = await this.resolveCachedMedia(sessionId, mediaItemId);
    const accessToken = await this.getValidAccessToken();
    const res = await this.fetchFn(`${record.baseUrl}=w480-h640`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!res.ok) {
      throw new HttpError(502, 'GOOGLE_PHOTO_FETCH_ERROR', 'Could not load preview from Google Photos');
    }
    const arrayBuf = await res.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuf),
      contentType: res.headers.get('content-type') || 'image/jpeg',
    };
  }

  async importSelectedPhotos(
    sessionId: string,
    input: ImportGooglePhotosInput,
  ): Promise<{ items: ItemDTO[]; photos: PhotoDTO[]; importedCount: number }> {
    if (!input.mediaItems || input.mediaItems.length === 0) {
      throw badRequest('Select at least one photo to import');
    }

    if (input.mode === 'attach_to_item') {
      if (!input.itemId) {
        throw badRequest('itemId is required when attaching photos to an existing item');
      }
      this.items.getById(input.itemId); // ensure item exists before downloading
    }

    const accessToken = await this.getValidAccessToken();

    // Ensure session media cache is populated
    if (!this.sessionMediaCache.has(sessionId)) {
      await this.listSessionMedia(sessionId);
    }

    const downloaded: Array<{ record: CachedMediaRecord; title?: string; buffer: Buffer }> = [];
    for (const entry of input.mediaItems) {
      const record = await this.resolveCachedMedia(sessionId, entry.id);
      const buffer = await this.downloadFullPhoto(record.baseUrl, accessToken);
      downloaded.push({ record, title: entry.title, buffer });
    }

    const createdPhotos: PhotoDTO[] = [];
    const createdItems: ItemDTO[] = [];

    if (input.mode === 'attach_to_item' && input.itemId) {
      for (const d of downloaded) {
        const photo = await this.media.saveImageBuffer(d.buffer, {
          originalName: d.record.filename,
          itemId: input.itemId,
        });
        createdPhotos.push(photo);
      }
      createdItems.push(this.items.getById(input.itemId));
    } else if (input.mode === 'one_item') {
      const photoIds: string[] = [];
      for (const d of downloaded) {
        const photo = await this.media.saveImageBuffer(d.buffer, {
          originalName: d.record.filename,
        });
        createdPhotos.push(photo);
        photoIds.push(photo.id);
      }
      const fallbackTitle =
        input.title?.trim() ||
        titleFromFilename(downloaded[0]!.record.filename) ||
        'Imported photo';

      const item = this.items.create({
        title: fallbackTitle,
        notes: input.notes ?? '',
        brand: input.brand ?? '',
        color: input.color ?? '',
        size: input.size ?? '',
        weightGrams: input.weightGrams ?? null,
        season: input.season ?? 'all-season',
        tags: input.tags ?? [],
        sectionIds: input.sectionIds ?? [],
        photoIds,
      });
      createdItems.push(item);
    } else {
      // separate_items: reverse so the first selected photo is newest and leads the grid
      for (const d of [...downloaded].reverse()) {
        const photo = await this.media.saveImageBuffer(d.buffer, {
          originalName: d.record.filename,
        });
        createdPhotos.push(photo);
        const itemTitle =
          d.title?.trim() || titleFromFilename(d.record.filename) || 'Untitled item';
        const item = this.items.create({
          title: itemTitle,
          notes: input.notes ?? '',
          brand: input.brand ?? '',
          color: input.color ?? '',
          size: input.size ?? '',
          weightGrams: input.weightGrams ?? null,
          season: input.season ?? 'all-season',
          tags: input.tags ?? [],
          sectionIds: input.sectionIds ?? [],
          photoIds: [photo.id],
        });
        createdItems.push(item);
      }
      createdItems.reverse();
    }

    // Best-effort cleanup of picker session once imported
    void this.deletePickerSession(sessionId);

    return {
      items: createdItems,
      photos: createdPhotos,
      importedCount: createdPhotos.length,
    };
  }

  private async downloadFullPhoto(baseUrl: string, accessToken: string): Promise<Buffer> {
    // Request =w2048-h2048 so Google Photos delivers high-res JPEG/WebP (auto-transcoding iPhone HEIC/RAW)
    const res = await this.fetchFn(`${baseUrl}=w2048-h2048`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new HttpError(502, 'GOOGLE_PHOTO_DOWNLOAD_ERROR', 'Failed to download photo from Google Photos');
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) {
      throw new HttpError(502, 'GOOGLE_PHOTO_DOWNLOAD_ERROR', 'Downloaded photo from Google Photos was empty');
    }
    if (buf.length > this.config.maxUploadBytes) {
      throw badRequest('Photo from Google Photos exceeds maximum allowed size');
    }
    return buf;
  }

  private async resolveCachedMedia(sessionId: string, mediaItemId: string): Promise<CachedMediaRecord> {
    if (!this.sessionMediaCache.has(sessionId)) {
      await this.listSessionMedia(sessionId);
    }
    const entry = this.sessionMediaCache.get(sessionId);
    const record = entry?.items.get(mediaItemId);
    if (!record) {
      throw notFound(`Selected Google Photo ${mediaItemId} not found in session`);
    }
    return record;
  }

  private async getValidAccessToken(): Promise<string> {
    const tokens = this.getStoredTokens();
    if (!tokens?.accessToken) {
      throw new HttpError(401, 'GOOGLE_NOT_CONNECTED', 'Google Photos is not connected');
    }

    // Refresh if expired or within 60 seconds of expiry
    if (tokens.expiresAt > Date.now() + 60_000) {
      return tokens.accessToken;
    }

    if (!tokens.refreshToken) {
      this.deleteMeta(META_TOKENS_KEY);
      throw new HttpError(401, 'GOOGLE_TOKEN_EXPIRED', 'Google Photos session expired. Please reconnect.');
    }

    const { config } = this.resolveOAuthConfig();
    if (!config) {
      throw new HttpError(401, 'GOOGLE_NOT_CONFIGURED', 'Google Photos OAuth credentials are missing');
    }

    const res = await this.fetchFn(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: tokens.refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    const body = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !body.access_token) {
      if (body.error === 'invalid_grant') {
        this.deleteMeta(META_TOKENS_KEY);
        throw new HttpError(401, 'GOOGLE_TOKEN_EXPIRED', 'Google Photos access expired. Please reconnect.');
      }
      throw new HttpError(
        502,
        'GOOGLE_OAUTH_ERROR',
        body.error_description ?? body.error ?? 'Failed to refresh Google Photos token',
      );
    }

    const updated: StoredTokens = {
      ...tokens,
      accessToken: body.access_token,
      expiresAt: Date.now() + Number(body.expires_in ?? 3600) * 1000,
    };
    this.setMeta(META_TOKENS_KEY, updated);
    return updated.accessToken;
  }

  private async parseGoogleApiJson<T>(res: Response, action: string): Promise<T> {
    const body = (await res.json().catch(() => ({}))) as {
      error?: { code?: number; message?: string; status?: string };
    };
    if (res.status === 401) {
      this.deleteMeta(META_TOKENS_KEY);
      throw new HttpError(401, 'GOOGLE_TOKEN_EXPIRED', 'Google Photos authorization expired. Please reconnect.');
    }
    if (!res.ok) {
      const msg = body.error?.message ?? `Google Photos API returned ${res.status} while trying to ${action}`;
      throw new HttpError(res.status === 404 ? 404 : 502, 'GOOGLE_API_ERROR', msg);
    }
    return body as T;
  }

  private mapPickerSession(raw: GooglePickerSessionRaw): PickerSessionDTO {
    const pickerUri = raw.pickerUri ?? '';
    const autocloseUri = pickerUri
      ? pickerUri.endsWith('/autoclose')
        ? pickerUri
        : `${pickerUri.replace(/\/+$/, '')}/autoclose`
      : '';
    return {
      sessionId: raw.id,
      pickerUri,
      autocloseUri,
      mediaItemsSet: Boolean(raw.mediaItemsSet),
      pollIntervalMs: Math.max(1500, Math.min(10_000, parseGoogleDurationMs(raw.pollingConfig?.pollInterval, 3000))),
      timeoutMs: parseGoogleDurationMs(raw.pollingConfig?.timeoutIn, 30 * 60 * 1000),
      expireTime: raw.expireTime ?? null,
    };
  }

  private resolveOAuthConfig(): { config: StoredOAuthConfig | null; source: 'database' | 'env' | 'none' } {
    const fromDb = this.getStoredConfig();
    if (fromDb?.clientId && fromDb?.clientSecret) {
      return { config: fromDb, source: 'database' };
    }
    if (this.config.googleClientId && this.config.googleClientSecret) {
      return {
        config: {
          clientId: this.config.googleClientId,
          clientSecret: this.config.googleClientSecret,
        },
        source: 'env',
      };
    }
    return { config: null, source: 'none' };
  }

  private resolveRedirectUri(origin: string): string {
    if (this.config.googleRedirectUri) {
      return this.config.googleRedirectUri;
    }
    const cleanOrigin = origin.replace(/\/+$/, '');
    return `${cleanOrigin}/api/v1/integrations/google-photos/callback`;
  }

  private getStoredConfig(): StoredOAuthConfig | null {
    return this.getMeta<StoredOAuthConfig>(META_CONFIG_KEY);
  }

  private getStoredTokens(): StoredTokens | null {
    return this.getMeta<StoredTokens>(META_TOKENS_KEY);
  }

  private getMeta<T>(key: string): T | null {
    const row = this.db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return null;
    }
  }

  private setMeta(key: string, value: unknown): void {
    this.db
      .prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)')
      .run(key, JSON.stringify(value));
  }

  private deleteMeta(key: string): void {
    this.db.prepare('DELETE FROM app_meta WHERE key = ?').run(key);
  }

  private pruneExpiredStates(): void {
    const cutoff = Date.now() - OAUTH_STATE_TTL_MS;
    for (const [key, value] of this.pendingStates) {
      if (value.createdAt < cutoff) {
        this.pendingStates.delete(key);
      }
    }
  }

  private pruneExpiredSessionCaches(): void {
    const cutoff = Date.now() - SESSION_CACHE_TTL_MS;
    for (const [key, value] of this.sessionMediaCache) {
      if (value.cachedAt < cutoff) {
        this.sessionMediaCache.delete(key);
      }
    }
  }
}

function stripBaseUrl(record: CachedMediaRecord): PickedPhotoItem {
  const { baseUrl: _omitted, ...publicItem } = record;
  return publicItem;
}

interface GooglePickerSessionRaw {
  id: string;
  pickerUri?: string;
  mediaItemsSet?: boolean;
  expireTime?: string;
  pollingConfig?: {
    pollInterval?: string;
    timeoutIn?: string;
  };
}

interface GooglePickedMediaItemRaw {
  id?: string;
  createTime?: string;
  type?: 'TYPE_UNSPECIFIED' | 'PHOTO' | 'VIDEO';
  mediaFile?: {
    baseUrl?: string;
    mimeType?: string;
    filename?: string;
    mediaFileMetadata?: {
      width?: number | string;
      height?: number | string;
    };
  };
}
