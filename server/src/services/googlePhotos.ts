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
const META_SAVED_ALBUMS_KEY = 'google_photos_saved_albums';
const META_IMPORTED_IDS_KEY = 'google_photos_imported_ids';
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;
const SESSION_CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_IMPORTED_IDS = 2000;
const MAX_SAVED_ALBUMS = 30;
const MAX_SHARE_PHOTOS = 200;
const SHARE_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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
  alreadyImported?: boolean;
}

export interface SavedGooglePhotosAlbumDTO {
  id: string;
  url: string;
  title: string;
  photoCount: number;
  lastSyncedAt: string;
}

export interface ShareLinkResultDTO {
  sessionId: string;
  title: string | null;
  resolvedUrl: string;
  mediaItems: PickedPhotoItem[];
  skippedVideosCount: number;
  newCount: number;
  savedAlbum: SavedGooglePhotosAlbumDTO | null;
}

interface CachedMediaRecord extends PickedPhotoItem {
  baseUrl: string;
}

interface SessionMediaCacheEntry {
  items: Map<string, CachedMediaRecord>;
  skippedVideosCount: number;
  cachedAt: number;
  requiresAuth: boolean;
}

export interface GooglePhotosStatusDTO {
  configured: boolean;
  source: 'database' | 'env' | 'none';
  clientIdPreview: string | null;
  connected: boolean;
  accountEmail: string | null;
  redirectUri: string;
  savedAlbums: SavedGooglePhotosAlbumDTO[];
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
      savedAlbums: this.getSavedAlbums(),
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

  async loadShareLink(input: {
    url: string;
    saveAlbum?: boolean;
    albumTitle?: string;
  }): Promise<ShareLinkResultDTO> {
    const normalizedInputUrl = validateGooglePhotosShareUrl(input.url);
    const { html, finalUrl } = await this.fetchGooglePhotosSharePage(normalizedInputUrl);
    const extracted = extractSharedPhotosFromHtml(html);

    if (extracted.photos.length === 0 && extracted.skippedVideosCount === 0) {
      throw badRequest(
        'No photos were found at that link. Make sure you shared an album or photos in Google Photos with link sharing turned on.',
      );
    }

    this.pruneExpiredSessionCaches();
    const sessionId = `share-${crypto.randomUUID()}`;
    const importedIds = this.getImportedIdsSet();
    const collected = new Map<string, CachedMediaRecord>();

    for (const [index, photo] of extracted.photos.slice(0, MAX_SHARE_PHOTOS).entries()) {
      const alreadyImported = importedIds.has(photo.id);
      collected.set(photo.id, {
        id: photo.id,
        filename: `photo-${index + 1}.jpg`,
        mimeType: 'image/jpeg',
        width: photo.width,
        height: photo.height,
        createTime: photo.createTime,
        previewUrl: `/api/v1/integrations/google-photos/sessions/${encodeURIComponent(sessionId)}/preview/${encodeURIComponent(photo.id)}`,
        alreadyImported,
        baseUrl: photo.baseUrl,
      });
    }

    this.sessionMediaCache.set(sessionId, {
      items: collected,
      skippedVideosCount: extracted.skippedVideosCount,
      cachedAt: Date.now(),
      requiresAuth: false,
    });

    const resolvedTitle = input.albumTitle?.trim() || extracted.title || null;
    const existingAlbum = this.findSavedAlbumByUrl(normalizedInputUrl, finalUrl);
    let savedAlbum: SavedGooglePhotosAlbumDTO | null = existingAlbum;

    if (input.saveAlbum || existingAlbum) {
      savedAlbum = this.upsertSavedAlbum({
        id: existingAlbum?.id,
        url: existingAlbum?.url ?? normalizedInputUrl,
        title: input.albumTitle?.trim() || existingAlbum?.title || extracted.title || 'Google Photos album',
        photoCount: collected.size,
      });
    }

    const mediaItems = [...collected.values()].map(stripBaseUrl);
    const newCount = mediaItems.filter((item) => !item.alreadyImported).length;

    return {
      sessionId,
      title: savedAlbum?.title ?? resolvedTitle,
      resolvedUrl: finalUrl,
      mediaItems,
      skippedVideosCount: extracted.skippedVideosCount,
      newCount,
      savedAlbum,
    };
  }

