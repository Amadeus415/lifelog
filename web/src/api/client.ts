import type {
  AiStatus,
  AnswerBlock,
  BulkAction,
  ChatMessage,
  Fit,
  FitPatch,
  GooglePhotosCredentials,
  GooglePhotosImport,
  GooglePhotosStatus,
  Item,
  ItemFields,
  ItemPatch,
  Kit,
  KitEntryPatch,
  KitFields,
  Photo,
  PickedMedia,
  PickerSession,
  Section,
  SectionFields,
  ShareLinkResult,
  Want,
} from '../types';
import { inApp } from '../utils/device';

const BASE = '/api/v1';
const GOOGLE_PHOTOS = '/integrations/google-photos';
const pickerSession = (id: string) => `${GOOGLE_PHOTOS}/sessions/${encodeURIComponent(id)}`;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

declare global {
  interface Window {
    /** Started by index.html before the app has loaded. */
    firstCatalogue?: Promise<Response>;
  }
}

export interface Catalogue {
  items: Item[];
  sections: Section[];
  kits: Kit[];
  wants: Want[];
  /** Missing from copies the iPhone app kept before fits existed. */
  fits?: Fit[];
  about?: string;
}

export const isUnreachable = (err: unknown) => err instanceof ApiError && err.code === 'UNREACHABLE';

const unreachable = () =>
  new ApiError('Can’t reach the Lifelog server. Check that it’s running.', 'UNREACHABLE', 0);

const packJson = (body: unknown): RequestInit =>
  body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};

/** WebKit leaves files out of requests that the iPhone app passes on, so there the form is sent as plain bytes. */
async function packForm(form: FormData): Promise<RequestInit> {
  if (!inApp) return { body: form };
  // Nor can it pack a file that's still on disk, as photos from the camera and library are. Read those first.
  const inMemory = new FormData();
  for (const [name, value] of form) {
    if (value instanceof File) inMemory.append(name, new File([await value.arrayBuffer()], value.name, { type: value.type }));
    else inMemory.append(name, value);
  }
  const packed = new Response(inMemory);
  return { headers: { 'Content-Type': packed.headers.get('content-type')! }, body: await packed.arrayBuffer() };
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { method, ...(body instanceof FormData ? await packForm(body) : packJson(body)) });
  } catch {
    throw unreachable();
  }
  if (res.status === 204) return undefined as T;

  return readJson<T>(res);
}

async function readJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    // The dev proxy answers with a bodyless 5xx when the API is down.
    if (!data?.error) throw unreachable();
    throw new ApiError(data.error.message, data.error.code, res.status);
  }
  return data as T;
}

