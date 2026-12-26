import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, isUnreachable } from '../api/client';
import { outbox } from '../api/outbox';
import { enqueue, hasPendingEdits } from '../api/queue';
import type {
  BulkAction, Fit, FitPatch, Item, ItemFields, ItemPatch, Kit, KitEntry, KitEntryPatch, KitFields, Photo, Section, SectionFields, Want,
} from '../types';
import { notifyRefreshed, resetOffline } from '../utils/device';
import { toDay } from '../utils/format';
import { weighKit } from '../utils/kits';
import { useUI } from './useUI';

/**
 * One in-memory copy of the whole catalogue. Edits show immediately, then save; if a save fails
 * we say so and reload the truth from the server. Mutations resolve to null/false on failure
 * (already reported), so callers only need to check whether to carry on.
 */
interface CatalogueValue {
  status: 'loading' | 'ready' | 'error';
  error: string;
  items: Item[];
  itemsById: Map<string, Item>;
  sections: Section[];
  kits: Kit[];
  tags: string[];
  brands: string[];
  colors: string[];
  refresh: () => Promise<void>;
  /** Probes the server immediately, bypassing the native app's short offline breather. */
  retry: () => Promise<void>;
  /** The server can't be reached, so this is the last copy. */
  offline: boolean;
  /** New photos and descriptions kept on this device until they can be sent. */
  waiting: number;

  wants: Want[];
  /** Newest first. */
  fits: Fit[];
  /** What you've told Claude about yourself. */
  about: string;

  createItem: (fields: ItemFields) => Promise<Item | null>;
  /** Adds one item from photos of it. Details arrive in the background. 'waiting' if it will be sent later. */
  addFromPhotos: (photos: File[], sectionIds: string[]) => Promise<Item | 'waiting' | null>;
  /** The same from a few words, such as "navy sweatpants, medium". */
  addFromWords: (text: string, sectionIds: string[]) => Promise<Item | 'waiting' | null>;
  fillIn: (id: string) => Promise<boolean>;
  updateItem: (id: string, patch: ItemPatch) => Promise<boolean>;
  removeItem: (id: string) => Promise<boolean>;
  addPhotos: (id: string, photos: File[]) => Promise<boolean>;
  removePhoto: (itemId: string, photoId: string) => Promise<boolean>;
  restylePhoto: (itemId: string, photoId: string, change: { look?: Photo['look']; turnBy?: 90 }) => Promise<boolean>;
  bulk: (ids: string[], action: BulkAction) => Promise<boolean>;

  createSection: (fields: SectionFields) => Promise<Section | null>;
  updateSection: (id: string, patch: Partial<SectionFields>) => Promise<boolean>;
  moveSection: (id: string, by: -1 | 1) => Promise<void>;
  removeSection: (id: string) => Promise<boolean>;

  kitEntries: (id: string) => KitEntry[] | undefined;
  loadKit: (id: string) => Promise<void>;
  createKit: (fields: KitFields, itemIds: string[]) => Promise<Kit | null>;
  updateKit: (id: string, patch: Partial<KitFields>) => Promise<boolean>;
  removeKit: (id: string) => Promise<boolean>;
  addToKit: (id: string, itemIds: string[]) => Promise<boolean>;
  removeFromKit: (id: string, itemId: string) => Promise<boolean>;
  updateKitEntry: (id: string, itemId: string, patch: KitEntryPatch) => Promise<boolean>;
  resetKit: (id: string) => Promise<boolean>;

  addWant: (want: { name: string; why?: string }) => Promise<boolean>;
  removeWant: (id: string) => Promise<boolean>;

  /** Logs a photo of you in your clothes. 'waiting' if it will be sent later. */
  addFit: (photo: File) => Promise<Fit | 'waiting' | null>;
  updateFit: (id: string, patch: FitPatch) => Promise<boolean>;
  removeFit: (id: string) => Promise<boolean>;
  /** Sends the photo to Claude. Its answer arrives on the fit. */
  getFeedback: (id: string) => Promise<boolean>;
  saveAbout: (about: string) => Promise<boolean>;

  clearSamples: () => Promise<boolean>;
  restoreSamples: () => Promise<boolean>;
}