  deleteSavedAlbum(albumId: string): void {
    const albums = this.getSavedAlbums();
    const next = albums.filter((album) => album.id !== albumId);
    if (next.length === albums.length) {
      throw notFound(`Saved album ${albumId} not found`);
    }
    this.setMeta(META_SAVED_ALBUMS_KEY, next);
  }

  async deletePickerSession(sessionId: string): Promise<void> {
    const cached = this.sessionMediaCache.get(sessionId);
    this.sessionMediaCache.delete(sessionId);
    if (cached && !cached.requiresAuth) return;
    if (sessionId.startsWith('share-')) return;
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
      const importedIds = this.getImportedIdsSet();
      return {
        mediaItems: [...cached.items.values()].map((record) => ({
          ...stripBaseUrl(record),
          alreadyImported: importedIds.has(record.id),
        })),
        skippedVideosCount: cached.skippedVideosCount,
      };
    }

    if (sessionId.startsWith('share-')) {
      throw notFound('This Google Photos link session expired. Load the link again.');
    }

    const accessToken = await this.getValidAccessToken();
    const importedIds = this.getImportedIdsSet();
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
          alreadyImported: importedIds.has(raw.id),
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
      requiresAuth: true,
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
    const { record, requiresAuth } = await this.resolveCachedMedia(sessionId, mediaItemId);
    const headers: Record<string, string> = {};
    if (requiresAuth) {
      const accessToken = await this.getValidAccessToken();
      headers.Authorization = `Bearer ${accessToken}`;
    } else {
      assertGoogleUserContentUrl(record.baseUrl);
    }
    const res = await this.fetchFn(`${record.baseUrl}=w480-h640`, { headers });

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

    // Ensure session media cache is populated
    if (!this.sessionMediaCache.has(sessionId)) {
      await this.listSessionMedia(sessionId);
    }
    const sessionEntry = this.sessionMediaCache.get(sessionId);
    const requiresAuth = sessionEntry?.requiresAuth ?? !sessionId.startsWith('share-');
    const accessToken = requiresAuth ? await this.getValidAccessToken() : null;

    const downloaded: Array<{ record: CachedMediaRecord; title?: string; buffer: Buffer }> = [];
    for (const entry of input.mediaItems) {
      const { record } = await this.resolveCachedMedia(sessionId, entry.id);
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

    this.recordImportedIds(downloaded.map((d) => d.record.id));

    // Best-effort cleanup of picker session once imported
    void this.deletePickerSession(sessionId);

    return {
      items: createdItems,
      photos: createdPhotos,
      importedCount: createdPhotos.length,
    };
  }

  private async downloadFullPhoto(baseUrl: string, accessToken: string | null): Promise<Buffer> {
    const headers: Record<string, string> = {};
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    } else {
      assertGoogleUserContentUrl(baseUrl);
    }
    // Request =w2048-h2048 so Google Photos delivers high-res JPEG/WebP (auto-transcoding iPhone HEIC/RAW)
    const res = await this.fetchFn(`${baseUrl}=w2048-h2048`, { headers });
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

  private async resolveCachedMedia(
    sessionId: string,
    mediaItemId: string,
  ): Promise<{ record: CachedMediaRecord; requiresAuth: boolean }> {
    if (!this.sessionMediaCache.has(sessionId)) {
      await this.listSessionMedia(sessionId);
    }
    const entry = this.sessionMediaCache.get(sessionId);
    const record = entry?.items.get(mediaItemId);
    if (!entry || !record) {
      throw notFound(`Selected Google Photo ${mediaItemId} not found in session`);
    }
    return { record, requiresAuth: entry.requiresAuth };
  }