export const api = {
  /**
   * Everything, archived included. Filtering happens in the browser so it's instant.
   * Give the version you have and `news` is null when it's still the latest.
   */
  async catalogue(version: string | null): Promise<{ news: { catalogue: Catalogue; version: string | null } | null; offline: boolean }> {
    const early = window.firstCatalogue;
    window.firstCatalogue = undefined;
    const res = await (early ?? fetch(`${BASE}/catalogue`, { headers: version ? { 'If-None-Match': version } : {} })).catch(() => {
      throw unreachable();
    });
    // The iPhone app answers with its last copy when the server is out of reach, and says so.
    const offline = res.headers.has('x-lifelog-offline');
    if (res.status === 304) return { news: null, offline };
    return { news: { catalogue: await readJson<Catalogue>(res), version: res.headers.get('etag') }, offline };
  },

  items: {
    get: (id: string) => request<{ item: Item }>('GET', `/items/${id}`).then((r) => r.item),
    create: (fields: ItemFields) => request<{ item: Item }>('POST', '/items', fields).then((r) => r.item),
    /** Photos of one item. It comes back at once, then gets cleaned up and tagged in the background. */
    fromPhotos: (photos: File[], sectionIds: string[]) => {
      const form = new FormData();
      form.set('sectionIds', sectionIds.join(','));
      for (const photo of photos) form.append('photos', photo);
      return request<{ item: Item }>('POST', '/intake', form).then((r) => r.item);
    },
    /** Something described in words. It comes back at once, then gets named and filed in the background. */
    fromWords: (text: string, sectionIds: string[]) => request<{ item: Item }>('POST', '/intake/words', { text, sectionIds }).then((r) => r.item),
    /** Looks at the photos, or reads the words, again and fills in whatever is blank. */
    fillIn: (id: string) => request<{ item: Item }>('POST', `/items/${id}/fill-in`).then((r) => r.item),
    update: (id: string, patch: ItemPatch) =>
      request<{ item: Item }>('PATCH', `/items/${id}`, patch).then((r) => r.item),
    remove: (id: string) => request<void>('DELETE', `/items/${id}`),
    addPhotos: (id: string, photos: File[]) => {
      const form = new FormData();
      for (const photo of photos) form.append('photos', photo);
      return request<{ photos: Photo[]; item: Item }>('POST', `/items/${id}/photos`, form).then((r) => r.item);
    },
    bulk: (itemIds: string[], action: BulkAction) =>
      request<{ affected: number }>('POST', '/items/bulk', { itemIds, ...action }),
  },

  photos: {
    remove: (id: string) => request<void>('DELETE', `/photos/${id}`),
    restyle: (id: string, change: { look?: Photo['look']; turnBy?: 90 | 180 | 270 }) =>
      request<{ photo: Photo }>('PATCH', `/photos/${id}`, change).then((r) => r.photo),
  },

  sections: {
    create: (fields: SectionFields) =>
      request<{ section: Section }>('POST', '/sections', fields).then((r) => r.section),
    update: (id: string, patch: Partial<SectionFields>) =>
      request<{ section: Section }>('PATCH', `/sections/${id}`, patch).then((r) => r.section),
    reorder: (sectionIds: string[]) =>
      request<{ sections: Section[] }>('PUT', '/sections/reorder', { sectionIds }).then((r) => r.sections),
    remove: (id: string) => request<void>('DELETE', `/sections/${id}`),
  },

  kits: {
    get: (id: string) => request<{ kit: Kit }>('GET', `/kits/${id}`).then((r) => r.kit),
    create: (fields: KitFields & { itemIds?: string[] }) =>
      request<{ kit: Kit }>('POST', '/kits', fields).then((r) => r.kit),
    update: (id: string, patch: Partial<KitFields>) =>
      request<{ kit: Kit }>('PATCH', `/kits/${id}`, patch).then((r) => r.kit),
    remove: (id: string) => request<void>('DELETE', `/kits/${id}`),
    addItems: (id: string, itemIds: string[]) =>
      request<{ kit: Kit }>('POST', `/kits/${id}/items`, { items: itemIds.map((itemId) => ({ itemId })) }).then(
        (r) => r.kit,
      ),
    updateEntry: (id: string, itemId: string, patch: KitEntryPatch) =>
      request<{ kit: Kit }>('PATCH', `/kits/${id}/items/${itemId}`, patch).then((r) => r.kit),
    removeItem: (id: string, itemId: string) =>
      request<{ kit: Kit }>('DELETE', `/kits/${id}/items/${itemId}`).then((r) => r.kit),
    resetChecklist: (id: string) =>
      request<{ kit: Kit }>('POST', `/kits/${id}/reset-checklist`).then((r) => r.kit),
  },

  fits: {
    create: (photo: File, wornOn: string) => {
      const form = new FormData();
      form.set('wornOn', wornOn);
      form.append('photo', photo);
      return request<{ fit: Fit }>('POST', '/fits', form).then((r) => r.fit);
    },
    update: (id: string, patch: FitPatch) => request<{ fit: Fit }>('PATCH', `/fits/${id}`, patch).then((r) => r.fit),
    /** Comes back at once; the feedback arrives on the fit in the background. */
    getFeedback: (id: string) => request<{ fit: Fit }>('POST', `/fits/${id}/feedback`).then((r) => r.fit),
    remove: (id: string) => request<void>('DELETE', `/fits/${id}`),
  },

  saveAbout: (about: string) => request<{ about: string }>('PUT', '/about', { about }).then((r) => r.about),

  googlePhotos: {
    status: () => request<GooglePhotosStatus>('GET', `${GOOGLE_PHOTOS}/status`),
    saveCredentials: (credentials: GooglePhotosCredentials) =>
      request<GooglePhotosStatus>('PUT', `${GOOGLE_PHOTOS}/config`, credentials),
    authUrl: () => request<{ url: string; redirectUri: string }>('GET', `${GOOGLE_PHOTOS}/auth-url`).then((r) => r.url),
    disconnect: () => request<GooglePhotosStatus>('DELETE', `${GOOGLE_PHOTOS}/connection`),
    startSession: (maxItemCount: number) =>
      request<{ session: PickerSession }>('POST', `${GOOGLE_PHOTOS}/sessions`, { maxItemCount }).then((r) => r.session),
    session: (id: string) => request<{ session: PickerSession }>('GET', pickerSession(id)).then((r) => r.session),
    endSession: (id: string) => request<void>('DELETE', pickerSession(id)),
    media: (id: string) => request<PickedMedia>('GET', `${pickerSession(id)}/media`),
    import: (id: string, body: GooglePhotosImport) =>
      request<{ items: Item[]; photos: Photo[]; importedCount: number }>('POST', `${pickerSession(id)}/import`, body),
    loadShareLink: (body: { url: string; saveAlbum?: boolean; albumTitle?: string }) =>
      request<ShareLinkResult>('POST', `${GOOGLE_PHOTOS}/share-link`, body),
    deleteAlbum: (albumId: string) =>
      request<GooglePhotosStatus>('DELETE', `${GOOGLE_PHOTOS}/albums/${encodeURIComponent(albumId)}`),
  },

  wants: {
    create: (want: { name: string; why?: string }) => request<{ want: Want }>('POST', '/wants', want).then((r) => r.want),
    remove: (id: string) => request<void>('DELETE', `/wants/${id}`),
  },

  ai: {
    status: () => request<AiStatus>('GET', '/ai'),
    setEnabled: (enabled: boolean) => request<AiStatus>('PUT', '/ai', { enabled }),
    /** Calls back with each part of the answer as it arrives. */
    async ask(messages: ChatMessage[], onBlock: (block: AnswerBlock) => void, signal: AbortSignal) {
      const res = await fetch(`${BASE}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages }),
        signal,
      }).catch((err: unknown) => {
        throw signal.aborted ? err : unreachable();
      });
      if (!res.ok || !res.body) throw unreachable();
      const read = (line: string) => {
        if (!line) return;
        const block = JSON.parse(line) as AnswerBlock | { type: 'error'; message: string };
        if (block.type === 'error') throw new ApiError(block.message, 'AI_UNAVAILABLE', 503);
        onBlock(block);
      };
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (pending + value).split('\n');
        pending = lines.pop()!;
        lines.forEach(read);
      }
      read(pending);
    },
  },

  demo: {
    seed: () => request<{ itemsCreated: number; kitsCreated: number }>('POST', '/demo/seed'),
    clear: () => request<{ itemsDeleted: number; kitsDeleted: number }>('DELETE', '/demo'),
  },

  exportUrl: `${BASE}/export`,
};
