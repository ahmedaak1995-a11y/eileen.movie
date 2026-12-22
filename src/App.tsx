import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {
  ArrowRight,
  ArrowUp,
  Award,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Cloud,
  Download,
  ExternalLink,
  Film,
  Heart,
  Home,
  Layers,
  LogIn,
  LogOut,
  Menu,
  Play,
  RefreshCw,
  Search,
  Smartphone,
  Tv,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  DEFAULT_APP_DOWNLOAD_URL,
  DEFAULT_INTRO_VIDEO_URL,
  EILIN_LOGO_URL,
} from './lib/branding.ts';
import {
  normalizeSiteSettings,
  readCachedCatalog,
  readCachedSiteConfig,
  writeCachedCatalog,
  writeCachedSiteConfig,
} from './lib/catalogCache.ts';
import type {
  HomeCatalog,
  MediaItem,
  SeriesDetail,
  SiteSettings,
  WatchDetail,
  WatchedEpisodeEntry,
  WatchHistoryItem,
} from './types.ts';
import {CinematicIntro} from './components/CinematicIntro.tsx';
import {CinemaPlayer} from './components/CinemaPlayer.tsx';
import {MediaCard} from './components/MediaCard.tsx';
import {CarouselRow} from './components/CarouselRow.tsx';
import {RevealSection} from './components/RevealSection.tsx';
import {AdminDashboard} from './components/AdminDashboard.tsx';
import {useTvSpatialNavigation} from './hooks/useTvSpatialNavigation.ts';
import {auth, signInWithGoogle, signOutAccount} from './lib/firebase.ts';
import {
  ensureUserProfile,
  isVerifiedAdminUser,
  pinCuratedPickInCloud,
  removeCuratedPickInCloud,
  saveWatchHistoryInCloud,
  setEpisodeWatchedInCloud,
  subscribeCuratedPicks,
  subscribeSiteConfig,
  subscribeUserFavorites,
  subscribeUserHistory,
  subscribeUserWatched,
  syncGuestDataToCloud,
  toggleFavoriteInCloud,
} from './lib/cloudStore.ts';

type ViewState =
  | {kind: 'home'}
  | {kind: 'favorites'}
  | {kind: 'download'}
  | {kind: 'catalog'; category: 'latest' | 'series' | 'movies' | 'archive'; title: string; page: number}
  | {kind: 'series'; url: string; fallbackItem?: MediaItem}
  | {kind: 'watch'; url: string; fallbackItem?: MediaItem};

const HISTORY_STORAGE_KEY = 'eilin_watch_history_v1';
const FAVORITES_STORAGE_KEY = 'eilin_favorites_v1';
const WATCHED_STORAGE_KEY = 'eilin_watched_episodes_v1';

const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'ايلين',
  tagline: 'منصة الدراما والأفلام التركية',
  logoUrl: EILIN_LOGO_URL,
  introEnabled: true,
  introDurationMs: 4200,
  introSubtitle: 'عالم الدراما التركية',
  introEffect: 'crimson-burst',
  introTextEffect: 'word-cascade',
  introVideoUrl: DEFAULT_INTRO_VIDEO_URL,
  heroRotateMs: 7000,
  autoPlayNextEpisode: true,
  showPlayerWatermark: true,
  watermarkPosition: 'top-right',
  playerLogoEffect: 'glow-crimson-pulse',
  playerLogoSpeed: 1,
  playerLogoSize: 'md',
  playerLogoOpacity: 0.95,
  playerLogoFrame: 'rounded',
  logoText: {
    enabled: false,
    text: 'ايلين',
    effect: 'slide-left',
    displayMode: 'repeat',
    position: 'left',
    durationSeconds: 5,
    intervalSeconds: 12,
    textColor: '#FFFFFF',
    bgStyle: 'glass',
    fontSize: 'sm',
  },
  syncIntervalMinutes: 1,
  disabledServers: [],
  serverOrder: [],
  externalAppBanner: 'متصل بمنصة ايلين عبر API v2 الموحد',
  appDownloadUrl: DEFAULT_APP_DOWNLOAD_URL,
};

function isEileenAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.replace(/\/+$/, '') === '/eileen';
}

function decodeBase64UrlClient(input: string): string {
  try {
    const padded = input
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(input.length / 4) * 4, '=');
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function getEmbedTargetFromQuery(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('embed') !== '1') return null;
  const directUrl = params.get('url')?.trim() || '';
  if (directUrl) return directUrl;
  const rawId = params.get('id')?.trim() || '';
  if (rawId) {
    const decoded = decodeBase64UrlClient(rawId).trim();
    return decoded || null;
  }
  return null;
}

function loadStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [embedTarget] = useState<string | null>(() => getEmbedTargetFromQuery());
  const isEmbedMode = Boolean(embedTarget);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isEileenAdminPath());
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => {
    const cachedCfg = readCachedSiteConfig();
    return cachedCfg ? normalizeSiteSettings(cachedCfg, DEFAULT_SITE_SETTINGS) : DEFAULT_SITE_SETTINGS;
  });
  const [introDone, setIntroDone] = useState<boolean>(() => isEileenAdminPath() || Boolean(getEmbedTargetFromQuery()));
  const [view, setView] = useState<ViewState>(() => {
    const target = getEmbedTargetFromQuery();
    return target ? {kind: 'watch', url: target} : {kind: 'home'};
  });
  const [historyStack, setHistoryStack] = useState<ViewState[]>([]);

  // Data states (instant 0ms paint from local SWR cache while background refresh runs)
  const [homeData, setHomeData] = useState<HomeCatalog | null>(() =>
    isEileenAdminPath() || Boolean(getEmbedTargetFromQuery()) ? null : readCachedCatalog(),
  );
  const [homeLoading, setHomeLoading] = useState<boolean>(() =>
    isEileenAdminPath() || Boolean(getEmbedTargetFromQuery()) ? true : !readCachedCatalog(),
  );
  const [homeError, setHomeError] = useState<string | null>(null);

  const [catalogItems, setCatalogItems] = useState<MediaItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [seriesDetail, setSeriesDetail] = useState<SeriesDetail | null>(null);
  const [seriesLoading, setSeriesLoading] = useState(false);

  const [watchDetail, setWatchDetail] = useState<WatchDetail | null>(null);
  const [watchLoading, setWatchLoading] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);

  // Hero carousel & scroll parallax state
  const [heroIdx, setHeroIdx] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [parallaxY, setParallaxY] = useState(0);

  // Search overlay
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MediaItem[]>([]);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Mobile drawer menu
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Local fallback persistence + Firestore real-time cloud sync
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>(() =>
    loadStoredJson<WatchHistoryItem[]>(HISTORY_STORAGE_KEY, []),
  );
  const [favorites, setFavorites] = useState<MediaItem[]>(() =>
    loadStoredJson<MediaItem[]>(FAVORITES_STORAGE_KEY, []),
  );
  const [watchedEntries, setWatchedEntries] = useState<WatchedEpisodeEntry[]>(() =>
    loadStoredJson<WatchedEpisodeEntry[]>(WATCHED_STORAGE_KEY, []),
  );
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [cloudCuratedPicks, setCloudCuratedPicks] = useState<MediaItem[]>([]);
  const migratedUidRef = useRef<string | null>(null);
  const lastCloudSyncRef = useRef<{url: string; at: number}>({url: '', at: 0});
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const watchHistoryRef = useRef(watchHistory);
  watchHistoryRef.current = watchHistory;
  const watchedEntriesRef = useRef(watchedEntries);
  watchedEntriesRef.current = watchedEntries;
  const watchedUrlSet = useMemo(
    () => new Set(watchedEntries.filter((w) => w.watched).map((w) => w.url)),
    [watchedEntries],
  );

  const homeDataRef = useRef<HomeCatalog | null>(homeData);
  homeDataRef.current = homeData;

  const fetchHome = useCallback(async () => {
    setHomeLoading((prev) => (homeDataRef.current ? prev : true));
    setHomeError(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/home');
        if (!res.ok) throw new Error('تعذر تحميل الصفحة الرئيسية');
        const data: HomeCatalog = await res.json();
        setHomeData(data);
        writeCachedCatalog(data);
        setHomeError(null);
        setHomeLoading(false);
        return;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    }
    setHomeError((prev) =>
      homeDataRef.current ? prev : 'حدث خطأ مؤقت أثناء جلب البيانات، يرجى إعادة المحاولة.',
    );
    setHomeLoading(false);
  }, []);

  const silentRefreshHome = useCallback(async () => {
    try {
      const res = await fetch('/api/home');
      if (res.ok) {
        const data: HomeCatalog = await res.json();
        setHomeData(data);
        writeCachedCatalog(data);
        setHomeError(null);
      }
    } catch {
      // Keep current catalog seamlessly if background check skips
    }
  }, []);

  const fetchSiteConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/site-config');
      if (!res.ok) return;
      const data = await res.json();
      if (data?.settings) {
        const normalized = normalizeSiteSettings(data.settings, DEFAULT_SITE_SETTINGS);
        setSiteSettings(normalized);
        writeCachedSiteConfig(normalized);
        if (!normalized.introEnabled) {
          setIntroDone(true);
        }
      }
    } catch {
      // Keep default site settings gracefully
    }
  }, []);

  // Listen to browser navigation for hidden /eileen admin route
  useEffect(() => {
    const onPopState = () => {
      const admin = isEileenAdminPath();
      setIsAdminRoute(admin);
      if (admin) setIntroDone(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load home data & site config immediately in the background while the splash intro plays
  useEffect(() => {
    void fetchSiteConfig();
    if (!isAdminRoute && !isEmbedMode) {
      void fetchHome();
    }
  }, [fetchSiteConfig, fetchHome, isAdminRoute, isEmbedMode]);

  // Silent automatic background sync for latest Turkish episodes on configured interval, focus, and reconnect
  useEffect(() => {
    if (isAdminRoute || isEmbedMode) return;
    const intervalMs = Math.max(1, siteSettings.syncIntervalMinutes || 2) * 60 * 1000;
    const interval = window.setInterval(() => {
      void silentRefreshHome();
      void fetchSiteConfig();
    }, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void silentRefreshHome();
      }
    };
    const onOnline = () => {
      void silentRefreshHome();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);

    // Real-time Server-Sent Events subscription so users silently receive new episodes & settings
    let evtSource: EventSource | null = null;
    let refreshTimer: number | null = null;
    try {
      if (typeof EventSource !== 'undefined') {
        evtSource = new EventSource('/api/public/live-events');
        evtSource.addEventListener('update', () => {
          if (refreshTimer) window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => {
            void silentRefreshHome();
            void fetchSiteConfig();
          }, 900);
        });
      }
    } catch {
      // Fallback polling interval continues seamlessly
    }

    return () => {
      window.clearInterval(interval);
      if (refreshTimer) window.clearTimeout(refreshTimer);
      if (evtSource) evtSource.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [silentRefreshHome, fetchSiteConfig, isAdminRoute, isEmbedMode, siteSettings.syncIntervalMinutes]);

  // Smooth scroll progress beam & parallax listener
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        setScrollProgress(max > 0 ? Math.min(1, y / max) : 0);
        setParallaxY(Math.min(120, y * 0.18));
        raf = 0;
      });
    };
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // Firebase Auth listener & real-time Firestore cloud sync (with local guest fallback)
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (!user) {
        migratedUidRef.current = null;
        setAccountMenuOpen(false);
      }
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    const unsubCurated = subscribeCuratedPicks(
      (items) => setCloudCuratedPicks(items),
      () => {
        // Keep API catalog spotlight if curated read skips
      },
    );
    const unsubConfig = subscribeSiteConfig(
      (remote) => {
        setSiteSettings((prev) => {
          const next = normalizeSiteSettings(remote, prev);
          writeCachedSiteConfig(next);
          return next;
        });
      },
      () => {
        // Keep server-fetched config fallback
      },
    );
    return () => {
      unsubCurated();
      unsubConfig();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !cloudUser || !cloudUser.emailVerified) return;
    let active = true;

    (async () => {
      try {
        await ensureUserProfile(cloudUser);
        if (active && migratedUidRef.current !== cloudUser.uid) {
          migratedUidRef.current = cloudUser.uid;
          await syncGuestDataToCloud(
            cloudUser.uid,
            favoritesRef.current,
            watchHistoryRef.current,
            watchedEntriesRef.current,
          );
        }
      } catch {
        // Errors surface via ErrorBoundary/structured Firestore handler
      }
    })();

    const unsubFav = subscribeUserFavorites(cloudUser.uid, (cloudFavs) => {
      setFavorites(cloudFavs);
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(cloudFavs));
      } catch {
        // Ignore storage quota issues
      }
    });

    const unsubHist = subscribeUserHistory(cloudUser.uid, (cloudHist) => {
      setWatchHistory(cloudHist);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(cloudHist));
      } catch {
        // Ignore storage quota issues
      }
    });

    const unsubWatched = subscribeUserWatched(cloudUser.uid, (cloudWatchedUrls) => {
      const entries: WatchedEpisodeEntry[] = cloudWatchedUrls.map((url) => ({
        url,
        title: 'حلقة',
        watched: true,
        updatedAt: Date.now(),
      }));
      setWatchedEntries(entries);
      try {
        localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(entries));
      } catch {
        // Ignore storage quota issues
      }
    });

    return () => {
      active = false;
      unsubFav();
      unsubHist();
      unsubWatched();
    };
  }, [authReady, cloudUser]);

  // Hero auto-rotation (merges optional cloud admin-curated picks with daily catalog picks)
  const featured = useMemo(() => {
    const base = homeData?.featured ?? [];
    if (cloudCuratedPicks.length === 0) return base;
    const seen = new Set(cloudCuratedPicks.map((i) => i.url));
    return [...cloudCuratedPicks, ...base.filter((i) => !seen.has(i.url))].slice(0, 9);
  }, [homeData, cloudCuratedPicks]);
  const picksStripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (featured.length <= 1 || view.kind !== 'home') return;
    const rotateMs = Math.max(3000, Math.min(20000, siteSettings.heroRotateMs || 7000));
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % featured.length);
    }, rotateMs);
    return () => window.clearInterval(timer);
  }, [featured.length, view.kind, heroIdx, siteSettings.heroRotateMs]);

  const selectHeroIndex = useCallback(
    (idx: number) => {
      if (featured.length === 0) return;
      const safeIdx = ((idx % featured.length) + featured.length) % featured.length;
      setHeroIdx(safeIdx);
      const strip = picksStripRef.current;
      const child = strip?.children[safeIdx] as HTMLElement | undefined;
      if (child) {
        child.scrollIntoView({behavior: 'smooth', block: 'nearest', inline: 'center'});
      }
    },
    [featured.length],
  );

  const navigateTo = useCallback(
    (next: ViewState) => {
      setHistoryStack((prev) => [...prev.slice(-12), view]);
      setView(next);
      window.scrollTo({top: 0, behavior: 'smooth'});
    },
    [view],
  );

  const goBack = useCallback(() => {
    setHistoryStack((prev) => {
      if (prev.length === 0) {
        setView({kind: 'home'});
        return [];
      }
      const copy = [...prev];
      const last = copy.pop()!;
      setView(last);
      return copy;
    });
    window.scrollTo({top: 0, behavior: 'smooth'});
  }, []);

  const handleOpenMedia = useCallback(
    (item: MediaItem) => {
      setSearchOpen(false);
      if (item.type === 'series') {
        navigateTo({kind: 'series', url: item.url, fallbackItem: item});
      } else {
        navigateTo({kind: 'watch', url: item.url, fallbackItem: item});
      }
    },
    [navigateTo],
  );

  // Load Catalog page
  useEffect(() => {
    if (view.kind !== 'catalog') return;
    let cancelled = false;
    setCatalogLoading(true);
    (async () => {
      try {
        const res = await fetch(
          `/api/catalog?category=${encodeURIComponent(view.category)}&page=${view.page}`,
        );
        const data = await res.json();
        if (!cancelled) setCatalogItems(data.items || []);
      } catch {
        if (!cancelled) setCatalogItems([]);
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view]);

  // Load Series detail
  useEffect(() => {
    if (view.kind !== 'series') return;
    let cancelled = false;
    setSeriesLoading(true);
    setSeriesDetail(null);
    (async () => {
      try {
        const res = await fetch(`/api/series?url=${encodeURIComponent(view.url)}`);
        if (!res.ok) throw new Error('failed');
        const data: SeriesDetail = await res.json();
        if (!cancelled) setSeriesDetail(data);
      } catch {
        if (!cancelled && view.fallbackItem) {
          setSeriesDetail({
            title: view.fallbackItem.title,
            url: view.url,
            cover: view.fallbackItem.poster,
            story: '',
            cast: [],
            episodes: [],
          });
        }
      } finally {
        if (!cancelled) setSeriesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view]);

  // Load Watch detail
  useEffect(() => {
    if (view.kind !== 'watch') return;

    let cancelled = false;
    setWatchLoading(true);
    setWatchError(null);
    setWatchDetail(null);

    (async () => {
      try {
        const res = await fetch(`/api/watch?url=${encodeURIComponent(view.url)}`);
        if (!res.ok) throw new Error('تعذر جلب مشغلات الحلقة');
        const data: WatchDetail = await res.json();
        if (!cancelled) {
          setWatchDetail(data);
          // Immediately record entry in watch history
          setWatchHistory((prev) => {
            const existing = prev.find((h) => h.url === data.url);
            const entry: WatchHistoryItem = {
              url: data.url,
              title: data.title,
              poster: data.poster || view.fallbackItem?.poster || '',
              type: data.type,
              seriesTitle: data.seriesTitle,
              seriesUrl: data.seriesUrl,
              episodeNumber: data.episodeNumber,
              progressSeconds: existing?.progressSeconds || 0,
              durationSeconds: existing?.durationSeconds || 0,
              updatedAt: Date.now(),
            };
            const updated = [entry, ...prev.filter((h) => h.url !== data.url)].slice(0, 16);
            localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
            return updated;
          });
          if (cloudUser?.emailVerified) {
            const existing = watchHistoryRef.current.find((h) => h.url === data.url);
            void saveWatchHistoryInCloud(cloudUser.uid, {
              url: data.url,
              title: data.title,
              poster: data.poster || view.fallbackItem?.poster || '',
              type: data.type,
              seriesTitle: data.seriesTitle,
              seriesUrl: data.seriesUrl,
              episodeNumber: data.episodeNumber,
              progressSeconds: existing?.progressSeconds || 0,
              durationSeconds: existing?.durationSeconds || 0,
              updatedAt: Date.now(),
            }).catch(() => {});
          }
        }
      } catch {
        if (!cancelled) {
          setWatchError('تعذر تحميل السيرفرات لهذه الحلقة حالياً، يرجى المحاولة مرة أخرى.');
        }
      } finally {
        if (!cancelled) setWatchLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [view]);

  // Live search effect
  useEffect(() => {
    if (!searchOpen) return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [searchOpen]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (!cancelled) setSearchResults(data.items || []);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  // Android TV & Smart TV spatial D-Pad navigation + remote Back key
  useTvSpatialNavigation({
    disabled: !introDone || isAdminRoute,
    onBack: useCallback(() => {
      if (searchOpen) {
        setSearchOpen(false);
      } else if (view.kind !== 'home') {
        goBack();
      }
    }, [searchOpen, view.kind, goBack]),
  });

  // Global keyboard shortcuts (Escape / Search)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (view.kind !== 'home') {
          goBack();
        }
      } else if ((e.key === '/' || (e.key === 'k' && (e.ctrlKey || e.metaKey))) && !searchOpen) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchOpen, view.kind, goBack]);

  const handlePlayerProgress = useCallback(
    (currentTime: number, duration: number) => {
      if (!watchDetail) return;
      const now = Date.now();
      setWatchHistory((prev) => {
        const updated = prev.map((h) =>
          h.url === watchDetail.url
            ? {
                ...h,
                progressSeconds: currentTime,
                durationSeconds: duration,
                updatedAt: now,
              }
            : h,
        );
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
        return updated;
      });

      if (cloudUser?.emailVerified) {
        const last = lastCloudSyncRef.current;
        const due = last.url !== watchDetail.url || now - last.at >= 12000;
        if (due && currentTime > 2) {
          lastCloudSyncRef.current = {url: watchDetail.url, at: now};
          void saveWatchHistoryInCloud(cloudUser.uid, {
            url: watchDetail.url,
            title: watchDetail.title,
            poster: watchDetail.poster || '',
            type: watchDetail.type,
            seriesTitle: watchDetail.seriesTitle,
            seriesUrl: watchDetail.seriesUrl,
            episodeNumber: watchDetail.episodeNumber,
            progressSeconds: currentTime,
            durationSeconds: duration,
            updatedAt: now,
          }).catch(() => {});
        }
      }
    },
    [watchDetail, cloudUser],
  );

  const toggleFavorite = useCallback(
    (item: MediaItem) => {
      const currentlySaved = favoritesRef.current.some((f) => f.url === item.url);
      setFavorites((prev) => {
        const exists = prev.some((f) => f.url === item.url);
        const next = exists ? prev.filter((f) => f.url !== item.url) : [item, ...prev].slice(0, 30);
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
      if (cloudUser?.emailVerified) {
        void toggleFavoriteInCloud(cloudUser.uid, item, !currentlySaved).catch(() => {});
      }
    },
    [cloudUser],
  );

  const toggleEpisodeWatched = useCallback(
    (item: MediaItem, seriesUrl?: string) => {
      const currentlyWatched = watchedEntriesRef.current.some(
        (w) => w.url === item.url && w.watched,
      );
      const nextWatched = !currentlyWatched;
      setWatchedEntries((prev) => {
        const without = prev.filter((w) => w.url !== item.url);
        const next = nextWatched
          ? [
              {
                url: item.url,
                title: item.title,
                seriesUrl,
                episodeNumber: item.episodeNumber,
                watched: true,
                updatedAt: Date.now(),
              },
              ...without,
            ].slice(0, 400)
          : without;
        try {
          localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore quota issues
        }
        return next;
      });

      if (cloudUser?.emailVerified) {
        void setEpisodeWatchedInCloud(
          cloudUser.uid,
          {
            url: item.url,
            title: item.title,
            seriesUrl,
            episodeNumber: item.episodeNumber,
          },
          nextWatched,
        ).catch(() => {});
      }
    },
    [cloudUser],
  );

  const handleGoogleSignIn = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await signInWithGoogle();
    } catch {
      // Handled gracefully
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy]);

  const handleSignOut = useCallback(async () => {
    setAccountMenuOpen(false);
    await signOutAccount();
  }, []);

  const currentHero = featured[heroIdx] || featured[0];
  const savedProgressForWatch = useMemo(() => {
    if (view.kind !== 'watch') return 0;
    return watchHistory.find((h) => h.url === view.url)?.progressSeconds || 0;
  }, [view, watchHistory]);

  if (isAdminRoute) {
    return (
      <AdminDashboard
        onExitAdmin={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
          setIntroDone(true);
          void fetchHome();
          void fetchSiteConfig();
        }}
        onSettingsUpdated={(updated) => {
          setSiteSettings(updated);
        }}
        onCatalogMutated={() => {
          void fetchHome();
        }}
      />
    );
  }

  if (isEmbedMode && view.kind === 'watch') {
    return (
      <div className="min-h-dvh bg-black text-white flex flex-col items-center justify-center p-0 sm:p-3">
        <div className="w-full max-w-[1440px]">
          {watchError ? (
            <div className="w-full aspect-video rounded-xl bg-[#10121B] border border-rose-500/30 flex flex-col items-center justify-center p-6 text-center gap-4">
              <p className="text-base font-semibold text-white">{watchError}</p>
              <button
                type="button"
                onClick={() => setView({...view})}
                className="px-5 py-2.5 rounded-xl bg-amber-500 text-black font-bold text-sm cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <CinemaPlayer
              episodeUrl={watchDetail?.url || view.url}
              title={watchDetail?.title || ''}
              poster={watchDetail?.poster || ''}
              servers={watchDetail?.servers || []}
              initialTime={savedProgressForWatch}
              externalLoading={watchLoading || !watchDetail}
              hasNextEpisode={Boolean(watchDetail?.nextEpisode)}
              nextEpisodeTitle={watchDetail?.nextEpisode?.title}
              autoPlayNext={siteSettings.autoPlayNextEpisode}
              showWatermark={siteSettings.showPlayerWatermark}
              watermarkPosition={siteSettings.watermarkPosition}
              logoUrl={siteSettings.logoUrl || EILIN_LOGO_URL}
              logoEffectId={siteSettings.playerLogoEffect}
              logoSpeed={siteSettings.playerLogoSpeed}
              logoSize={siteSettings.playerLogoSize}
              logoOpacity={siteSettings.playerLogoOpacity}
              logoFrame={siteSettings.playerLogoFrame}
              logoText={siteSettings.logoText}
              onNextEpisode={() => {
                if (watchDetail?.nextEpisode) {
                  setView({kind: 'watch', url: watchDetail.nextEpisode.url});
                }
              }}
              onRefreshServers={async () => {
                if (!watchDetail?.url) return;
                try {
                  const res = await fetch(
                    `/api/watch?url=${encodeURIComponent(watchDetail.url)}&refresh=1`,
                  );
                  if (res.ok) {
                    const fresh: WatchDetail = await res.json();
                    setWatchDetail(fresh);
                  }
                } catch {
                  // Keep current streams
                }
              }}
              onProgress={handlePlayerProgress}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#050304] text-[#F6F4F5] flex flex-col">
      {/* Cinematic Obsidian & Crimson Intro Splash */}
      {!introDone && siteSettings.introEnabled && (
        <CinematicIntro
          backdropPoster={currentHero?.widePoster || currentHero?.poster}
          durationMs={siteSettings.introDurationMs}
          subtitle={siteSettings.introSubtitle}
          siteName={siteSettings.siteName}
          logoUrl={siteSettings.logoUrl || EILIN_LOGO_URL}
          effect={siteSettings.introEffect || 'crimson-burst'}
          textEffect={siteSettings.introTextEffect || 'word-cascade'}
          videoUrl={siteSettings.introVideoUrl || DEFAULT_INTRO_VIDEO_URL}
          onComplete={() => setIntroDone(true)}
        />
      )}

      {/* Scroll-Linked Top Cinema Progress Beam */}
      <div className="fixed top-0 left-0 right-0 z-50 h-[2px] bg-transparent pointer-events-none">
        <div
          className="h-full bg-gradient-to-l from-[#FF2A38] via-[#E50914] to-[#99000A] origin-right transition-transform duration-75 shadow-[0_0_10px_rgba(255,30,45,0.85)]"
          style={{transform: `scaleX(${scrollProgress})`}}
        />
      </div>

      {/* Tablet Vertical Right Sidebar Rail (md to xl — matches Screenshot #2) */}
      <aside
        aria-label="القائمة الجانبية"
        className="hidden md:flex xl:hidden fixed top-0 right-0 bottom-0 z-40 w-[92px] bg-[#080304]/95 backdrop-blur-xl border-l border-red-500/20 flex-col items-center py-4 justify-between"
      >
        <div className="flex flex-col items-center gap-4 w-full px-2">
          <button
            type="button"
            onClick={() => navigateTo({kind: 'home'})}
            aria-label="ايلين - الرئيسية"
            className="tv-focusable rounded-xl p-1 cursor-pointer transition-transform hover:scale-105 active:scale-95"
          >
            <img
              src={siteSettings.logoUrl || EILIN_LOGO_URL}
              alt="ايلين"
              loading="eager"
              decoding="sync"
              className="w-11 h-11 aspect-square rounded-2xl object-cover ring-1 ring-red-500/50 shadow-[0_6px_18px_rgba(229,9,20,0.6)]"
              referrerPolicy="no-referrer"
            />
          </button>

          <nav className="flex flex-col items-center gap-1.5 w-full mt-2">
            {[
              {
                key: 'home',
                label: 'الرئيسية',
                icon: Home,
                active: view.kind === 'home',
                onClick: () => navigateTo({kind: 'home'}),
              },
              {
                key: 'latest',
                label: 'الحلقات',
                icon: Clapperboard,
                active: view.kind === 'catalog' && view.category === 'latest',
                onClick: () =>
                  navigateTo({kind: 'catalog', category: 'latest', title: 'أحدث الحلقات', page: 1}),
              },
              {
                key: 'series',
                label: 'المسلسلات',
                icon: Tv,
                active: view.kind === 'catalog' && view.category === 'series',
                onClick: () =>
                  navigateTo({kind: 'catalog', category: 'series', title: 'جميع المسلسلات', page: 1}),
              },
              {
                key: 'movies',
                label: 'الأفلام',
                icon: Film,
                active: view.kind === 'catalog' && view.category === 'movies',
                onClick: () =>
                  navigateTo({kind: 'catalog', category: 'movies', title: 'الأفلام المترجمة', page: 1}),
              },
              {
                key: 'favorites',
                label: 'المفضلة',
                icon: Heart,
                active: view.kind === 'favorites',
                onClick: () => navigateTo({kind: 'favorites'}),
              },
              {
                key: 'download',
                label: 'التطبيق',
                icon: Download,
                active: view.kind === 'download',
                onClick: () => navigateTo({kind: 'download'}),
              },
            ].map((nav) => {
              const Icon = nav.icon;
              return (
                <button
                  key={nav.key}
                  type="button"
                  onClick={nav.onClick}
                  className={`tv-focusable w-full py-2.5 px-1 rounded-2xl border flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-all cursor-pointer active:scale-95 ${
                    nav.active
                      ? 'nav-crimson-active text-white'
                      : 'border-transparent text-zinc-300 hover:text-white hover:bg-red-600/15'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="truncate">{nav.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2 w-full px-2 border-t border-white/[0.08] pt-3">
          {authReady && (
            cloudUser ? (
              <>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  className="tv-focusable w-full py-2 rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-zinc-200 hover:text-white hover:bg-white/5 cursor-pointer"
                >
                  {cloudUser.photoURL ? (
                    <img
                      src={cloudUser.photoURL}
                      alt={cloudUser.displayName || 'حسابي'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover border border-red-400/60"
                    />
                  ) : (
                    <UserIcon className="w-5 h-5 text-red-400" />
                  )}
                  <span>حسابي</span>
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="tv-focusable w-full py-2 rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-zinc-400 hover:text-red-300 hover:bg-red-500/10 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>خروج</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleGoogleSignIn}
                className="tv-focusable w-full py-2.5 rounded-xl flex flex-col items-center gap-1 text-[11px] font-semibold text-red-200 bg-red-600/20 border border-red-500/35 hover:bg-red-600/30 cursor-pointer disabled:opacity-60"
              >
                <LogIn className="w-4 h-4 text-red-400" />
                <span>دخول</span>
              </button>
            )
          )}
        </div>
      </aside>

      {/* Top Bar (Mobile: Menu/Logo/Search/Profile | Tablet: Search Pill Bar | Desktop/TV: Full Top Nav matching Screenshot #3) */}
      <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] md:mr-[92px] xl:mr-0 bg-[#080304]/90 backdrop-blur-xl border-b border-red-500/18">
        <div className="max-w-[1880px] mx-auto h-14 sm:h-16 xl:h-[4.25rem] px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-3 lg:gap-6">
          {/* Right Zone: Mobile Menu + Brand Logo */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة"
              className="tv-focusable md:hidden w-10 h-10 rounded-xl bg-white/[0.04] hover:bg-red-600/20 border border-white/[0.08] flex items-center justify-center text-white cursor-pointer active:scale-95"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => navigateTo({kind: 'home'})}
              aria-label="الرئيسية - ايلين"
              className="tv-focusable flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer rounded-xl py-1 px-1 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] md:hidden xl:flex"
            >
              <img
                src={siteSettings.logoUrl || EILIN_LOGO_URL}
                alt="ايلين"
                loading="eager"
                decoding="sync"
                className="w-9 h-9 sm:w-10 sm:h-10 xl:w-11 xl:h-11 aspect-square rounded-xl object-cover ring-1 ring-red-500/55 shadow-[0_4px_16px_rgba(229,9,20,0.6)]"
                referrerPolicy="no-referrer"
              />
              <span className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                ايلين
              </span>
            </button>
          </div>

          {/* Center Zone: Desktop/TV Navigation Links (matches Screenshot #3) */}
          <nav className="hidden xl:flex items-center gap-1.5 2xl:gap-2.5 text-sm font-bold text-zinc-200">
            {[
              {
                key: 'home',
                label: 'الرئيسية',
                icon: Home,
                active: view.kind === 'home',
                onClick: () => navigateTo({kind: 'home'}),
              },
              {
                key: 'latest',
                label: 'أحدث الحلقات',
                icon: Clapperboard,
                active: view.kind === 'catalog' && view.category === 'latest',
                onClick: () =>
                  navigateTo({kind: 'catalog', category: 'latest', title: 'أحدث الحلقات', page: 1}),
              },
              {
                key: 'series',
                label: 'المسلسلات',
                icon: Tv,
                active: view.kind === 'catalog' && view.category === 'series',
                onClick: () =>
                  navigateTo({kind: 'catalog', category: 'series', title: 'جميع المسلسلات', page: 1}),
              },
              {
                key: 'movies',
                label: 'الأفلام',
                icon: Film,
                active: view.kind === 'catalog' && view.category === 'movies',
                onClick: () =>
                  navigateTo({kind: 'catalog', category: 'movies', title: 'الأفلام المترجمة', page: 1}),
              },
              {
                key: 'archive',
                label: 'مسلسلات كاملة',
                icon: Layers,
                active: view.kind === 'catalog' && view.category === 'archive',
                onClick: () =>
                  navigateTo({kind: 'catalog', category: 'archive', title: 'مسلسلات كاملة', page: 1}),
              },
              {
                key: 'favorites',
                label: 'المفضلة',
                icon: Heart,
                active: view.kind === 'favorites',
                onClick: () => navigateTo({kind: 'favorites'}),
              },
              {
                key: 'download',
                label: 'تحميل التطبيق',
                icon: Download,
                active: view.kind === 'download',
                onClick: () => navigateTo({kind: 'download'}),
              },
            ].map((nav) => {
              const Icon = nav.icon;
              return (
                <button
                  key={nav.key}
                  type="button"
                  onClick={nav.onClick}
                  className={`tv-focusable inline-flex items-center gap-2 px-4 py-2 rounded-xl border whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.96] cursor-pointer ${
                    nav.active
                      ? 'nav-crimson-active text-white'
                      : 'border-transparent text-zinc-200 hover:text-white hover:bg-red-600/15 hover:border-red-500/25'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{nav.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Left Zone: Pill Search Bar + Profile Action */}
          <div className="flex items-center gap-2 sm:gap-2.5 flex-1 md:flex-1 xl:flex-initial justify-end">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="tv-focusable md:flex items-center gap-2.5 hidden h-10 w-full max-w-md xl:w-64 2xl:w-80 px-4 rounded-full bg-[#160B0E] hover:bg-[#200E13] border border-red-500/25 hover:border-red-400/55 text-sm text-zinc-400 hover:text-zinc-200 transition-all cursor-pointer"
            >
              <Search className="w-4 h-4 text-red-400 shrink-0" />
              <span className="truncate">ابحث عن فيلم أو مسلسل ...</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="بحث"
              className="tv-focusable md:hidden w-10 h-10 rounded-full bg-[#160B0E] border border-red-500/28 flex items-center justify-center text-white cursor-pointer active:scale-95"
            >
              <Search className="w-4 h-4 text-red-400" />
            </button>

            {authReady && (
              <div className="relative md:hidden xl:block">
                {cloudUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setAccountMenuOpen((o) => !o)}
                      aria-label="حسابي والمزامنة السحابية"
                      className="tv-focusable inline-flex items-center gap-2 h-10 px-2 sm:px-3 rounded-full bg-[#160B0E] hover:bg-[#200E13] border border-red-500/35 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-all cursor-pointer"
                    >
                      {cloudUser.photoURL ? (
                        <img
                          src={cloudUser.photoURL}
                          alt={cloudUser.displayName || 'الحساب'}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-full object-cover border border-red-400/70"
                        />
                      ) : (
                        <span className="w-7 h-7 rounded-full bg-red-600/30 text-red-200 flex items-center justify-center">
                          <UserIcon className="w-4 h-4" />
                        </span>
                      )}
                      <span className="hidden xl:inline max-w-[96px] truncate">
                        {(cloudUser.displayName || 'حسابي').split(' ')[0]}
                      </span>
                    </button>

                    {accountMenuOpen && (
                      <div className="absolute left-0 mt-2 w-64 rounded-2xl bg-[#12070A] border border-red-500/35 shadow-[0_20px_50px_rgba(0,0,0,0.9)] p-3.5 space-y-2.5 z-50 animate-view-enter">
                        <div className="pb-2 border-b border-white/[0.08] space-y-0.5">
                          <p className="text-sm font-bold text-white truncate">
                            {cloudUser.displayName || 'عضو ايلين'}
                          </p>
                          <p className="text-[11px] text-red-200/90 flex items-center gap-1.5">
                            <Cloud className="w-3 h-3 text-red-400 shrink-0" />
                            <span>المفضلة والحلقات المشاهدة محفوظة سحابياً</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleSignOut}
                          className="tv-focusable w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 text-xs font-bold text-zinc-200 hover:text-white transition-colors cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>تسجيل الخروج</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleGoogleSignIn}
                    className="tv-focusable inline-flex items-center gap-2 h-10 px-3 sm:px-4 rounded-full bg-gradient-to-l from-[#E50914] to-[#9E000A] hover:brightness-110 border border-red-400/45 text-xs sm:text-sm font-bold text-white whitespace-nowrap shrink-0 shadow-[0_6px_20px_-6px_rgba(229,9,20,0.7)] transition-all cursor-pointer disabled:opacity-60"
                  >
                    <LogIn className="w-4 h-4" />
                    <span className="hidden sm:inline">{authBusy ? 'جاري الدخول...' : 'دخول'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Slide-Out Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-black/75 backdrop-blur-sm flex justify-start animate-view-enter"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-72 max-w-[82vw] h-full bg-[#0A0406] border-l border-red-500/30 p-5 flex flex-col justify-between shadow-2xl">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <img
                    src={siteSettings.logoUrl || EILIN_LOGO_URL}
                    alt="ايلين"
                    className="w-10 h-10 aspect-square rounded-xl object-cover ring-1 ring-red-500/50"
                  />
                  <span className="text-lg font-extrabold text-white">ايلين</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center text-zinc-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-1.5">
                {[
                  {label: 'الرئيسية', icon: Home, onClick: () => navigateTo({kind: 'home'}), active: view.kind === 'home'},
                  {label: 'أحدث الحلقات', icon: Clapperboard, onClick: () => navigateTo({kind: 'catalog', category: 'latest', title: 'أحدث الحلقات', page: 1}), active: view.kind === 'catalog' && view.category === 'latest'},
                  {label: 'المسلسلات', icon: Tv, onClick: () => navigateTo({kind: 'catalog', category: 'series', title: 'جميع المسلسلات', page: 1}), active: view.kind === 'catalog' && view.category === 'series'},
                  {label: 'الأفلام المترجمة', icon: Film, onClick: () => navigateTo({kind: 'catalog', category: 'movies', title: 'الأفلام المترجمة', page: 1}), active: view.kind === 'catalog' && view.category === 'movies'},
                  {label: 'مسلسلات كاملة', icon: Layers, onClick: () => navigateTo({kind: 'catalog', category: 'archive', title: 'مسلسلات كاملة', page: 1}), active: view.kind === 'catalog' && view.category === 'archive'},
                  {label: 'المفضلة', icon: Heart, onClick: () => navigateTo({kind: 'favorites'}), active: view.kind === 'favorites'},
                  {label: 'تحميل التطبيق', icon: Download, onClick: () => navigateTo({kind: 'download'}), active: view.kind === 'download'},
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        item.onClick();
                      }}
                      className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold border transition-all cursor-pointer ${
                        item.active
                          ? 'nav-crimson-active text-white'
                          : 'border-transparent text-zinc-200 hover:bg-red-600/15'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-zinc-500 text-center font-mono-nums">
              {siteSettings.siteName} © 2027
            </p>
          </div>
        </div>
      )}

      {/* Main Content Stage (Offset for Tablet Right Rail) */}
      <main className="flex-1 md:mr-[92px] xl:mr-0 pb-24 md:pb-12">
        {/* HOME VIEW */}
        {view.kind === 'home' && (
          <div key="view-home" className="animate-view-enter space-y-6 sm:space-y-8 pt-3 sm:pt-5">
            {/* Rounded Crimson-Rimmed Hero Banner (Matches Mobile, Tablet & Desktop Screenshots) */}
            <section className="px-3 sm:px-6 lg:px-8 max-w-[1880px] mx-auto">
              <div className="hero-crimson-frame relative rounded-2xl sm:rounded-3xl overflow-hidden bg-[#0E0507] min-h-[215px] sm:min-h-[300px] md:min-h-[320px] lg:min-h-[390px] xl:min-h-[460px] flex items-end">
                {(currentHero?.widePoster || currentHero?.poster) && (
                  <div
                    className="pointer-events-none absolute inset-0 will-change-transform transition-opacity duration-700"
                    style={{transform: `translate3d(0, ${Math.min(48, parallaxY * 0.45)}px, 0) scale(1.05)`}}
                  >
                    <img
                      key={currentHero.widePoster || currentHero.poster}
                      src={currentHero.widePoster || currentHero.poster}
                      alt={currentHero.title}
                      loading="eager"
                      decoding="sync"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-[50%_20%] animate-hero-kenburns"
                    />
                  </div>
                )}

                {/* Rich Crimson-Obsidian Multi-Directional Scrim */}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050304]/95 via-[#050304]/38 to-transparent" />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-l from-[#050304]/92 via-[#1A0508]/45 to-transparent" />
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_70%_at_0%_100%,rgba(229,9,20,0.22),transparent_70%)]" />

                {/* Left / Right Side Carousel Arrows (Matches Desktop Screenshot #3) */}
                {featured.length > 1 && !homeLoading && !homeError && (
                  <>
                    <button
                      type="button"
                      onClick={() => selectHeroIndex(heroIdx - 1)}
                      aria-label="الشريحة السابقة"
                      className="tv-focusable hidden sm:flex absolute right-3 lg:right-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 lg:w-11 lg:h-11 rounded-full bg-black/55 hover:bg-red-600/80 border border-white/25 text-white items-center justify-center backdrop-blur-md transition-all cursor-pointer active:scale-95"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => selectHeroIndex(heroIdx + 1)}
                      aria-label="الشريحة التالية"
                      className="tv-focusable hidden sm:flex absolute left-3 lg:left-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 lg:w-11 lg:h-11 rounded-full bg-black/55 hover:bg-red-600/80 border border-white/25 text-white items-center justify-center backdrop-blur-md transition-all cursor-pointer active:scale-95"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                  </>
                )}

                <div className="relative z-10 w-full px-4 sm:px-8 lg:px-14 pb-8 sm:pb-10 lg:pb-12 pt-16 sm:pt-20">
                  {homeLoading ? (
                    <div className="max-w-lg space-y-3">
                      <div className="h-4 w-28 rounded-lg bg-white/10 animate-pulse" />
                      <div className="h-9 w-3/4 rounded-xl bg-white/10 animate-pulse" />
                      <div className="h-11 w-40 rounded-full bg-white/10 animate-pulse" />
                    </div>
                  ) : homeError ? (
                    <div className="max-w-lg space-y-3">
                      <h1 className="text-2xl sm:text-3xl font-bold text-white">{siteSettings.siteName}</h1>
                      <p className="text-zinc-200 text-sm">{homeError}</p>
                      <button
                        type="button"
                        onClick={fetchHome}
                        className="tv-focusable btn-crimson-primary px-6 py-2.5 rounded-full bg-gradient-to-l from-[#E50914] to-[#B0000B] text-white font-bold text-sm cursor-pointer"
                      >
                        إعادة التحميل
                      </button>
                    </div>
                  ) : (
                    currentHero && (
                      <div
                        key={currentHero.id}
                        className="flex flex-col items-start max-w-2xl space-y-2.5 sm:space-y-3.5 animate-view-enter"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs font-bold text-red-200">
                          <span className="inline-block w-2 h-2 rounded-full bg-[#FF1E2D] shadow-[0_0_8px_#FF1E2D]" />
                          <span>
                            {currentHero.pickReason === 'latest'
                              ? 'أحدث الحلقات اليوم'
                              : 'الأكثر مشاهدة على ايلين'}
                          </span>
                          <span aria-hidden="true" className="text-white/40">
                            ·
                          </span>
                          <span className="text-zinc-200">
                            {currentHero.type === 'movie'
                              ? 'فيلم مترجم'
                              : currentHero.type === 'series'
                                ? 'مسلسل تركي'
                                : currentHero.episodeNumber
                                  ? `الحلقة ${currentHero.episodeNumber}`
                                  : 'حلقة جديدة'}
                          </span>
                        </div>

                        <h1
                          className="text-2xl sm:text-4xl lg:text-5xl font-bold text-white leading-[1.16] tracking-tight drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)]"
                          style={{textWrap: 'balance'}}
                        >
                          {currentHero.title}
                        </h1>

                        {currentHero.description && (
                          <p className="hidden sm:block text-xs sm:text-sm text-zinc-200/90 line-clamp-2 max-w-xl leading-relaxed">
                            {currentHero.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={() => handleOpenMedia(currentHero)}
                            className="tv-focusable btn-crimson-primary inline-flex items-center gap-2 min-h-[40px] sm:min-h-[46px] px-5 sm:px-7 py-2 rounded-full bg-gradient-to-l from-[#FF1E2D] to-[#B8000B] border border-red-300/45 text-white font-bold text-xs sm:text-sm lg:text-base shadow-[0_10px_28px_-6px_rgba(255,30,45,0.78)] cursor-pointer"
                          >
                            <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
                            <span>مشاهدة الآن</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleFavorite(currentHero)}
                            aria-label="حفظ في المفضلة"
                            className="tv-focusable inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[46px] px-3.5 sm:px-4 py-2 rounded-full bg-black/55 hover:bg-black/75 border border-white/20 text-white font-semibold text-xs sm:text-sm backdrop-blur-md cursor-pointer transition-all active:scale-95"
                          >
                            <Bookmark
                              className={`w-4 h-4 ${
                                favorites.some((f) => f.url === currentHero.url)
                                  ? 'fill-[#FF1E2D] text-[#FF1E2D]'
                                  : ''
                              }`}
                            />
                            <span className="hidden sm:inline">
                              {favorites.some((f) => f.url === currentHero.url)
                                ? 'في المفضلة'
                                : 'حفظ'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>

                {/* Centered Carousel Pagination Dots (Matches Reference Screenshots) */}
                {featured.length > 1 && (
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 sm:gap-2">
                    {featured.slice(0, 7).map((item, idx) => {
                      const active = idx === heroIdx;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectHeroIndex(idx)}
                          aria-label={`عرض ${item.title}`}
                          className={`rounded-full transition-all duration-300 cursor-pointer ${
                            active
                              ? 'w-6 sm:w-7 h-2 bg-[#FF1E2D] shadow-[0_0_10px_#FF1E2D]'
                              : 'w-2 h-2 bg-white/55 hover:bg-white'
                          }`}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* 3 Glowing Crimson Quick-Access Category Tiles — Full Unclipped Labels on All Screen Sizes */}
            <section className="px-3 sm:px-6 lg:px-8 max-w-[1880px] mx-auto">
              <div className="grid grid-cols-3 gap-2 sm:gap-3.5 lg:gap-5">
                {[
                  {
                    key: 'latest',
                    title: 'أحدث الحلقات',
                    subtitle: 'تُحدّث يومياً',
                    icon: Clapperboard,
                    onClick: () =>
                      navigateTo({
                        kind: 'catalog',
                        category: 'latest',
                        title: 'أحدث الحلقات',
                        page: 1,
                      }),
                  },
                  {
                    key: 'series',
                    title: 'المسلسلات',
                    subtitle: 'تركية وموسمية',
                    icon: Tv,
                    onClick: () =>
                      navigateTo({
                        kind: 'catalog',
                        category: 'series',
                        title: 'جميع المسلسلات',
                        page: 1,
                      }),
                  },
                  {
                    key: 'movies',
                    title: 'الأفلام',
                    subtitle: 'مترجمة HD',
                    icon: Film,
                    onClick: () =>
                      navigateTo({
                        kind: 'catalog',
                        category: 'movies',
                        title: 'الأفلام المترجمة',
                        page: 1,
                      }),
                  },
                ].map((tile) => {
                  const Icon = tile.icon;
                  return (
                    <button
                      key={tile.key}
                      type="button"
                      onClick={tile.onClick}
                      className="tv-focusable tile-crimson group rounded-2xl px-2 py-3 sm:px-4 sm:py-4 lg:px-5 lg:py-5 flex flex-col lg:flex-row items-center justify-center lg:justify-between gap-2 lg:gap-4 text-center lg:text-right cursor-pointer"
                    >
                      <div className="flex flex-col lg:flex-row items-center gap-1.5 sm:gap-2.5 lg:gap-3.5 w-full lg:w-auto">
                        <div className="w-10 h-10 sm:w-12 sm:h-12 lg:w-14 lg:h-14 rounded-2xl bg-black/38 border border-white/15 flex items-center justify-center text-white shadow-[0_6px_18px_rgba(0,0,0,0.45)] group-hover:scale-105 transition-transform shrink-0">
                          <Icon className="w-5 h-5 sm:w-6 sm:h-6 lg:w-7 lg:h-7 drop-shadow-[0_0_8px_rgba(255,255,255,0.4)]" />
                        </div>
                        <div className="w-full lg:w-auto">
                          <p className="text-[12px] sm:text-sm md:text-[15px] lg:text-lg font-extrabold text-white leading-tight whitespace-normal">
                            {tile.title}
                          </p>
                          <p className="hidden sm:block text-[11px] lg:text-xs text-red-100/85 leading-snug mt-0.5 whitespace-normal">
                            {tile.subtitle}
                          </p>
                        </div>
                      </div>
                      <ChevronLeft className="hidden lg:block w-5 h-5 text-white/75 group-hover:text-white group-hover:-translate-x-1 transition-all shrink-0" />
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Continue Watching (Crimson-styled Resume Cards) */}
            {watchHistory.length > 0 && (
              <RevealSection immediate className="space-y-3.5 sm:space-y-4">
                <div className="flex items-center justify-between px-4 sm:px-6 lg:px-8 max-w-[1880px] mx-auto">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-6 sm:h-7 w-[3px] rounded-full bg-gradient-to-b from-[#FF2A38] to-[#99000A] shadow-[0_0_10px_rgba(255,30,45,0.8)]"
                    />
                    <h2 className="text-base sm:text-xl lg:text-2xl font-bold text-white">
                      متابعة المشاهدة
                    </h2>
                  </div>
                </div>
                <div className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 lg:px-8 pb-2 snap-x snap-proximity max-w-[1880px] mx-auto">
                  {watchHistory.slice(0, 10).map((item) => {
                    const pct =
                      item.durationSeconds > 0
                        ? Math.min(100, (item.progressSeconds / item.durationSeconds) * 100)
                        : 0;
                    return (
                      <button
                        key={item.url}
                        type="button"
                        onClick={() =>
                          navigateTo({
                            kind: 'watch',
                            url: item.url,
                            fallbackItem: {
                              id: item.url,
                              title: item.title,
                              url: item.url,
                              poster: item.poster,
                              type: item.type,
                            },
                          })
                        }
                        className="tv-focusable animate-card-drop group w-60 sm:w-68 shrink-0 rounded-2xl bg-[#100709] border border-red-500/24 overflow-hidden text-right hover:border-[#FF1E2D]/80 hover:shadow-[0_14px_30px_-12px_rgba(229,9,20,0.52)] active:scale-[0.97] transition-all cursor-pointer"
                      >
                        <div className="relative aspect-video bg-[#180A0D]">
                          {item.poster && (
                            <img
                              src={item.poster}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover opacity-82 group-hover:scale-105 transition-transform duration-300"
                            />
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#050304]/92 via-black/25 to-transparent" />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-11 h-11 rounded-full bg-gradient-to-tr from-[#B8000B] to-[#FF2434] text-white flex items-center justify-center shadow-[0_0_20px_rgba(255,30,45,0.68)] border border-white/25">
                              <Play className="w-5 h-5 fill-current mr-[-2px]" />
                            </div>
                          </div>
                          {pct > 0 && (
                            <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                              <div
                                className="h-full bg-gradient-to-l from-[#FF2A38] to-[#99000A]"
                                style={{width: `${pct}%`}}
                              />
                            </div>
                          )}
                        </div>
                        <div className="p-3">
                          <p className="text-sm font-bold text-white line-clamp-1 group-hover:text-red-300">
                            {item.title}
                          </p>
                          <p className="text-xs text-zinc-400 mt-0.5">اضغط لاستكمال المشاهدة</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </RevealSection>
            )}

            {/* Favorites Row if any */}
            {favorites.length > 0 && (
              <CarouselRow
                title="المفضلة"
                subtitle="الأفلام والمسلسلات التي قمت بحفظها"
                icon={<Heart className="w-5 h-5 fill-red-500 text-red-500" />}
                items={favorites}
                onSelect={handleOpenMedia}
                onViewAll={() => navigateTo({kind: 'favorites'})}
              />
            )}

            {/* Download App Section (Right after Favorites — matching site Obsidian & Crimson design) */}
            <RevealSection className="px-4 sm:px-6 lg:px-8 max-w-[1880px] mx-auto">
              <div className="relative overflow-hidden rounded-3xl bg-gradient-to-l from-[#1C070B] via-[#110608] to-[#0B0406] border border-red-500/30 shadow-[0_20px_54px_-24px_rgba(229,9,20,0.55)] p-5 sm:p-7 flex flex-col sm:flex-row items-center justify-between gap-5">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-16 -right-16 w-56 h-56 rounded-full bg-red-600/20 blur-3xl"
                />
                <div className="relative z-10 flex flex-col sm:flex-row items-center gap-4 sm:gap-5 text-center sm:text-right">
                  <a
                    href={
                      /^https?:\/\//i.test((siteSettings.appDownloadUrl || '').trim())
                        ? (siteSettings.appDownloadUrl || '').trim()
                        : DEFAULT_APP_DOWNLOAD_URL
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="تحميل تطبيق ايلين"
                    className="tv-focusable group relative shrink-0 rounded-[1.5rem] p-1 bg-gradient-to-br from-[#FF2A38] via-[#7A0008] to-[#FF1E2D]/70 shadow-[0_14px_34px_-8px_rgba(229,9,20,0.75)] transition-transform duration-200 hover:scale-105 active:scale-95 overflow-hidden"
                  >
                    <img
                      src={siteSettings.logoUrl || EILIN_LOGO_URL}
                      alt={siteSettings.siteName || 'ايلين'}
                      className="w-20 h-20 sm:w-24 sm:h-24 aspect-square rounded-[1.2rem] object-cover block"
                      referrerPolicy="no-referrer"
                    />
                    <span className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                      <Download className="w-7 h-7 text-white opacity-0 group-hover:opacity-100 drop-shadow-lg transition-opacity" />
                    </span>
                  </a>
                  <div className="space-y-1.5">
                    <h2 className="text-lg sm:text-2xl font-extrabold text-white flex items-center justify-center sm:justify-start gap-2">
                      <Download className="w-5 h-5 text-[#FF2A38]" />
                      <span>تحميل تطبيق {siteSettings.siteName || 'ايلين'}</span>
                    </h2>
                    <p className="text-xs sm:text-sm text-zinc-300 max-w-xl leading-relaxed">
                      اضغط على أيقونة {siteSettings.siteName || 'ايلين'} لفتح صفحة التحميل المباشرة والاستمتاع بكامل المسلسلات والأفلام مع تحديث تلقائي دائم.
                    </p>
                  </div>
                </div>
                <div className="relative z-10 flex flex-wrap items-center justify-center gap-2.5 shrink-0">
                  <a
                    href={
                      /^https?:\/\//i.test((siteSettings.appDownloadUrl || '').trim())
                        ? (siteSettings.appDownloadUrl || '').trim()
                        : DEFAULT_APP_DOWNLOAD_URL
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tv-focusable btn-crimson-primary inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 rounded-full bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white font-bold text-sm shadow-[0_10px_28px_-6px_rgba(229,9,20,0.75)]"
                  >
                    <Download className="w-4 h-4" />
                    <span>صفحة التحميل</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => navigateTo({kind: 'download'})}
                    className="tv-focusable btn-cinema-glass inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-zinc-200 font-semibold text-xs sm:text-sm cursor-pointer"
                  >
                    <span>التفاصيل</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </RevealSection>

            {/* Main Live Catalog Carousels */}
            {homeLoading ? (
              <div className="px-4 sm:px-6 lg:px-8 max-w-[1880px] mx-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
                {Array.from({length: 12}).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] rounded-2xl bg-[#110709] border border-red-500/15 overflow-hidden relative"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-red-500/[0.08] to-transparent animate-shimmer" />
                  </div>
                ))}
              </div>
            ) : (
              homeData && (
                <>
                  <CarouselRow
                    immediate
                    title="أحدث الحلقات"
                    icon={<Clapperboard className="w-5 h-5" />}
                    items={homeData.latestEpisodes}
                    onSelect={handleOpenMedia}
                    watchedSet={watchedUrlSet}
                    onViewAll={() =>
                      navigateTo({
                        kind: 'catalog',
                        category: 'latest',
                        title: 'أحدث الحلقات',
                        page: 1,
                      })
                    }
                  />

                  <CarouselRow
                    title="أحدث المسلسلات"
                    icon={<Tv className="w-5 h-5" />}
                    items={homeData.allSeries}
                    onSelect={handleOpenMedia}
                    onViewAll={() =>
                      navigateTo({
                        kind: 'catalog',
                        category: 'series',
                        title: 'جميع المسلسلات',
                        page: 1,
                      })
                    }
                  />

                  <CarouselRow
                    title="أحدث الأفلام"
                    icon={<Film className="w-5 h-5" />}
                    items={homeData.movies}
                    onSelect={handleOpenMedia}
                    onViewAll={() =>
                      navigateTo({
                        kind: 'catalog',
                        category: 'movies',
                        title: 'الأفلام المترجمة',
                        page: 1,
                      })
                    }
                  />

                  <CarouselRow
                    title="مسلسلات كاملة"
                    icon={<Layers className="w-5 h-5" />}
                    items={homeData.completedSeries}
                    onSelect={handleOpenMedia}
                    onViewAll={() =>
                      navigateTo({
                        kind: 'catalog',
                        category: 'archive',
                        title: 'مسلسلات كاملة',
                        page: 1,
                      })
                    }
                  />

                  {(homeData.customSections || []).map((section) => (
                    <CarouselRow
                      key={section.id}
                      title={section.title}
                      subtitle={
                        section.subtitle ||
                        (section.sourceName ? `مستورد من ${section.sourceName}` : undefined)
                      }
                      items={section.items}
                      onSelect={handleOpenMedia}
                    />
                  ))}
                </>
              )
            )}
          </div>
        )}

        {/* FAVORITES VIEW */}
        {view.kind === 'favorites' && (
          <div
            key="view-favorites"
            className="animate-view-enter max-w-[1880px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6"
          >
            <div className="flex items-center justify-between gap-4 border-b border-red-500/20 pb-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="رجوع"
                  className="tv-focusable min-w-[42px] min-h-[42px] rounded-xl bg-[#130709] border border-red-500/30 flex items-center justify-center text-white hover:border-red-400 cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
                    <Heart className="w-6 h-6 text-[#FF1E2D] fill-[#FF1E2D]" />
                    <span>المفضلة</span>
                  </h1>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-0.5 font-mono-nums">
                    {favorites.length} عمل محفوظ
                  </p>
                </div>
              </div>
            </div>

            {favorites.length === 0 ? (
              <div className="py-20 text-center space-y-4 rounded-3xl bg-[#0D0507] border border-red-500/18">
                <Heart className="w-12 h-12 text-red-500/50 mx-auto" />
                <p className="text-base font-semibold text-zinc-200">
                  قائمتك المفضلة فارغة حالياً
                </p>
                <p className="text-xs sm:text-sm text-zinc-400">
                  اضغط على زر الحفظ في أي مسلسل أو فيلم لإضافته هنا ومزامنته مع حسابك.
                </p>
                <button
                  type="button"
                  onClick={() => navigateTo({kind: 'home'})}
                  className="tv-focusable btn-crimson-primary inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-gradient-to-l from-[#E50914] to-[#B0000B] text-white font-bold text-sm cursor-pointer"
                >
                  تصفح الرئيسية
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
                {favorites.map((item, idx) => (
                  <MediaCard
                    key={item.url}
                    item={item}
                    onSelect={handleOpenMedia}
                    index={idx}
                    isWatched={watchedUrlSet.has(item.url)}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* DOWNLOAD APP VIEW */}
        {view.kind === 'download' && (
          <div
            key="view-download"
            className="animate-view-enter max-w-[1880px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 space-y-6"
          >
            <div className="flex items-center justify-between gap-4 border-b border-red-500/20 pb-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="رجوع"
                  className="tv-focusable min-w-[42px] min-h-[42px] rounded-xl bg-[#130709] border border-red-500/30 flex items-center justify-center text-white hover:border-red-400 cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white flex items-center gap-2.5">
                    <Download className="w-6 h-6 text-[#FF1E2D]" />
                    <span>تحميل تطبيق {siteSettings.siteName || 'ايلين'}</span>
                  </h1>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
                    النسخة الرسمية لأجهزة أندرويد والأجهزة اللوحية والتلفزيون الذكي
                  </p>
                </div>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-[#1A060A] via-[#0F0507] to-[#080304] border border-red-500/30 shadow-[0_24px_70px_-20px_rgba(229,9,20,0.5)] p-7 sm:p-12 text-center space-y-6">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[min(90vw,540px)] h-56 rounded-full bg-red-600/22 blur-3xl"
              />

              {/* Clickable Official Site Icon linking directly to BetaDrop download page */}
              <div className="relative z-10 flex flex-col items-center gap-4">
                <a
                  href={
                    /^https?:\/\//i.test((siteSettings.appDownloadUrl || '').trim())
                      ? (siteSettings.appDownloadUrl || '').trim()
                      : DEFAULT_APP_DOWNLOAD_URL
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="اضغط على أيقونة ايلين لفتح صفحة تحميل التطبيق"
                  className="tv-focusable group relative rounded-[2rem] sm:rounded-[2.4rem] p-1.5 bg-gradient-to-br from-[#FF3040] via-[#7A0008] to-[#FF1E2D]/70 shadow-[0_22px_60px_-10px_rgba(229,9,20,0.8)] transition-all duration-300 hover:scale-105 active:scale-95 overflow-hidden"
                >
                  <img
                    src={siteSettings.logoUrl || EILIN_LOGO_URL}
                    alt={siteSettings.siteName || 'ايلين'}
                    className="w-36 h-36 sm:w-44 sm:h-44 aspect-square rounded-[1.65rem] sm:rounded-[2rem] object-cover block"
                    referrerPolicy="no-referrer"
                  />
                  <span className="absolute inset-0 bg-black/0 group-hover:bg-black/35 transition-colors flex flex-col items-center justify-center gap-1.5">
                    <Download className="w-10 h-10 text-white opacity-0 group-hover:opacity-100 drop-shadow-xl transition-opacity" />
                    <span className="text-xs font-extrabold text-white opacity-0 group-hover:opacity-100 transition-opacity">
                      اضغط للتحميل
                    </span>
                  </span>
                </a>

                <div className="space-y-2 max-w-xl">
                  <h2 className="text-xl sm:text-3xl font-extrabold text-white">
                    اضغط على الأيقونة للتحميل المباشر
                  </h2>
                  <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                    ينقلك النقر على أيقونة {siteSettings.siteName || 'ايلين'} مباشرة إلى صفحة تنزيل التطبيق الرسمية، مع نفس المكتبة والمشغل والتحديث التلقائي لكل الحلقات والأفلام الجديدة.
                  </p>
                </div>

                <a
                  href={
                    /^https?:\/\//i.test((siteSettings.appDownloadUrl || '').trim())
                      ? (siteSettings.appDownloadUrl || '').trim()
                      : DEFAULT_APP_DOWNLOAD_URL
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tv-focusable btn-crimson-primary inline-flex items-center gap-2.5 min-h-[48px] px-8 py-3 rounded-full bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white font-extrabold text-sm sm:text-base shadow-[0_14px_36px_-8px_rgba(229,9,20,0.8)]"
                >
                  <Download className="w-5 h-5" />
                  <span>فتح صفحة التحميل الآن</span>
                  <ExternalLink className="w-4 h-4 opacity-85" />
                </a>
              </div>

              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 max-w-4xl mx-auto pt-4">
                {[
                  {
                    icon: Smartphone,
                    title: 'متوافق مع جميع الأجهزة',
                    desc: 'هواتف أندرويد والأجهزة اللوحية وشاشات التلفزيون الذكية.',
                  },
                  {
                    icon: RefreshCw,
                    title: 'تحديث تلقائي مستمر',
                    desc: 'كل حلقة أو فيلم يضاف للمنصة يظهر تلقائياً داخل التطبيق.',
                  },
                  {
                    icon: Play,
                    title: 'مشاهدة سريعة وجودة عالية',
                    desc: 'نفس مشغل ايلين الاحترافي بدعم متعدد السيرفرات والدقات.',
                  },
                ].map((feat) => {
                  const FeatIcon = feat.icon;
                  return (
                    <div
                      key={feat.title}
                      className="rounded-2xl bg-[#0D0507]/90 border border-red-500/20 p-4 sm:p-5 text-center space-y-2"
                    >
                      <div className="w-11 h-11 mx-auto rounded-xl bg-red-600/20 border border-red-500/35 flex items-center justify-center text-[#FF2A38]">
                        <FeatIcon className="w-5 h-5" />
                      </div>
                      <h3 className="text-sm font-bold text-white">{feat.title}</h3>
                      <p className="text-xs text-zinc-400 leading-relaxed">{feat.desc}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* CATALOG GRID VIEW */}
        {view.kind === 'catalog' && (
          <div
            key={`catalog-${view.category}-${view.page}`}
            className="animate-view-enter max-w-[1840px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 pt-8 space-y-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="رجوع"
                  className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl bg-[#10121B] border border-white/10 flex items-center justify-center text-zinc-200 hover:text-white active:scale-95 transition-all cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white">{view.title}</h1>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-1 font-mono-nums">
                    الصفحة {view.page}
                  </p>
                </div>
              </div>
            </div>

            {catalogLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3.5 sm:gap-5">
                {Array.from({length: 18}).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] rounded-2xl bg-[#10121B] border border-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            ) : catalogItems.length === 0 ? (
              <div className="py-20 text-center space-y-5">
                <p className="text-zinc-400 text-base">لا توجد عناصر إضافية في هذه الصفحة.</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {view.page > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setView({...view, page: Math.max(1, view.page - 1)});
                        window.scrollTo({top: 0, behavior: 'smooth'});
                      }}
                      className="tv-focusable inline-flex items-center gap-1.5 min-h-[46px] px-5 py-2.5 rounded-xl bg-[#10121B] border border-white/10 text-sm font-medium text-white cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>الصفحة السابقة</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setView({...view, page: 1});
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="tv-focusable min-h-[46px] px-5 py-2.5 rounded-xl bg-amber-500 text-black font-bold text-sm cursor-pointer"
                  >
                    العودة للصفحة الأولى
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3.5 sm:gap-5">
                  {catalogItems.map((item, idx) => (
                    <MediaCard key={item.id} item={item} onSelect={handleOpenMedia} index={idx} />
                  ))}
                </div>

                {/* Bottom Pagination Bar for easy browsing after scrolling */}
                <div className="pt-8 pb-4 border-t border-white/[0.06] flex flex-wrap items-center justify-center gap-3 sm:gap-5">
                  <button
                    type="button"
                    disabled={view.page <= 1}
                    onClick={() => {
                      setView({...view, page: Math.max(1, view.page - 1)});
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="tv-focusable btn-cinema-glass inline-flex items-center justify-center gap-2 min-h-[48px] min-w-[128px] px-5 py-2.5 rounded-xl bg-[#10121B] border border-white/10 text-sm font-semibold text-white disabled:opacity-35 hover:border-amber-400/40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-4 h-4" />
                    <span>الصفحة السابقة</span>
                  </button>

                  <span className="text-sm text-zinc-300 font-mono-nums px-2">
                    صفحة {view.page}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setView({...view, page: view.page + 1});
                      window.scrollTo({top: 0, behavior: 'smooth'});
                    }}
                    className="tv-focusable btn-cinema-primary inline-flex items-center justify-center gap-2 min-h-[48px] min-w-[128px] px-5 py-2.5 rounded-xl bg-gradient-to-l from-rose-600/90 to-amber-500/90 text-sm font-bold text-white shadow-[0_10px_28px_-10px_rgba(244,63,94,0.55)] cursor-pointer"
                  >
                    <span>الصفحة التالية</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* SERIES DETAIL VIEW */}
        {view.kind === 'series' && (
          <div key={`series-${view.url}`} className="animate-view-enter">
            <div className="relative overflow-hidden border-b border-white/[0.06]">
              {(seriesDetail?.cover || view.fallbackItem?.poster) && (
                <div className="pointer-events-none absolute inset-0">
                  <img
                    src={seriesDetail?.cover || view.fallbackItem?.poster}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-30 blur-md scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#07080D] via-[#07080D]/80 to-[#07080D]/60" />
                </div>
              )}

              <div className="relative z-10 max-w-[1840px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 py-8 sm:py-12">
                <button
                  type="button"
                  onClick={goBack}
                  className="tv-focusable inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-black/50 backdrop-blur-md border border-white/10 text-sm font-medium text-zinc-200 hover:text-white mb-6 cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>العودة</span>
                </button>

                {seriesLoading ? (
                  <div className="space-y-4 max-w-2xl">
                    <div className="h-10 w-72 rounded-xl bg-white/10 animate-pulse" />
                    <div className="h-24 w-full rounded-xl bg-white/10 animate-pulse" />
                  </div>
                ) : (
                  seriesDetail && (
                    <div className="flex flex-col md:flex-row items-start gap-8">
                      {seriesDetail.cover && (
                        <div className="w-48 sm:w-56 aspect-[2/3] rounded-2xl overflow-hidden border border-white/10 shadow-2xl shrink-0">
                          <img
                            src={seriesDetail.cover}
                            alt={seriesDetail.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}

                      <div className="flex-1 space-y-4">
                        <h1
                          className="text-3xl sm:text-4xl font-bold text-white"
                          style={{textWrap: 'balance'}}
                        >
                          {seriesDetail.title}
                        </h1>

                        {seriesDetail.episodes.length > 0 && (
                          <p className="text-sm text-amber-300 font-medium font-mono-nums">
                            عدد الحلقات المتوفرة: {seriesDetail.episodes.length} حلقة
                          </p>
                        )}

                        {seriesDetail.story && (
                          <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-3xl">
                            {seriesDetail.story}
                          </p>
                        )}

                        {seriesDetail.cast.length > 0 && (
                          <div className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                            <span className="text-zinc-200 font-semibold ml-2">بطولة:</span>
                            <span>{seriesDetail.cast.join(' · ')}</span>
                          </div>
                        )}

                        {seriesDetail.episodes.length > 0 && (
                          <div className="pt-2 flex flex-wrap gap-3">
                            <button
                              type="button"
                              onClick={() => handleOpenMedia(seriesDetail.episodes[0])}
                              className="tv-focusable btn-cinema-primary inline-flex items-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-gradient-to-l from-rose-600 to-amber-500 text-white font-bold text-sm cursor-pointer shadow-lg"
                            >
                              <Play className="w-5 h-5 fill-current" />
                              <span>ابدأ من الحلقة الأولى</span>
                            </button>
                            {seriesDetail.episodes.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenMedia(
                                    seriesDetail.episodes[seriesDetail.episodes.length - 1],
                                  )
                                }
                                className="tv-focusable btn-cinema-glass inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 hover:border-white/20 text-white font-semibold text-sm cursor-pointer"
                              >
                                <span>أحدث حلقة</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                toggleFavorite({
                                  id: seriesDetail.url,
                                  title: seriesDetail.title,
                                  url: seriesDetail.url,
                                  poster: seriesDetail.cover,
                                  type: 'series',
                                })
                              }
                              className="tv-focusable inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white font-semibold text-sm cursor-pointer active:scale-[0.97] transition-all"
                            >
                              <Bookmark
                                className={`w-4 h-4 ${
                                  favorites.some((f) => f.url === seriesDetail.url)
                                    ? 'fill-amber-400 text-amber-400'
                                    : ''
                                }`}
                              />
                              <span>
                                {favorites.some((f) => f.url === seriesDetail.url)
                                  ? 'في قائمتي'
                                  : 'حفظ في المفضلة'}
                              </span>
                            </button>
                            {isVerifiedAdminUser(cloudUser) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const isPinned = cloudCuratedPicks.some(
                                    (c) => c.url === seriesDetail.url,
                                  );
                                  if (isPinned) {
                                    void removeCuratedPickInCloud(cloudUser!, seriesDetail.url);
                                  } else {
                                    void pinCuratedPickInCloud(cloudUser!, {
                                      id: seriesDetail.url,
                                      title: seriesDetail.title,
                                      url: seriesDetail.url,
                                      poster: seriesDetail.cover,
                                      type: 'series',
                                      badge: 'مختارات الإدارة',
                                    });
                                  }
                                }}
                                className="tv-focusable inline-flex items-center gap-2 min-h-[48px] px-4 py-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-200 font-semibold text-sm cursor-pointer transition-all"
                              >
                                <Award className="w-4 h-4 text-amber-400" />
                                <span>
                                  {cloudCuratedPicks.some((c) => c.url === seriesDetail.url)
                                    ? 'إزالة من المختارات'
                                    : 'تثبيت في المختارات'}
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>

            {seriesDetail && seriesDetail.episodes.length > 0 && (() => {
              const watchedCount = seriesDetail.episodes.filter((ep) =>
                watchedUrlSet.has(ep.url),
              ).length;
              const pct = Math.round((watchedCount / seriesDetail.episodes.length) * 100);
              return (
                <div className="max-w-[1880px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-red-500/20 pb-4">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="h-6 sm:h-7 w-[3px] rounded-full bg-gradient-to-b from-[#FF2A38] to-[#99000A] shadow-[0_0_10px_rgba(255,30,45,0.8)]"
                      />
                      <div>
                        <h2 className="text-xl sm:text-2xl font-bold text-white">جميع الحلقات</h2>
                        <p className="text-xs sm:text-sm text-zinc-400">
                          اضغط على زر «تمت المشاهدة» في أي حلقة لتمييز تقدمك وحفظه تلقائياً
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 min-w-[200px]">
                      <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-l from-emerald-400 to-emerald-600 transition-all duration-300"
                          style={{width: `${pct}%`}}
                        />
                      </div>
                      <span className="text-xs sm:text-sm font-bold text-emerald-300 font-mono-nums whitespace-nowrap">
                        {watchedCount} / {seriesDetail.episodes.length} مشاهدة
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3 sm:gap-4">
                    {seriesDetail.episodes.map((ep, idx) => (
                      <MediaCard
                        key={ep.id}
                        item={ep}
                        onSelect={handleOpenMedia}
                        index={idx}
                        isWatched={watchedUrlSet.has(ep.url)}
                        onToggleWatched={(clicked) =>
                          toggleEpisodeWatched(clicked, seriesDetail.url)
                        }
                      />
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* WATCH / UNIFIED PLAYER VIEW */}
        {view.kind === 'watch' && (
          <div className="animate-view-enter max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 pt-6 sm:pt-8 space-y-8">
            {/* Top Context Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="العودة"
                  className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl bg-[#10121B] border border-white/10 flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <div>
                  <h1 className="text-lg sm:text-2xl font-bold text-white">
                    {watchDetail?.title || view.fallbackItem?.title || 'جاري التحميل...'}
                  </h1>
                  {watchDetail?.seriesTitle && watchDetail?.seriesUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        navigateTo({kind: 'series', url: watchDetail.seriesUrl!})
                      }
                      className="text-xs sm:text-sm text-amber-300 hover:underline mt-0.5 cursor-pointer"
                    >
                      عرض جميع حلقات {watchDetail.seriesTitle}
                    </button>
                  )}
                </div>
              </div>

              {watchDetail && (watchDetail.prevEpisode || watchDetail.nextEpisode) && (
                <div className="flex flex-wrap items-center gap-2">
                  {watchDetail.prevEpisode && (
                    <button
                      type="button"
                      onClick={() => handleOpenMedia(watchDetail.prevEpisode!)}
                      className="tv-focusable btn-cinema-glass min-h-[44px] px-4 py-2 rounded-xl bg-[#10121B] border border-white/10 hover:border-white/25 text-xs sm:text-sm font-medium text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      الحلقة السابقة
                    </button>
                  )}
                  {watchDetail.nextEpisode && (
                    <button
                      type="button"
                      onClick={() => handleOpenMedia(watchDetail.nextEpisode!)}
                      className="tv-focusable btn-cinema-primary min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-l from-rose-600 to-amber-500 text-xs sm:text-sm font-bold text-white cursor-pointer whitespace-nowrap"
                    >
                      الحلقة التالية
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Unified Single Player Area (Stays Mounted Across Episode Switches to Keep Fullscreen!) */}
            {watchError ? (
              <div className="w-full aspect-video rounded-2xl bg-[#10121B] border border-rose-500/30 flex flex-col items-center justify-center p-6 text-center gap-4">
                <p className="text-base sm:text-lg font-semibold text-white">{watchError}</p>
                <button
                  type="button"
                  onClick={() => setView({...view})}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 text-black font-bold text-sm cursor-pointer"
                >
                  إعادة المحاولة
                </button>
              </div>
            ) : (
              <>
                <CinemaPlayer
                  episodeUrl={watchDetail?.url || view.url}
                  title={watchDetail?.title || view.fallbackItem?.title || ''}
                  poster={watchDetail?.poster || view.fallbackItem?.poster || ''}
                  servers={watchDetail?.servers || []}
                  initialTime={savedProgressForWatch}
                  externalLoading={watchLoading || !watchDetail}
                  hasNextEpisode={Boolean(watchDetail?.nextEpisode)}
                  nextEpisodeTitle={watchDetail?.nextEpisode?.title}
                  autoPlayNext={siteSettings.autoPlayNextEpisode}
                  showWatermark={siteSettings.showPlayerWatermark}
                  watermarkPosition={siteSettings.watermarkPosition}
                  logoUrl={siteSettings.logoUrl || EILIN_LOGO_URL}
                  logoEffectId={siteSettings.playerLogoEffect}
                  logoSpeed={siteSettings.playerLogoSpeed}
                  logoSize={siteSettings.playerLogoSize}
                  logoOpacity={siteSettings.playerLogoOpacity}
                  logoFrame={siteSettings.playerLogoFrame}
                  logoText={siteSettings.logoText}
                  onNextEpisode={() => {
                    if (watchDetail?.nextEpisode) handleOpenMedia(watchDetail.nextEpisode);
                  }}
                  onRefreshServers={async () => {
                    if (!watchDetail?.url) return;
                    try {
                      const res = await fetch(
                        `/api/watch?url=${encodeURIComponent(watchDetail.url)}&refresh=1`,
                      );
                      if (res.ok) {
                        const fresh: WatchDetail = await res.json();
                        setWatchDetail(fresh);
                      }
                    } catch {
                      // Keep current streams if background check fails
                    }
                  }}
                  onProgress={handlePlayerProgress}
                />

                {watchDetail && (
                  <>

                  {/* Story & Cast Details */}
                  {(watchDetail.story || watchDetail.cast.length > 0) && (
                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.06] p-5 sm:p-6 space-y-3">
                      <h2 className="text-base sm:text-lg font-bold text-white">القصة والتفاصيل</h2>
                      {watchDetail.story && (
                        <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                          {watchDetail.story}
                        </p>
                      )}
                      {watchDetail.cast.length > 0 && (
                        <p className="text-xs sm:text-sm text-zinc-400">
                          <span className="text-zinc-200 font-semibold ml-2">طاقم العمل:</span>
                          {watchDetail.cast.join(' · ')}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Full Episode Switcher Grid with Watched Indicators */}
                  {watchDetail.episodes.length > 0 && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg sm:text-xl font-bold text-white">
                          حلقات المسلسل ({watchDetail.episodes.length})
                        </h2>
                        <button
                          type="button"
                          onClick={() =>
                            toggleEpisodeWatched(
                              {
                                id: watchDetail.url,
                                title: watchDetail.title,
                                url: watchDetail.url,
                                poster: watchDetail.poster,
                                type: watchDetail.type,
                                episodeNumber: watchDetail.episodeNumber,
                              },
                              watchDetail.seriesUrl,
                            )
                          }
                          className={`tv-focusable inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm font-bold border transition-all cursor-pointer active:scale-95 ${
                            watchedUrlSet.has(watchDetail.url)
                              ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200'
                              : 'bg-[#17090D] border-red-500/35 text-zinc-200 hover:border-red-400 hover:text-white'
                          }`}
                        >
                          <Check className="w-4 h-4" />
                          <span>
                            {watchedUrlSet.has(watchDetail.url)
                              ? 'تمت مشاهدة هذه الحلقة'
                              : 'تحديد هذه الحلقة كمشاهدة'}
                          </span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
                        {watchDetail.episodes.map((ep, idx) => {
                          const isCurrent = ep.url === watchDetail.url;
                          const isEpWatched = watchedUrlSet.has(ep.url);
                          return (
                            <button
                              key={ep.id}
                              type="button"
                              onClick={() => handleOpenMedia(ep)}
                              style={{animationDelay: `${Math.min(idx * 24, 240)}ms`}}
                              className={`tv-focusable animate-card-drop min-h-[52px] px-4 py-3 rounded-xl border text-right transition-all duration-200 active:scale-[0.97] cursor-pointer flex items-center justify-between gap-2 ${
                                isCurrent
                                  ? 'nav-crimson-active text-white font-bold'
                                  : isEpWatched
                                    ? 'bg-[#0C1410] border-emerald-500/40 text-emerald-200 hover:border-emerald-400'
                                    : 'bg-[#110709] border-red-500/20 text-zinc-200 hover:text-white hover:border-red-400/60 hover:-translate-y-0.5'
                              }`}
                            >
                              <span className="text-xs sm:text-sm line-clamp-1">
                                {ep.episodeNumber ? `الحلقة ${ep.episodeNumber}` : ep.title}
                              </span>
                              {isEpWatched ? (
                                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                              ) : (
                                <Play
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isCurrent ? 'text-white fill-current' : 'text-red-400'
                                  }`}
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* Clean view boundary */}

      </main>

      {/* Clean Minimal Footer with Crisp 4K Transparent Logo */}
      <footer className="md:mr-[92px] xl:mr-0 border-t border-red-500/18 bg-[#050304] py-7 px-4 sm:px-6 lg:px-8 mb-[calc(4rem+env(safe-area-inset-bottom))] md:mb-0">
        <div className="max-w-[1880px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-zinc-400">
          <button
            type="button"
            onClick={() => navigateTo({kind: 'home'})}
            aria-label="العودة إلى الرئيسية"
            className="tv-focusable rounded-xl p-1 transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <img
                src={siteSettings.logoUrl || EILIN_LOGO_URL}
                alt="ايلين"
                loading="lazy"
                decoding="sync"
                className="w-10 h-10 aspect-square rounded-xl object-cover ring-1 ring-red-500/45 shadow-[0_6px_18px_rgba(229,9,20,0.45)]"
                referrerPolicy="no-referrer"
              />
              <span className="text-base font-extrabold text-white">{siteSettings.siteName}</span>
            </div>
          </button>
          <p className="text-xs text-zinc-500 font-mono-nums">{siteSettings.siteName} © 2027</p>
        </div>
      </footer>

      {/* Smooth Floating Scroll-to-Top Action */}
      {scrollProgress > 0.12 && (
        <button
          type="button"
          onClick={() => window.scrollTo({top: 0, behavior: 'smooth'})}
          aria-label="العودة إلى الأعلى"
          className="tv-focusable animate-view-enter fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 md:bottom-6 md:left-6 z-30 w-11 h-11 rounded-full bg-[#16070A]/92 backdrop-blur-xl border border-red-500/45 text-red-300 hover:text-white hover:bg-red-600/30 shadow-[0_12px_30px_-8px_rgba(0,0,0,0.9)] flex items-center justify-center transition-all duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}

      {/* Mobile 6-Tab Glowing Crimson Bottom Bar */}
      <nav
        aria-label="التنقل السريع"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(4rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-[#070304]/96 backdrop-blur-xl border-t border-red-500/30 grid grid-cols-6 items-stretch"
      >
        {[
          {
            key: 'home',
            label: 'الرئيسية',
            icon: Home,
            active: view.kind === 'home',
            onClick: () => navigateTo({kind: 'home'}),
          },
          {
            key: 'latest',
            label: 'الحلقات',
            icon: Clapperboard,
            active: view.kind === 'catalog' && view.category === 'latest',
            onClick: () =>
              navigateTo({kind: 'catalog', category: 'latest', title: 'أحدث الحلقات', page: 1}),
          },
          {
            key: 'series',
            label: 'المسلسلات',
            icon: Tv,
            active: view.kind === 'catalog' && view.category === 'series',
            onClick: () =>
              navigateTo({kind: 'catalog', category: 'series', title: 'جميع المسلسلات', page: 1}),
          },
          {
            key: 'movies',
            label: 'الأفلام',
            icon: Film,
            active: view.kind === 'catalog' && view.category === 'movies',
            onClick: () =>
              navigateTo({kind: 'catalog', category: 'movies', title: 'الأفلام المترجمة', page: 1}),
          },
          {
            key: 'favorites',
            label: 'المفضلة',
            icon: Heart,
            active: view.kind === 'favorites',
            onClick: () => navigateTo({kind: 'favorites'}),
          },
          {
            key: 'download',
            label: 'التطبيق',
            icon: Download,
            active: view.kind === 'download',
            onClick: () => navigateTo({kind: 'download'}),
          },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={tab.onClick}
              className={`tv-focusable relative flex flex-col items-center justify-center gap-0.5 px-0.5 transition-all duration-200 active:scale-95 cursor-pointer ${
                tab.active
                  ? 'text-white bg-gradient-to-t from-[#6E0007]/85 via-[#B8000B]/45 to-transparent'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              {tab.active && (
                <span className="absolute top-0 inset-x-0 h-[2.5px] bg-[#FF1E2D] shadow-[0_0_12px_#FF1E2D]" />
              )}
              <Icon className={`w-5 h-5 ${tab.active ? 'text-[#FF2A38] drop-shadow-[0_0_8px_rgba(255,30,45,0.8)]' : ''}`} />
              <span className="text-[10px] sm:text-[11px] font-bold truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Command Search Overlay */}
      {searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="البحث في المكتبة"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xl flex flex-col pt-[max(2.5rem,env(safe-area-inset-top))] sm:pt-16 px-4 animate-view-enter"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
        >
          <div className="w-full max-w-5xl mx-auto rounded-3xl bg-[#100608] border border-red-500/35 shadow-[0_24px_60px_rgba(0,0,0,0.92)] overflow-hidden flex flex-col max-h-[82dvh]">
            <div className="flex items-center gap-3 px-5 py-4 border-b border-red-500/18">
              <Search className="w-5 h-5 text-red-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث عن اسم المسلسل أو الفيلم..."
                className="tv-focusable flex-1 bg-transparent text-white placeholder-zinc-500 text-base sm:text-lg focus:outline-none rounded-lg px-1"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="إغلاق البحث"
                className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {!searchQuery.trim() ? (
                <p className="text-sm text-zinc-400 text-center py-12">
                  اكتب اسم المسلسل أو الفيلم للبحث المباشر في المكتبة...
                </p>
              ) : searching ? (
                <div className="flex items-center justify-center py-14 gap-3 text-zinc-300">
                  <div className="w-6 h-6 rounded-full border-2 border-amber-400/20 border-t-amber-400 animate-spin" />
                  <span className="text-sm">جاري البحث...</span>
                </div>
              ) : searchResults.length === 0 ? (
                <p className="text-sm text-zinc-400 text-center py-12">
                  لم يتم العثور على نتائج مطابقة لـ «{searchQuery}»
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {searchResults.map((item, idx) => (
                    <MediaCard key={item.id} item={item} onSelect={handleOpenMedia} index={idx} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