  private async fetchGooglePhotosSharePage(initialUrl: string): Promise<{ html: string; finalUrl: string }> {
    let currentUrl = initialUrl;

    for (let hop = 0; hop < 6; hop++) {
      let res: Response;
      try {
        res = await this.fetchFn(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'user-agent': SHARE_USER_AGENT,
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'accept-language': 'en-US,en;q=0.9',
          },
        });
      } catch {
        throw new HttpError(502, 'GOOGLE_SHARE_FETCH_ERROR', 'Could not reach Google Photos. Check your connection and try again.');
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new HttpError(502, 'GOOGLE_SHARE_FETCH_ERROR', 'Google Photos returned an incomplete redirect.');
        }
        const nextUrl = new URL(location, currentUrl).toString();
        const nextHost = new URL(nextUrl).hostname.toLowerCase();
        if (nextHost === 'accounts.google.com') {
          throw badRequest(
            'That link requires signing in to Google. In Google Photos, tap Share → Create link so the link can be opened here.',
          );
        }
        currentUrl = validateGooglePhotosShareUrl(nextUrl);
        continue;
      }

      if (res.status === 404) {
        throw badRequest('That Google Photos link wasn’t found. Check that the full link was copied and link sharing is still on.');
      }
      if (!res.ok) {
        throw new HttpError(502, 'GOOGLE_SHARE_FETCH_ERROR', `Google Photos returned status ${res.status} for that link.`);
      }

      const html = await res.text();
      return { html, finalUrl: res.url || currentUrl };
    }

    throw new HttpError(502, 'GOOGLE_SHARE_FETCH_ERROR', 'Too many redirects while loading that Google Photos link.');
  }

  private getSavedAlbums(): SavedGooglePhotosAlbumDTO[] {
    const raw = this.getMeta<SavedGooglePhotosAlbumDTO[]>(META_SAVED_ALBUMS_KEY);
    return Array.isArray(raw) ? raw : [];
  }

  private findSavedAlbumByUrl(inputUrl: string, resolvedUrl: string): SavedGooglePhotosAlbumDTO | null {
    const clean = (u: string) => u.trim().replace(/\/+$/, '');
    const a = clean(inputUrl);
    const b = clean(resolvedUrl);
    return this.getSavedAlbums().find((album) => {
      const saved = clean(album.url);
      return saved === a || saved === b;
    }) ?? null;
  }

  private upsertSavedAlbum(input: {
    id?: string;
    url: string;
    title: string;
    photoCount: number;
  }): SavedGooglePhotosAlbumDTO {
    const existing = this.getSavedAlbums();
    const id = input.id ?? crypto.randomUUID();
    const entry: SavedGooglePhotosAlbumDTO = {
      id,
      url: input.url,
      title: input.title.trim().slice(0, 120) || 'Google Photos album',
      photoCount: input.photoCount,
      lastSyncedAt: new Date().toISOString(),
    };
    const next = [entry, ...existing.filter((album) => album.id !== id)].slice(0, MAX_SAVED_ALBUMS);
    this.setMeta(META_SAVED_ALBUMS_KEY, next);
    return entry;
  }

  private getImportedIdsSet(): Set<string> {
    const raw = this.getMeta<string[]>(META_IMPORTED_IDS_KEY);
    return new Set(Array.isArray(raw) ? raw : []);
  }

  private recordImportedIds(ids: string[]): void {
    if (ids.length === 0) return;
    const existing = this.getMeta<string[]>(META_IMPORTED_IDS_KEY);
    const list = Array.isArray(existing) ? existing : [];
    const merged = [...new Set([...list, ...ids])];
    const bounded = merged.length > MAX_IMPORTED_IDS ? merged.slice(-MAX_IMPORTED_IDS) : merged;
    this.setMeta(META_IMPORTED_IDS_KEY, bounded);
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

const ALLOWED_SHARE_HOSTS = new Set(['photos.app.goo.gl', 'photos.google.com', 'goo.gl']);

export function validateGooglePhotosShareUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw badRequest('Paste a Google Photos share link (photos.app.goo.gl/… or photos.google.com/share/…)');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw badRequest('That doesn’t look like a valid link. Paste a Google Photos share link.');
  }

  if (parsed.protocol === 'http:') {
    parsed.protocol = 'https:';
  }
  if (parsed.protocol !== 'https:') {
    throw badRequest('Paste a Google Photos share link starting with https://');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_SHARE_HOSTS.has(host)) {
    throw badRequest('Paste a Google Photos share link (photos.app.goo.gl/… or photos.google.com/share/…)');
  }

  if (host === 'photos.app.goo.gl' && parsed.pathname.replace(/^\/+|\/+$/g, '').length < 3) {
    throw badRequest('Paste the full Google Photos share link (for example https://photos.app.goo.gl/…).');
  }

  if (host === 'goo.gl' && !parsed.pathname.startsWith('/photos/')) {
    throw badRequest('Only Google Photos share links are supported.');
  }

  if (host === 'photos.google.com' && !/^\/(?:u\/\d+\/)?(?:share|album)\//.test(parsed.pathname)) {
    throw badRequest(
      'Paste a Google Photos share link — in Google Photos, tap Share → Create link rather than copying the address bar.',
    );
  }

  return parsed.toString();
}

function assertGoogleUserContentUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw badRequest('Invalid Google Photos image URL');
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || !(host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com'))) {
    throw badRequest('Unexpected Google Photos media host');
  }
}

function isGooglePhotoImageUrl(raw: string): boolean {
  if (!raw.startsWith('https://')) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.endsWith('.googleusercontent.com')) return false;
  const pathname = parsed.pathname;
  if (pathname.startsWith('/a/') || pathname.startsWith('/a-/') || pathname.startsWith('/static/')) {
    return false;
  }
  return pathname.startsWith('/pw/') || pathname.length > 36;
}

function normalizeGooglePhotoBaseUrl(raw: string): string {
  const eqIdx = raw.indexOf('=');
  return eqIdx > 0 ? raw.slice(0, eqIdx) : raw;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)));
}

function extractPageTitle(html: string): string | null {
  const ogMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i) ??
    html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (!ogMatch?.[1]) return null;
  const cleaned = decodeHtmlEntities(ogMatch[1])
    .replace(/\s*[–—-]\s*Google Photos\s*$/i, '')
    .trim();
  if (!cleaned || /^(google photos|shared album|sign in|new photo)$/i.test(cleaned)) {
    return null;
  }
  return cleaned.slice(0, 120);
}

function extractInitDataPayloads(html: string): unknown[] {
  const payloads: unknown[] = [];
  const marker = 'AF_initDataCallback(';
  let pos = 0;

  while (pos < html.length) {
    const start = html.indexOf(marker, pos);
    if (start === -1) break;
    const dataKeyIdx = html.indexOf('data:', start + marker.length);
    const scriptEnd = html.indexOf('</script>', start + marker.length);
    if (dataKeyIdx === -1 || (scriptEnd !== -1 && dataKeyIdx > scriptEnd)) {
      pos = start + marker.length;
      continue;
    }

    let i = dataKeyIdx + 5;
    while (i < html.length && /\s/.test(html[i]!)) i++;
    const openChar = html[i];
    if (openChar !== '[' && openChar !== '{') {
      pos = i;
      continue;
    }

    const end = findBalancedJsonEnd(html, i);
    if (end === -1) {
      pos = i + 1;
      continue;
    }

    const slice = html.slice(i, end);
    try {
      payloads.push(JSON.parse(slice));
    } catch {
      // Ignore non-JSON callback blocks
    }
    pos = end;
  }

  return payloads;
}

