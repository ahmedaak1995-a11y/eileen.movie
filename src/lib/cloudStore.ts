import type {User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import type {
  AndroidBridgeSettings,
  AutomationJobId,
  AutomationLogEntry,
  CustomMediaEntry,
  ExternalSourceConfig,
  MediaItem,
  SiteSettings,
  WatchedEpisodeEntry,
  WatchHistoryItem,
} from '../types.ts';
import {db, handleFirestoreError, OperationType} from './firebase.ts';

export const ADMIN_EMAIL = 'ahmed.aak.1995@gmail.com';

function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

function safeRequiredHttpsUrl(raw: string, maxLen: number): string {
  const trimmed = clampStr(raw, maxLen);
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice(7)}`.slice(0, maxLen);
  return '';
}

function safeOptionalHttpUrl(raw: string | undefined | null, maxLen: number): string {
  const trimmed = clampStr(raw, maxLen);
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  return '';
}

function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export async function toFirestoreDocId(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input.trim());
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `e_${hex.slice(0, 48)}`;
}

function timestampToMs(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'number') return ts;
  if (typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

export function isVerifiedAdminUser(user: User | null): boolean {
  return Boolean(user && user.emailVerified && user.email === ADMIN_EMAIL);
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'مستخدم ايلين', 120);
  const photoUrl = safeOptionalHttpUrl(user.photoURL, 600);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        ...(photoUrl ? {photoUrl} : {}),
        role: 'member',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const data = existingSnap.data();
  const changed =
    data.displayName !== displayName || (photoUrl && data.photoUrl !== photoUrl);
  if (changed) {
    try {
      await updateDoc(ref, {
        displayName,
        ...(photoUrl ? {photoUrl} : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export function subscribeUserFavorites(
  uid: string,
  onData: (items: MediaItem[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = `users/${uid}/favorites`;
  const q = query(
    collection(db, 'users', uid, 'favorites'),
    where('ownerId', '==', uid),
    limit(60),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          item: {
            id: clampStr(data.id || d.id, 128),
            title: clampStr(data.title, 300),
            url: clampStr(data.url, 600),
            poster: clampStr(data.poster, 600),
            type: (data.type as MediaItem['type']) || 'series',
            ...(data.episodeNumber ? {episodeNumber: clampStr(data.episodeNumber, 32)} : {}),
            ...(data.badge ? {badge: clampStr(data.badge, 64)} : {}),
          } satisfies MediaItem,
          updatedAt: timestampToMs(data.updatedAt),
        };
      });
      rows.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(rows.map((r) => r.item));
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function toggleFavoriteInCloud(
  uid: string,
  item: MediaItem,
  addToCloud: boolean,
): Promise<void> {
  const docId = await toFirestoreDocId(item.url);
  const path = `users/${uid}/favorites/${docId}`;
  const ref = doc(db, 'users', uid, 'favorites', docId);

  if (!addToCloud) {
    try {
      await deleteDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }

  const safeUrl = safeRequiredHttpsUrl(item.url, 600);
  if (!safeUrl) return;

  const payload: Record<string, unknown> = {
    id: docId,
    ownerId: uid,
    title: clampStr(item.title, 300) || 'عمل تركي',
    url: safeUrl,
    poster: safeOptionalHttpUrl(item.poster, 600),
    type: item.type,
    updatedAt: serverTimestamp(),
  };
  if (item.episodeNumber) payload.episodeNumber = clampStr(item.episodeNumber, 32);
  if (item.badge) payload.badge = clampStr(item.badge, 64);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    try {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    const updatePayload: Record<string, unknown> = {
      title: payload.title,
      poster: payload.poster,
      updatedAt: serverTimestamp(),
    };
    if (payload.episodeNumber !== undefined) updatePayload.episodeNumber = payload.episodeNumber;
    if (payload.badge !== undefined) updatePayload.badge = payload.badge;
    try {
      await updateDoc(ref, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export function subscribeUserHistory(
  uid: string,
  onData: (items: WatchHistoryItem[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = `users/${uid}/history`;
  const q = query(
    collection(db, 'users', uid, 'history'),
    where('ownerId', '==', uid),
    limit(40),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          url: clampStr(data.url, 600),
          title: clampStr(data.title, 300),
          poster: clampStr(data.poster, 600),
          type: data.type === 'movie' ? 'movie' : 'episode',
          ...(data.seriesTitle ? {seriesTitle: clampStr(data.seriesTitle, 300)} : {}),
          ...(data.seriesUrl ? {seriesUrl: clampStr(data.seriesUrl, 600)} : {}),
          ...(data.episodeNumber ? {episodeNumber: clampStr(data.episodeNumber, 32)} : {}),
          progressSeconds: clampNum(Number(data.progressSeconds || 0), 0, 86400),
          durationSeconds: clampNum(Number(data.durationSeconds || 0), 0, 86400),
          updatedAt: timestampToMs(data.updatedAt),
        } satisfies WatchHistoryItem;
      });
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(items);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function saveWatchHistoryInCloud(
  uid: string,
  entry: WatchHistoryItem,
): Promise<void> {
  const safeUrl = safeRequiredHttpsUrl(entry.url, 600);
  if (!safeUrl) return;

  const docId = await toFirestoreDocId(safeUrl);
  const path = `users/${uid}/history/${docId}`;
  const ref = doc(db, 'users', uid, 'history', docId);

  const safeTitle = clampStr(entry.title, 300) || 'مشاهدة';
  const safePoster = safeOptionalHttpUrl(entry.poster, 600);
  const safeSeriesTitle = clampStr(entry.seriesTitle, 300);
  const safeSeriesUrl = safeOptionalHttpUrl(entry.seriesUrl, 600);
  const safeEpNum = clampStr(entry.episodeNumber, 32);
  const progressSeconds = clampNum(entry.progressSeconds, 0, 86400);
  const durationSeconds = clampNum(entry.durationSeconds, 0, 86400);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    const createPayload: Record<string, unknown> = {
      id: docId,
      ownerId: uid,
      title: safeTitle,
      url: safeUrl,
      poster: safePoster,
      type: entry.type,
      progressSeconds,
      durationSeconds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safeSeriesTitle) createPayload.seriesTitle = safeSeriesTitle;
    if (safeSeriesUrl) createPayload.seriesUrl = safeSeriesUrl;
    if (safeEpNum) createPayload.episodeNumber = safeEpNum;

    try {
      await setDoc(ref, createPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const prev = existingSnap.data();
  const isNoOp =
    Math.abs(Number(prev.progressSeconds || 0) - progressSeconds) < 3 &&
    prev.title === safeTitle &&
    prev.durationSeconds === durationSeconds;
  if (isNoOp) return;

  const updatePayload: Record<string, unknown> = {
    title: safeTitle,
    poster: safePoster,
    progressSeconds,
    durationSeconds,
    updatedAt: serverTimestamp(),
  };
  if (safeSeriesTitle) updatePayload.seriesTitle = safeSeriesTitle;
  if (safeSeriesUrl) updatePayload.seriesUrl = safeSeriesUrl;
  if (safeEpNum) updatePayload.episodeNumber = safeEpNum;

  try {
    await updateDoc(ref, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserWatched(
  uid: string,
  onData: (watchedUrls: string[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = `users/${uid}/watched`;
  const q = query(
    collection(db, 'users', uid, 'watched'),
    where('ownerId', '==', uid),
    limit(400),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const urls: string[] = [];
      for (const d of snapshot.docs) {
        const data = d.data();
        if (data.watched === true && typeof data.url === 'string' && data.url.trim()) {
          urls.push(data.url.trim());
        }
      }
      onData(urls);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function setEpisodeWatchedInCloud(
  uid: string,
  item: {url: string; title: string; seriesUrl?: string; episodeNumber?: string},
  watched: boolean,
): Promise<void> {
  const safeUrl = safeRequiredHttpsUrl(item.url, 600);
  if (!safeUrl) return;

  const docId = await toFirestoreDocId(safeUrl);
  const path = `users/${uid}/watched/${docId}`;
  const ref = doc(db, 'users', uid, 'watched', docId);

  if (!watched) {
    try {
      await deleteDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }

  const safeTitle = clampStr(item.title, 300) || 'حلقة';
  const safeSeriesUrl = safeOptionalHttpUrl(item.seriesUrl, 600);
  const safeEpNum = clampStr(item.episodeNumber, 32);

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!existingSnap.exists()) {
    const createPayload: Record<string, unknown> = {
      id: docId,
      ownerId: uid,
      title: safeTitle,
      url: safeUrl,
      watched: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safeSeriesUrl) createPayload.seriesUrl = safeSeriesUrl;
    if (safeEpNum) createPayload.episodeNumber = safeEpNum;

    try {
      await setDoc(ref, createPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const updatePayload: Record<string, unknown> = {
    title: safeTitle,
    watched: true,
    updatedAt: serverTimestamp(),
  };
  if (safeSeriesUrl) updatePayload.seriesUrl = safeSeriesUrl;
  if (safeEpNum) updatePayload.episodeNumber = safeEpNum;

  try {
    await updateDoc(ref, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncGuestDataToCloud(
  uid: string,
  guestFavorites: MediaItem[],
  guestHistory: WatchHistoryItem[],
  guestWatched: WatchedEpisodeEntry[] = [],
): Promise<void> {
  const favBatch = guestFavorites.slice(0, 10);
  for (const fav of favBatch) {
    const docId = await toFirestoreDocId(fav.url);
    const ref = doc(db, 'users', uid, 'favorites', docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await toggleFavoriteInCloud(uid, fav, true);
    }
  }

  const histBatch = guestHistory.slice(0, 10);
  for (const item of histBatch) {
    const docId = await toFirestoreDocId(item.url);
    const ref = doc(db, 'users', uid, 'history', docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await saveWatchHistoryInCloud(uid, item);
    }
  }

  const watchedBatch = guestWatched.filter((w) => w.watched).slice(0, 20);
  for (const w of watchedBatch) {
    const docId = await toFirestoreDocId(w.url);
    const ref = doc(db, 'users', uid, 'watched', docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setEpisodeWatchedInCloud(uid, w, true);
    }
  }
}

export function subscribeCuratedPicks(
  onData: (items: MediaItem[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = 'curated';
  const q = query(collection(db, 'curated'), limit(12));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          item: {
            id: clampStr(data.id || d.id, 128),
            title: clampStr(data.title, 300),
            url: clampStr(data.url, 600),
            poster: clampStr(data.poster, 600),
            ...(data.widePoster ? {widePoster: clampStr(data.widePoster, 600)} : {}),
            type: (data.type as MediaItem['type']) || 'series',
            badge: clampStr(data.badge, 64) || 'مختارات الإدارة',
            pickReason: 'daily' as const,
          } satisfies MediaItem,
          updatedAt: timestampToMs(data.updatedAt),
        };
      });
      rows.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(rows.map((r) => r.item));
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function pinCuratedPickInCloud(
  user: User,
  item: MediaItem,
): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const safeUrl = safeRequiredHttpsUrl(item.url, 600);
  if (!safeUrl) return;
  const docId = await toFirestoreDocId(safeUrl);
  const path = `curated/${docId}`;
  const ref = doc(db, 'curated', docId);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const safeTitle = clampStr(item.title, 300) || 'عمل مميز';
  const safePoster = safeOptionalHttpUrl(item.poster, 600);
  const safeWidePoster = safeOptionalHttpUrl(item.widePoster, 600);
  const safeBadge = clampStr(item.badge, 64) || 'مختارات اليوم';

  if (!snap.exists()) {
    const createPayload: Record<string, unknown> = {
      id: docId,
      title: safeTitle,
      url: safeUrl,
      poster: safePoster,
      type: item.type,
      badge: safeBadge,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safeWidePoster) createPayload.widePoster = safeWidePoster;
    try {
      await setDoc(ref, createPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    const updatePayload: Record<string, unknown> = {
      title: safeTitle,
      poster: safePoster,
      badge: safeBadge,
      updatedAt: serverTimestamp(),
    };
    if (safeWidePoster) updatePayload.widePoster = safeWidePoster;
    try {
      await updateDoc(ref, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function removeCuratedPickInCloud(user: User, url: string): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const docId = await toFirestoreDocId(url);
  const path = `curated/${docId}`;
  try {
    await deleteDoc(doc(db, 'curated', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Admin Real Database Collections (Firestore <-> Express Live Mirror)
// ============================================================================

function safeAssetOrHttpUrl(raw: string | undefined | null, maxLen: number): string {
  const trimmed = clampStr(raw, maxLen);
  if (!trimmed) return '';
  if (trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return '';
}

function sanitizeDocId(raw: string, prefix: string): string {
  const clean = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100);
  return clean || `${prefix}_${Date.now().toString(36)}`;
}

export function subscribeSiteConfig(
  onData: (settings: Partial<SiteSettings>) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = 'config/site';
  return onSnapshot(
    doc(db, 'config', 'site'),
    (snap) => {
      if (!snap.exists()) return;
      onData(snap.data() as Partial<SiteSettings>);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export async function saveSiteConfigInCloud(user: User, settings: SiteSettings): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const path = 'config/site';
  const ref = doc(db, 'config', 'site');
  const payload: Record<string, unknown> = {
    siteName: clampStr(settings.siteName, 80) || 'ايلين',
    tagline: clampStr(settings.tagline, 160),
    logoUrl: safeAssetOrHttpUrl(settings.logoUrl, 500),
    introEnabled: Boolean(settings.introEnabled),
    introDurationMs: clampNum(settings.introDurationMs, 1600, 12000),
    introSubtitle: clampStr(settings.introSubtitle, 140),
    introRibbonText: clampStr(settings.introRibbonText ?? 'عمل أصلي · جودة 4K HDR', 80),
    introShowRibbon:
      typeof settings.introShowRibbon === 'boolean' ? settings.introShowRibbon : true,
    introShowLogo: typeof settings.introShowLogo === 'boolean' ? settings.introShowLogo : true,
    introLogoScale: Math.max(0.65, Math.min(1.45, Number(settings.introLogoScale ?? 1))),
    introBgOverlayOpacity: Math.max(
      0.2,
      Math.min(0.95, Number(settings.introBgOverlayOpacity ?? 0.72)),
    ),
    introVideoOpacity: Math.max(0.15, Math.min(1, Number(settings.introVideoOpacity ?? 0.72))),
    introBackdropUrl: safeAssetOrHttpUrl(settings.introBackdropUrl, 600),
    introEffect: clampStr(settings.introEffect, 64) || 'crimson-burst',
    introTextEffect: clampStr(settings.introTextEffect, 64) || 'word-cascade',
    introTitleEffect: clampStr(settings.introTitleEffect, 64) || 'gold-shimmer',
    introGlowColor: /^#[0-9a-fA-F]{3,8}$/.test((settings.introGlowColor || '').trim())
      ? settings.introGlowColor!.trim()
      : '#FF1E2D',
    introTextSize: ['sm', 'md', 'lg'].includes(settings.introTextSize || '')
      ? settings.introTextSize
      : 'md',
    introShowFilmstrip:
      typeof settings.introShowFilmstrip === 'boolean' ? settings.introShowFilmstrip : true,
    introShowDivider:
      typeof settings.introShowDivider === 'boolean' ? settings.introShowDivider : true,
    introShowSkipButton: Boolean(settings.introShowSkipButton),
    introOncePerSession: Boolean(settings.introOncePerSession),
    introVideoUrl: safeAssetOrHttpUrl(settings.introVideoUrl, 600),
    heroRotateMs: clampNum(settings.heroRotateMs, 3000, 20000),
    autoPlayNextEpisode: Boolean(settings.autoPlayNextEpisode),
    showPlayerWatermark: Boolean(settings.showPlayerWatermark),
    watermarkPosition: ['top-right', 'top-left', 'bottom-right', 'bottom-left'].includes(
      settings.watermarkPosition,
    )
      ? settings.watermarkPosition
      : 'top-right',
    playerLogoEffect: clampStr(settings.playerLogoEffect, 64) || 'glow-crimson-pulse',
    playerLogoSpeed: Math.max(0.4, Math.min(2.5, Number(settings.playerLogoSpeed ?? 1))),
    playerLogoSize: ['sm', 'md', 'lg', 'xl'].includes(settings.playerLogoSize || '')
      ? settings.playerLogoSize
      : 'md',
    playerLogoOpacity: Math.max(0.25, Math.min(1, Number(settings.playerLogoOpacity ?? 0.95))),
    playerLogoFrame: ['none', 'rounded', 'circle', 'glass', 'crimson'].includes(
      settings.playerLogoFrame || '',
    )
      ? settings.playerLogoFrame
      : 'rounded',
    ...(settings.logoText ? {logoText: settings.logoText} : {}),
    ...(settings.siteControls ? {siteControls: settings.siteControls} : {}),
    syncIntervalMinutes: clampNum(settings.syncIntervalMinutes, 1, 60),
    disabledServers: (settings.disabledServers || []).map((s) => clampStr(s, 40)).filter(Boolean).slice(0, 30),
    serverOrder: (settings.serverOrder || []).map((s) => clampStr(s, 40)).filter(Boolean).slice(0, 30),
    externalAppBanner: clampStr(settings.externalAppBanner, 180),
    appDownloadUrl: (() => {
      const raw = clampStr(settings.appDownloadUrl, 500);
      return /^https?:\/\//i.test(raw) ? raw : '';
    })(),
    configUpdatedAt:
      typeof settings.configUpdatedAt === 'number' && Number.isFinite(settings.configUpdatedAt)
        ? settings.configUpdatedAt
        : Date.now(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeAndroidBridgeConfig(
  user: User,
  onData: (cfg: Partial<AndroidBridgeSettings>) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!isVerifiedAdminUser(user)) return () => {};
  const path = 'config/android';
  return onSnapshot(
    doc(db, 'config', 'android'),
    (snap) => {
      if (!snap.exists()) return;
      onData(snap.data() as Partial<AndroidBridgeSettings>);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export async function saveAndroidBridgeConfigInCloud(
  user: User,
  cfg: AndroidBridgeSettings,
): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const path = 'config/android';
  const ref = doc(db, 'config', 'android');
  const payload = {
    enabled: Boolean(cfg.enabled),
    packageName: clampStr(cfg.packageName, 120) || 'app.eilin.cinema',
    minVersionCode: clampNum(cfg.minVersionCode, 1, 999999),
    silentSyncIntervalMinutes: clampNum(cfg.silentSyncIntervalMinutes, 1, 60),
    requireToken: Boolean(cfg.requireToken),
    otaBanner: clampStr(cfg.otaBanner, 180),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCustomMedia(
  onData: (items: CustomMediaEntry[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = 'customMedia';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: clampStr(data.id || d.id, 100),
          title: clampStr(data.title, 260),
          type: (data.type === 'movie' || data.type === 'series' ? data.type : 'episode') as CustomMediaEntry['type'],
          poster: clampStr(data.poster, 600),
          ...(data.widePoster ? {widePoster: clampStr(data.widePoster, 600)} : {}),
          story: clampStr(data.story, 2000),
          cast: Array.isArray(data.cast) ? data.cast.map(String) : [],
          badge: clampStr(data.badge, 64) || 'حصري على ايلين',
          featured: Boolean(data.featured),
          servers: Array.isArray(data.servers) ? data.servers : [],
          episodes: Array.isArray(data.episodes) ? data.episodes : [],
          createdAt: timestampToMs(data.createdAt),
          updatedAt: timestampToMs(data.updatedAt),
        } satisfies CustomMediaEntry;
      });
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(items);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function saveCustomMediaInCloud(
  user: User,
  entry: CustomMediaEntry,
): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const docId = sanitizeDocId(entry.id, 'custom');
  const path = `customMedia/${docId}`;
  const ref = doc(db, 'customMedia', docId);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const common: Record<string, unknown> = {
    title: clampStr(entry.title, 260) || 'عمل حصري',
    type: entry.type === 'movie' || entry.type === 'series' ? entry.type : 'episode',
    poster: safeAssetOrHttpUrl(entry.poster, 600),
    story: clampStr(entry.story, 2000),
    cast: (entry.cast || []).map((c) => clampStr(c, 80)).filter(Boolean).slice(0, 25),
    badge: clampStr(entry.badge, 64) || 'حصري على ايلين',
    featured: Boolean(entry.featured),
    servers: (entry.servers || []).slice(0, 20),
    episodes: (entry.episodes || []).slice(0, 120),
    updatedAt: serverTimestamp(),
  };
  if (entry.widePoster) common.widePoster = safeAssetOrHttpUrl(entry.widePoster, 600);

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ...common,
        id: docId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, common);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function deleteCustomMediaInCloud(user: User, id: string): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const docId = sanitizeDocId(id, 'custom');
  const path = `customMedia/${docId}`;
  try {
    await deleteDoc(doc(db, 'customMedia', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeExternalSources(
  user: User,
  onData: (items: ExternalSourceConfig[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!isVerifiedAdminUser(user)) return () => {};
  const path = 'externalSources';
  const q = query(collection(db, path), limit(25));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: clampStr(data.id || d.id, 80),
          name: clampStr(data.name, 100),
          baseUrl: clampStr(data.baseUrl, 500),
          enabled: Boolean(data.enabled),
          autoSync: Boolean(data.autoSync),
          sections: Array.isArray(data.sections) ? data.sections : [],
          lastSyncedAt: typeof data.lastSyncedAt === 'number' ? data.lastSyncedAt : undefined,
          lastImportedCount:
            typeof data.lastImportedCount === 'number' ? data.lastImportedCount : undefined,
          lastSkippedDuplicates:
            typeof data.lastSkippedDuplicates === 'number' ? data.lastSkippedDuplicates : undefined,
          createdAt: timestampToMs(data.createdAt),
          updatedAt: timestampToMs(data.updatedAt),
        } satisfies ExternalSourceConfig;
      });
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      onData(items);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function saveExternalSourceInCloud(
  user: User,
  src: ExternalSourceConfig,
): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const docId = sanitizeDocId(src.id, 'src');
  const path = `externalSources/${docId}`;
  const ref = doc(db, 'externalSources', docId);
  const safeBase = safeOptionalHttpUrl(src.baseUrl, 500);
  if (!safeBase) return;

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const common: Record<string, unknown> = {
    name: clampStr(src.name, 100) || 'مصدر خارجي',
    baseUrl: safeBase,
    enabled: Boolean(src.enabled),
    autoSync: Boolean(src.autoSync),
    sections: (src.sections || []).slice(0, 30),
    updatedAt: serverTimestamp(),
  };
  if (typeof src.lastSyncedAt === 'number') common.lastSyncedAt = src.lastSyncedAt;
  if (typeof src.lastImportedCount === 'number') common.lastImportedCount = src.lastImportedCount;
  if (typeof src.lastSkippedDuplicates === 'number') {
    common.lastSkippedDuplicates = src.lastSkippedDuplicates;
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ...common,
        id: docId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, common);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function deleteExternalSourceInCloud(user: User, id: string): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const docId = sanitizeDocId(id, 'src');
  const path = `externalSources/${docId}`;
  try {
    await deleteDoc(doc(db, 'externalSources', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHiddenItems(
  onData: (urls: string[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = 'hiddenItems';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const urls = snapshot.docs
        .map((d) => clampStr(d.data().url, 600))
        .filter(Boolean);
      onData(urls);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function setHiddenItemInCloud(
  user: User,
  url: string,
  hidden: boolean,
): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const safeUrl = safeOptionalHttpUrl(url, 600);
  if (!safeUrl) return;
  const docId = await toFirestoreDocId(safeUrl);
  const path = `hiddenItems/${docId}`;
  const ref = doc(db, 'hiddenItems', docId);
  if (!hidden) {
    try {
      await deleteDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
    return;
  }
  try {
    await setDoc(ref, {
      id: docId,
      url: safeUrl,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAutomationLogs(
  user: User,
  onData: (logs: AutomationLogEntry[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  if (!isVerifiedAdminUser(user)) return () => {};
  const path = 'automationLogs';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(25));
  return onSnapshot(
    q,
    (snapshot) => {
      const logs = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: clampStr(data.id || d.id, 128),
          jobId: (data.jobId as AutomationJobId) || 'firestore_sync',
          status: (data.status === 'warn' || data.status === 'error' ? data.status : 'ok') as AutomationLogEntry['status'],
          summary: clampStr(data.summary, 300),
          durationMs: clampNum(Number(data.durationMs || 0), 0, 600000),
          timestamp: timestampToMs(data.createdAt),
        } satisfies AutomationLogEntry;
      });
      onData(logs);
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function appendAutomationLogInCloud(
  user: User,
  entry: {jobId: AutomationJobId; status: 'ok' | 'warn' | 'error'; summary: string; durationMs: number},
): Promise<void> {
  if (!isVerifiedAdminUser(user)) return;
  const docId = `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `automationLogs/${docId}`;
  try {
    await setDoc(doc(db, 'automationLogs', docId), {
      id: docId,
      jobId: entry.jobId,
      status: entry.status,
      summary: clampStr(entry.summary, 300) || 'تحديث تلقائي',
      durationMs: clampNum(entry.durationMs, 0, 600000),
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