const Context = createContext<CatalogueValue | null>(null);
/** How often to look in on items that are still being worked on. */
const WORKING_POLL_MS = 1200;
/** How often to look for changes made on another device. Usually an empty answer. */
const POLL_MS = 10_000;

const newestFit = (a: Fit, b: Fit) => b.wornOn.localeCompare(a.wornOn) || b.createdAt.localeCompare(a.createdAt);

const byFrequency = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value]) => value);
};

export function CatalogueProvider({ children }: { children: ReactNode }) {
  const { toast } = useUI();
  const [status, setStatus] = useState<CatalogueValue['status']>('loading');
  const [error, setError] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [rawSections, setSections] = useState<Section[]>([]);
  const [kits, setKits] = useState<Kit[]>([]);
  const [wants, setWants] = useState<Want[]>([]);
  const [fits, setFits] = useState<Fit[]>([]);
  const [about, setAbout] = useState('');
  const [entriesByKit, setEntries] = useState<Record<string, KitEntry[]>>({});
  const [offline, setOffline] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const edits = useRef(0);
  /** The server's version of what's on screen, or null when they may differ. */
  const version = useRef<string | null>(null);
  const latestItems = useRef(items);
  useEffect(() => {
    latestItems.current = items;
  }, [items]);

  const refresh = useCallback(async () => {
    const before = edits.current;
    try {
      const { news, offline: outOfReach } = await api.catalogue(version.current);
      setStatus('ready');
      setOffline(outOfReach);
      // Nothing new, or something was edited while this was loading: keep what's on screen.
      if (!news || edits.current !== before) return;
      version.current = news.version;
      setItems(news.catalogue.items);
      setSections(news.catalogue.sections);
      setKits(news.catalogue.kits);
      setWants(news.catalogue.wants);
      setFits(news.catalogue.fits ?? []);
      setAbout(news.catalogue.about ?? '');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setOffline(true);
      setStatus((s) => (s === 'ready' ? s : 'error'));
    }
  }, []);

  const retry = useCallback(async () => {
    resetOffline();
    await refresh();
  }, [refresh]);

  useEffect(() => {
    void refresh();
    // Photograph on the phone, organise on the laptop: pick up changes when returning to the tab.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !hasPendingEdits()) void refresh();
    };
    const onPull = () => void refresh().finally(notifyRefreshed);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('lifelog:refresh', onPull);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('lifelog:refresh', onPull);
    };
  }, [refresh]);

  // New items and fits being looked at change by themselves for a few seconds, so look more often until all are done.
  const working = !offline && (items.some((i) => i.intake === 'working') || fits.some((f) => f.feedbackState === 'working'));
  useEffect(() => {
    const check = () => document.visibilityState === 'visible' && !hasPendingEdits() && void refresh();
    const timer = window.setInterval(check, working ? WORKING_POLL_MS : POLL_MS);
    return () => window.clearInterval(timer);
  }, [working, refresh]);

  // Send what was kept back as soon as the server answers again.
  useEffect(() => {
    void outbox.count().then(setWaiting, () => {});
  }, []);
  const sending = useRef(false);
  useEffect(() => {
    if (status !== 'ready' || offline || !waiting || sending.current) return;
    sending.current = true;
    void (async () => {
      for (const { id, photos, sectionIds, wornOn, words } of await outbox.list()) {
        try {
          if (wornOn) await api.fits.create(photos[0]!, wornOn);
          else if (words) await api.items.fromWords(words, sectionIds);
          else await api.items.fromPhotos(photos, sectionIds);
        } catch (err) {
          // Only something the server turned down is given up on. Anything else is tried again after the next look.
          if (!(err instanceof ApiError) || err.status < 400 || err.status >= 500) return setOffline(true);
          toast(err instanceof Error ? err.message : 'Something you added couldn’t be saved.', { tone: 'error' });
        }
        await outbox.remove(id);
        setWaiting((n) => n - 1);
      }
      setWaiting(await outbox.count());
      void refresh();
    })()
      .catch(() => {})
      .finally(() => {
        sending.current = false;
      });
  }, [status, offline, waiting, refresh, toast]);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  // Counts and previews come from the items on screen, so they move with every edit.
  const sections = useMemo(() => {
    const members = new Map<string, Item[]>();
    for (const item of items) {
      if (item.status === 'archived') continue;
      for (const ref of item.sections) {
        const list = members.get(ref.id);
        if (list) list.push(item);
        else members.set(ref.id, [item]);
      }
    }
    return rawSections.map((section) => {
      const list = members.get(section.id) ?? [];
      return {
        ...section,
        itemCount: list.length,
        previewPhotos: [...list]
          .sort((a, b) => Number(b.favorite) - Number(a.favorite))
          .flatMap((item) => item.primaryPhoto?.thumbUrl ?? [])
          .slice(0, 4),
      };
    });
  }, [items, rawSections]);

  const suggestions = useMemo(
    () => ({
      tags: byFrequency(items.flatMap((i) => i.tags)),
      brands: byFrequency(items.map((i) => i.brand)),
      colors: byFrequency(items.map((i) => i.color)),
    }),
    [items],
  );

  const mutations = useMemo(() => {
    const report = (err: unknown) => toast(err instanceof Error ? err.message : 'That didn’t save. Try again.', { tone: 'error' });

    /** Runs a save; on failure reports it and puts the server's version back on screen. */
    async function save<T>(key: string, task: () => Promise<T>, onLatest?: (value: T) => void): Promise<T | null> {
      edits.current += 1;
      version.current = null;
      try {
        const { value, latest } = await enqueue(key, task);
        if (latest) onLatest?.(value);
        return value;
      } catch (err) {
        report(err);
        void refresh();
        return null;
      }
    }

    /** New things don't wait on each other. */
    const newKey = () => `new:${edits.current}`;

    /** Holds on to anything new that couldn't be sent because the server is out of reach. */
    const keepForLater = async (err: unknown, kept: Parameters<typeof outbox.add>[0]) => {
      if (!isUnreachable(err)) throw err;
      // No room to keep it, or a private window: the first error says it best.
      await outbox.add(kept).catch(() => {
        throw err;
      });
      setOffline(true);
      setWaiting((n) => n + 1);
      return 'waiting' as const;
    };

    const putFit = (fit: Fit) => setFits((list) => [fit, ...list.filter((f) => f.id !== fit.id)].sort(newestFit));

    const putItem = (item: Item) =>
      setItems((list) => (list.some((i) => i.id === item.id) ? list.map((i) => (i.id === item.id ? item : i)) : [item, ...list]));

    /** Takes a fully populated kit and brings the list, its entries and each item's back-references in line. */
    const putKit = (kit: Kit) => {
      const { items: entries, ...summary } = kit;
      setKits((list) => (list.some((k) => k.id === kit.id) ? list.map((k) => (k.id === kit.id ? summary : k)) : [summary, ...list]));
      if (!entries) return;
      setEntries((all) => ({ ...all, [kit.id]: entries }));
      const members = new Set(entries.map((e) => e.item.id));
      const ref = { id: kit.id, name: kit.name, type: kit.type, occasion: kit.occasion };
      setItems((list) =>
        list.map((item) => {
          const had = item.kits.some((k) => k.id === kit.id);
          if (!had && !members.has(item.id)) return item;
          const others = item.kits.filter((k) => k.id !== kit.id);
          return { ...item, kits: members.has(item.id) ? [ref, ...others] : others };
        }),
      );
    };

    /** Shows a checklist change straight away, weights included. */
    const editEntries = (kitId: string, edit: (entries: KitEntry[]) => KitEntry[]) =>
      setEntries((all) => (all[kitId] ? { ...all, [kitId]: edit(all[kitId]) } : all));

    const kitSaved = async (kitId: string, task: () => Promise<Kit>) => {
      const ok = (await save(`kit:${kitId}`, task, putKit)) !== null;
      if (!ok) void loadKit(kitId);
      return ok;
    };

    async function loadKit(id: string) {
      try {
        const { value, latest } = await enqueue(`kit:${id}`, () => api.kits.get(id));
        if (latest) putKit(value);
      } catch (err) {
        report(err);
      }
    }

    return {
      createItem: (fields: ItemFields) => save(newKey(), () => api.items.create(fields), putItem),

      async addFromPhotos(photos: File[], sectionIds: string[]) {
        const send = () =>
          api.items.fromPhotos(photos, sectionIds).catch((err: unknown) => keepForLater(err, { photos, sectionIds }));
        return save(newKey(), send, (item) => item !== 'waiting' && putItem(item));
      },

      async addFromWords(text: string, sectionIds: string[]) {
        const send = () => api.items.fromWords(text, sectionIds).catch((err: unknown) => keepForLater(err, { photos: [], sectionIds, words: text }));
        return save(newKey(), send, (item) => item !== 'waiting' && putItem(item));
      },

      fillIn: async (id: string) => (await save(`item:${id}`, () => api.items.fillIn(id), putItem)) !== null,

      async updateItem(id: string, patch: ItemPatch) {
        setItems((list) =>
          list.map((item) => {
            if (item.id !== id) return item;
            const { sectionIds, photoIds: _photoIds, primaryPhotoId, ...plain } = patch;
            const next: Item = { ...item, ...plain };
            if (sectionIds) next.sections = rawSections.filter((s) => sectionIds.includes(s.id));
            if (primaryPhotoId) {
              next.primaryPhotoId = primaryPhotoId;
              next.primaryPhoto = item.photos.find((p) => p.id === primaryPhotoId) ?? item.primaryPhoto;
            }
            return next;
          }),
        );
        return (await save(`item:${id}`, () => api.items.update(id, patch), putItem)) !== null;
      },

      async removeItem(id: string) {
        setItems((list) => list.filter((i) => i.id !== id));
        const ok = (await save(`item:${id}`, () => api.items.remove(id).then(() => true))) !== null;
        void refresh();
        return ok;
      },

      addPhotos: async (id: string, photos: File[]) =>
        (await save(`item:${id}`, () => api.items.addPhotos(id, photos), putItem)) !== null,

      removePhoto: async (itemId: string, photoId: string) =>
        (await save(`item:${itemId}`, () => api.photos.remove(photoId).then(() => api.items.get(itemId)), putItem)) !== null,

      restylePhoto: async (itemId: string, photoId: string, change: { look?: Photo['look']; turnBy?: 90 }) =>
        (await save(`item:${itemId}`, () => api.photos.restyle(photoId, change).then(() => api.items.get(itemId)), putItem)) !== null,

      async bulk(ids: string[], action: BulkAction) {
        const done = await save('bulk', () => api.items.bulk(ids, action));
        await refresh();
        return done !== null;
      },

      createSection: (fields: SectionFields) =>
        save(newKey(), () => api.sections.create(fields), (section) => setSections((list) => [...list, section])),

      async updateSection(id: string, patch: Partial<SectionFields>) {
        const ok = (await save('sections', () => api.sections.update(id, patch))) !== null;
        await refresh();
        return ok;
      },

      async moveSection(id: string, by: -1 | 1) {
        const order = [...rawSections];
        const from = order.findIndex((s) => s.id === id);
        const [moved] = order.splice(from, 1);
        if (!moved) return;
        order.splice(from + by, 0, moved);
        setSections(order);
        await save('sections', () => api.sections.reorder(order.map((s) => s.id)), setSections);
      },

      async removeSection(id: string) {
        const ok = (await save('sections', () => api.sections.remove(id).then(() => true))) !== null;
        await refresh();
        return ok;
      },

      loadKit,

      createKit: (fields: KitFields, itemIds: string[]) =>
        save(newKey(), () => api.kits.create({ ...fields, itemIds }), putKit),

      updateKit(id: string, patch: Partial<KitFields>) {
        const { sectionId: _sectionId, ...plain } = patch;
        setKits((list) => list.map((k) => (k.id === id ? { ...k, ...plain } : k)));
        return kitSaved(id, () => api.kits.update(id, patch));
      },

      async removeKit(id: string) {
        const ok = (await save(`kit:${id}`, () => api.kits.remove(id).then(() => true))) !== null;
        await refresh();
        return ok;
      },

      /** Pass only items that aren't in the kit yet: re-adding one resets its checklist entry. */
      addToKit(id: string, itemIds: string[]) {
        const added = latestItems.current.filter((item) => itemIds.includes(item.id));
        editEntries(id, (entries) => [
          ...entries,
          ...added.map((item) => ({ item, quantity: 1, worn: false, packed: false, note: '', sortOrder: entries.length })),
        ]);
        return kitSaved(id, () => api.kits.addItems(id, itemIds));
      },

      removeFromKit(id: string, itemId: string) {
        editEntries(id, (entries) => entries.filter((e) => e.item.id !== itemId));
        return kitSaved(id, () => api.kits.removeItem(id, itemId));
      },

      updateKitEntry(id: string, itemId: string, patch: KitEntryPatch) {
        editEntries(id, (entries) => entries.map((e) => (e.item.id === itemId ? { ...e, ...patch } : e)));
        return kitSaved(id, () => api.kits.updateEntry(id, itemId, patch));
      },

      resetKit(id: string) {
        editEntries(id, (entries) => entries.map((e) => ({ ...e, packed: false })));
        return kitSaved(id, () => api.kits.resetChecklist(id));
      },

      addWant: async (want: { name: string; why?: string }) =>
        (await save(newKey(), () => api.wants.create(want), (added) =>
          setWants((list) => (list.some((w) => w.id === added.id) ? list : [...list, added])),
        )) !== null,

      async removeWant(id: string) {
        setWants((list) => list.filter((w) => w.id !== id));
        return (await save(newKey(), () => api.wants.remove(id).then(() => true))) !== null;
      },

      async addFit(photo: File) {
        // A photo from the library keeps the day it was taken, where the browser says.
        const wornOn = toDay(photo.lastModified);
        const send = () => api.fits.create(photo, wornOn).catch((err: unknown) => keepForLater(err, { photos: [photo], sectionIds: [], wornOn }));
        return save(newKey(), send, (fit) => fit !== 'waiting' && putFit(fit));
      },

      async updateFit(id: string, patch: FitPatch) {
        setFits((list) => list.map((fit) => (fit.id === id ? { ...fit, ...patch } : fit)));
        return (await save(`fit:${id}`, () => api.fits.update(id, patch), putFit)) !== null;
      },

      async removeFit(id: string) {
        const ok = (await save(`fit:${id}`, () => api.fits.remove(id).then(() => true))) !== null;
        if (ok) setFits((list) => list.filter((fit) => fit.id !== id));
        return ok;
      },

      getFeedback: async (id: string) => (await save(`fit:${id}`, () => api.fits.getFeedback(id), putFit)) !== null,

      saveAbout: async (text: string) => (await save('about', () => api.saveAbout(text), setAbout)) !== null,

      async clearSamples() {
        const ok = (await save('demo', api.demo.clear)) !== null;
        await refresh();
        return ok;
      },

      async restoreSamples() {
        const ok = (await save('demo', api.demo.seed)) !== null;
        await refresh();
        return ok;
      },
    };
  }, [rawSections, refresh, toast]);

  const value = useMemo<CatalogueValue>(() => {
    const live = (entries: KitEntry[]) =>
      entries.flatMap((entry) => {
        const item = itemsById.get(entry.item.id);
        return item ? { ...entry, item } : [];
      });
    return {
      status, error, items, itemsById, sections, wants, fits, about, refresh, retry, offline, waiting,
      ...suggestions,
      ...mutations,
      kits: kits.map((kit) => {
        const entries = entriesByKit[kit.id];
        if (!entries) return kit;
        const current = live(entries);
        return {
          ...kit,
          itemCount: current.length,
          weight: weighKit(current),
          previewPhotos: current.flatMap((e) => e.item.primaryPhoto?.thumbUrl ?? []).slice(0, 4),
        };
      }),
      kitEntries: (id) => (entriesByKit[id] ? live(entriesByKit[id]) : undefined),
    };
  }, [status, error, offline, waiting, items, itemsById, sections, wants, fits, about, kits, entriesByKit, suggestions, mutations, refresh, retry]);

  return <Context value={value}>{children}</Context>;
}

export function useCatalogue() {
  const value = useContext(Context);
  if (!value) throw new Error('useCatalogue needs CatalogueProvider');
  return value;
}