function findBalancedJsonEnd(source: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < source.length; i++) {
    const ch = source[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function hasVideoMetadata(node: unknown, depth = 0): boolean {
  if (depth > 4 || node === null || node === undefined) return false;
  if (typeof node === 'object') {
    if (Array.isArray(node)) {
      return node.some((entry) => hasVideoMetadata(entry, depth + 1));
    }
    const obj = node as Record<string, unknown>;
    if ('76647426' in obj) return true;
    return Object.values(obj).some((val) => hasVideoMetadata(val, depth + 1));
  }
  return false;
}

function extractTimestampIso(node: unknown[]): string | null {
  for (const candidate of [node[2], node[5]]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 946684800000 && candidate <= 4102444800000) {
      return new Date(candidate).toISOString();
    }
  }
  return null;
}

function hashPhotoUrl(baseUrl: string): string {
  return `gp_${crypto.createHash('sha256').update(baseUrl).digest('hex').slice(0, 16)}`;
}

interface ExtractedSharedPhoto {
  id: string;
  baseUrl: string;
  width: number;
  height: number;
  createTime: string | null;
}

export function extractSharedPhotosFromHtml(html: string): {
  title: string | null;
  photos: ExtractedSharedPhoto[];
  skippedVideosCount: number;
} {
  const title = extractPageTitle(html);
  const byBaseUrl = new Map<string, ExtractedSharedPhoto>();
  let skippedVideosCount = 0;

  const payloads = extractInitDataPayloads(html);

  const visit = (node: unknown) => {
    if (!Array.isArray(node)) {
      if (node && typeof node === 'object') {
        for (const val of Object.values(node as Record<string, unknown>)) visit(val);
      }
      return;
    }

    // Standard Google Photos media item tuple: [itemId, [baseUrl, width, height, ...], timestampMs?, ...]
    if (
      node.length >= 2 &&
      Array.isArray(node[1]) &&
      typeof node[1][0] === 'string' &&
      isGooglePhotoImageUrl(node[1][0]) &&
      typeof node[1][1] === 'number' &&
      typeof node[1][2] === 'number'
    ) {
      const width = Math.round(node[1][1]);
      const height = Math.round(node[1][2]);
      if (width > 50 && height > 50) {
        if (hasVideoMetadata(node.slice(2))) {
          skippedVideosCount += 1;
          return;
        }
        const baseUrl = normalizeGooglePhotoBaseUrl(node[1][0]);
        if (!byBaseUrl.has(baseUrl)) {
          const id =
            typeof node[0] === 'string' && node[0].trim().length >= 6
              ? node[0].trim()
              : hashPhotoUrl(baseUrl);
          byBaseUrl.set(baseUrl, {
            id,
            baseUrl,
            width,
            height,
            createTime: extractTimestampIso(node),
          });
        }
        return;
      }
    }

    // Direct media tuple fallback inside payload: [baseUrl, width, height, ...]
    if (
      node.length >= 3 &&
      typeof node[0] === 'string' &&
      isGooglePhotoImageUrl(node[0]) &&
      typeof node[1] === 'number' &&
      typeof node[2] === 'number'
    ) {
      const width = Math.round(node[1]);
      const height = Math.round(node[2]);
      if (width > 50 && height > 50) {
        const baseUrl = normalizeGooglePhotoBaseUrl(node[0]);
        if (!byBaseUrl.has(baseUrl)) {
          byBaseUrl.set(baseUrl, {
            id: hashPhotoUrl(baseUrl),
            baseUrl,
            width,
            height,
            createTime: null,
          });
        }
        return;
      }
    }

    for (const child of node) {
      visit(child);
    }
  };

  for (const payload of payloads) {
    visit(payload);
  }

  // Layer 2 fallback: regex scan for [baseUrl, width, height] if AF_initDataCallback parsing found nothing
  if (byBaseUrl.size === 0 && skippedVideosCount === 0) {
    const regex = /\["(https:\/\/lh3\.googleusercontent\.com\/pw\/[^"\\]+)",\s*(\d+),\s*(\d+)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) !== null) {
      const baseUrl = normalizeGooglePhotoBaseUrl(match[1]!);
      const width = Number(match[2]);
      const height = Number(match[3]);
      if (width > 50 && height > 50 && !byBaseUrl.has(baseUrl)) {
        byBaseUrl.set(baseUrl, {
          id: hashPhotoUrl(baseUrl),
          baseUrl,
          width,
          height,
          createTime: null,
        });
      }
    }
  }

  // Layer 3 fallback: single-photo og:image meta tag
  if (byBaseUrl.size === 0 && skippedVideosCount === 0) {
    const ogImg =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["'](https:\/\/[^"']+)["']/i) ??
      html.match(/<meta[^>]+content=["'](https:\/\/[^"']+)["'][^>]+property=["']og:image["']/i);
    if (ogImg?.[1] && isGooglePhotoImageUrl(ogImg[1])) {
      const baseUrl = normalizeGooglePhotoBaseUrl(ogImg[1]);
      byBaseUrl.set(baseUrl, {
        id: hashPhotoUrl(baseUrl),
        baseUrl,
        width: 0,
        height: 0,
        createTime: null,
      });
    }
  }

  return {
    title,
    photos: [...byBaseUrl.values()],
    skippedVideosCount,
  };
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
