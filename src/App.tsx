import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {
  ArrowRight,
  ArrowUp,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Cloud,
  Film,
  Home,
  LogIn,
  LogOut,
  Play,
  Search,
  Sparkles,
  Tv,
  User as UserIcon,
  X,
} from 'lucide-react';
import type {
  HomeCatalog,
  MediaItem,
  SeriesDetail,
  SiteSettings,
  WatchDetail,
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
  subscribeCuratedPicks,
  subscribeUserFavorites,
  subscribeUserHistory,
  syncGuestDataToCloud,
  toggleFavoriteInCloud,
} from './lib/cloudStore.ts';

type ViewState =
  | {kind: 'home'}
  | {kind: 'catalog'; category: 'latest' | 'series' | 'movies' | 'archive'; title: string; page: number}
  | {kind: 'series'; url: string; fallbackItem?: MediaItem}
  | {kind: 'watch'; url: string; fallbackItem?: MediaItem};

const HISTORY_STORAGE_KEY = 'eilin_watch_history_v1';
const FAVORITES_STORAGE_KEY = 'eilin_favorites_v1';

const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'ايلين سينما',
  tagline: 'منصة الدراما والأفلام التركية',
  introEnabled: true,
  introDurationMs: 2600,
  introSubtitle: 'عالم الدراما والأفلام التركية',
  heroRotateMs: 7000,
  autoPlayNextEpisode: true,
  showPlayerWatermark: true,
  watermarkPosition: 'top-right',
  syncIntervalMinutes: 2,
  disabledServers: [],
  serverOrder: [],
  externalAppBanner: 'متصل بمنصة ايلين عبر API v2 الموحد',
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
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [introDone, setIntroDone] = useState<boolean>(() => isEileenAdminPath() || Boolean(getEmbedTargetFromQuery()));
  const [view, setView] = useState<ViewState>(() => {
    const target = getEmbedTargetFromQuery();
    return target ? {kind: 'watch', url: target} : {kind: 'home'};
  });
  const [historyStack, setHistoryStack] = useState<ViewState[]>([]);

  // Data states
  const [homeData, setHomeData] = useState<HomeCatalog | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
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

  // Local fallback persistence + Firestore real-time cloud sync
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>(() =>
    loadStoredJson<WatchHistoryItem[]>(HISTORY_STORAGE_KEY, []),
  );
  const [favorites, setFavorites] = useState<MediaItem[]>(() =>
    loadStoredJson<MediaItem[]>(FAVORITES_STORAGE_KEY, []),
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

  const fetchHome = useCallback(async () => {
    setHomeLoading(true);
    setHomeError(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch('/api/home');
        if (!res.ok) throw new Error('تعذر تحميل الصفحة الرئيسية');
        const data: HomeCatalog = await res.json();
        setHomeData(data);
        setHomeError(null);
        setHomeLoading(false);
        return;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    }
    setHomeError('حدث خطأ مؤقت أثناء جلب البيانات، يرجى إعادة المحاولة.');
    setHomeLoading(false);
  }, []);

  const silentRefreshHome = useCallback(async () => {
    try {
      const res = await fetch('/api/home');
      if (res.ok) {
        const data: HomeCatalog = await res.json();
        setHomeData(data);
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
        setSiteSettings(data.settings);
        if (!data.settings.introEnabled) {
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
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [silentRefreshHome, fetchSiteConfig, isAdminRoute, siteSettings.syncIntervalMinutes]);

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
    return () => unsubCurated();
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

    return () => {
      active = false;
      unsubFav();
      unsubHist();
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
    <div className="min-h-dvh bg-[#07080D] text-[#F4F5F8] flex flex-col">
      {/* Classic Cinematic 4K Turkish Drama + Cutout Logo Splash */}
      {!introDone && siteSettings.introEnabled && (
        <CinematicIntro
          backdropPoster={currentHero?.widePoster || currentHero?.poster}
          durationMs={siteSettings.introDurationMs}
          subtitle={siteSettings.introSubtitle}
          onComplete={() => setIntroDone(true)}
        />
      )}

      {/* Scroll-Linked Top Cinema Progress Beam */}
      <div className="fixed top-0 left-0 right-0 z-50 h-[2px] bg-transparent pointer-events-none">
        <div
          className="h-full bg-gradient-to-l from-amber-400 via-orange-500 to-rose-500 origin-right transition-transform duration-75"
          style={{transform: `scaleX(${scrollProgress})`}}
        />
      </div>

      {/* Top Bar (Strict 3-Zone Contract: Brand — 4-5 concise links — 1 Primary Action) */}
      <header className="sticky top-0 z-40 pt-[env(safe-area-inset-top)] bg-[#07080D]/85 backdrop-blur-xl border-b border-white/[0.06]">
        <div className="max-w-[1840px] mx-auto h-14 sm:h-16 2xl:h-[4.75rem] px-4 sm:px-6 lg:px-10 2xl:px-14 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Crisp 4K Transparent Cutout Brand Logo */}
          <button
            type="button"
            onClick={() => navigateTo({kind: 'home'})}
            aria-label="الرئيسية - ايلين"
            className="tv-focusable flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer rounded-xl py-1 px-1 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98]"
          >
            <img
              src="/assets/eilin-logo-cutout.png"
              alt="ايلين"
              loading="eager"
              decoding="sync"
              className="h-9 sm:h-10 2xl:h-12 w-auto object-contain drop-shadow-[0_4px_14px_rgba(244,63,94,0.35)]"
              referrerPolicy="no-referrer"
            />
          </button>

          {/* Zone 2: Concise Single-Line Navigation Links (Tablet, Desktop & TV) */}
          <nav className="hidden md:flex items-center md:gap-4 lg:gap-7 2xl:gap-9 text-xs lg:text-sm 2xl:text-base font-medium text-zinc-300">
            <button
              type="button"
              onClick={() => navigateTo({kind: 'home'})}
              className={`tv-focusable py-1.5 whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.97] cursor-pointer border-b-2 ${
                view.kind === 'home'
                  ? 'text-white border-amber-400'
                  : 'border-transparent hover:text-white'
              }`}
            >
              الرئيسية
            </button>
            <button
              type="button"
              onClick={() =>
                navigateTo({kind: 'catalog', category: 'latest', title: 'أحدث الحلقات', page: 1})
              }
              className={`tv-focusable py-1.5 whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.97] cursor-pointer border-b-2 ${
                view.kind === 'catalog' && view.category === 'latest'
                  ? 'text-white border-amber-400'
                  : 'border-transparent hover:text-white'
              }`}
            >
              أحدث الحلقات
            </button>
            <button
              type="button"
              onClick={() =>
                navigateTo({kind: 'catalog', category: 'series', title: 'جميع المسلسلات', page: 1})
              }
              className={`tv-focusable py-1.5 whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.97] cursor-pointer border-b-2 ${
                view.kind === 'catalog' && view.category === 'series'
                  ? 'text-white border-amber-400'
                  : 'border-transparent hover:text-white'
              }`}
            >
              المسلسلات
            </button>
            <button
              type="button"
              onClick={() =>
                navigateTo({kind: 'catalog', category: 'movies', title: 'الأفلام المترجمة', page: 1})
              }
              className={`tv-focusable py-1.5 whitespace-nowrap shrink-0 transition-all duration-200 active:scale-[0.97] cursor-pointer border-b-2 ${
                view.kind === 'catalog' && view.category === 'movies'
                  ? 'text-white border-amber-400'
                  : 'border-transparent hover:text-white'
              }`}
            >
              الأفلام
            </button>
          </nav>

          {/* Zone 3: Search & Cloud Account Action */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="tv-focusable inline-flex items-center gap-2 min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl bg-[#161925] hover:bg-[#1E2233] active:scale-[0.97] border border-white/10 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer"
            >
              <Search className="w-4 h-4 text-amber-400" />
              <span className="hidden sm:inline">بحث</span>
            </button>

            {authReady && (
              <div className="relative">
                {cloudUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setAccountMenuOpen((o) => !o)}
                      aria-label="حسابي والمزامنة السحابية"
                      className="tv-focusable inline-flex items-center gap-2 min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#161925] hover:bg-[#1E2233] border border-amber-400/25 text-xs sm:text-sm font-semibold text-white whitespace-nowrap shrink-0 transition-all cursor-pointer"
                    >
                      {cloudUser.photoURL ? (
                        <img
                          src={cloudUser.photoURL}
                          alt={cloudUser.displayName || 'الحساب'}
                          referrerPolicy="no-referrer"
                          className="w-6 h-6 rounded-full object-cover border border-amber-400/50"
                        />
                      ) : (
                        <span className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center">
                          <UserIcon className="w-3.5 h-3.5" />
                        </span>
                      )}
                      <span className="hidden sm:inline max-w-[96px] truncate">
                        {(cloudUser.displayName || 'حسابي').split(' ')[0]}
                      </span>
                    </button>

                    {accountMenuOpen && (
                      <div className="absolute left-0 mt-2 w-60 rounded-2xl bg-[#111420] border border-white/12 shadow-2xl p-3 space-y-2.5 z-50 animate-view-enter">
                        <div className="pb-2 border-b border-white/[0.08] space-y-0.5">
                          <p className="text-sm font-bold text-white truncate">
                            {cloudUser.displayName || 'عضو ايلين'}
                          </p>
                          <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
                            <Cloud className="w-3 h-3 shrink-0" />
                            <span>المفضلة وسجل المشاهدة محفوظة في حسابك</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleSignOut}
                          className="tv-focusable w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 text-xs font-semibold text-zinc-200 hover:text-rose-200 transition-colors cursor-pointer"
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
                    className="tv-focusable inline-flex items-center gap-2 min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl bg-gradient-to-l from-amber-500/20 to-rose-500/20 hover:from-amber-500/30 hover:to-rose-500/30 border border-amber-400/30 text-xs sm:text-sm font-semibold text-amber-200 whitespace-nowrap shrink-0 transition-all cursor-pointer disabled:opacity-60"
                  >
                    <LogIn className="w-4 h-4 text-amber-400" />
                    <span>{authBusy ? 'جاري الدخول...' : 'تسجيل الدخول'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="flex-1 pb-24 md:pb-16">
        {/* HOME VIEW */}
        {view.kind === 'home' && (
          <div key="view-home" className="animate-view-enter space-y-12 sm:space-y-16">
            {/* Hero Spotlight with Scroll Parallax */}
            <section className="relative min-h-[66vh] sm:min-h-[74vh] lg:min-h-[80vh] flex items-end overflow-hidden border-b border-white/[0.06]">
              {(currentHero?.widePoster || currentHero?.poster) && (
                <div
                  className="pointer-events-none absolute inset-0 will-change-transform transition-opacity duration-700"
                  style={{transform: `translate3d(0, ${parallaxY}px, 0) scale(1.06)`}}
                >
                  <img
                    key={currentHero.widePoster || currentHero.poster}
                    src={currentHero.widePoster || currentHero.poster}
                    alt={currentHero.title}
                    loading="eager"
                    decoding="sync"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-[50%_22%] animate-hero-kenburns"
                  />
                </div>
              )}

              {/* Measured Multi-Directional Contrast Scrim */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07080D] via-[#07080D]/68 to-[#07080D]/28" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-l from-[#07080D]/92 via-[#07080D]/42 to-transparent" />

              <div className="relative z-10 w-full max-w-[1840px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 pb-8 sm:pb-12 pt-20 sm:pt-24">
                {homeLoading ? (
                  <div className="max-w-2xl space-y-4">
                    <div className="h-5 w-36 rounded-lg bg-white/10 animate-pulse" />
                    <div className="h-12 w-3/4 rounded-xl bg-white/10 animate-pulse" />
                    <div className="h-12 w-48 rounded-xl bg-white/10 animate-pulse" />
                  </div>
                ) : homeError ? (
                  <div className="max-w-xl space-y-4">
                    <h1 className="text-3xl sm:text-4xl font-bold text-white">ايلين سينما</h1>
                    <p className="text-zinc-300 text-base">{homeError}</p>
                    <button
                      type="button"
                      onClick={fetchHome}
                      className="tv-focusable px-6 py-3 rounded-xl bg-gradient-to-l from-rose-500 to-amber-500 text-white font-bold text-sm cursor-pointer"
                    >
                      إعادة التحميل
                    </button>
                  </div>
                ) : (
                  currentHero && (
                    <div className="space-y-8">
                      <div
                        key={currentHero.id}
                        className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-8 animate-view-enter"
                      >
                        <div className="max-w-2xl space-y-4">
                          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-amber-300/95">
                            <span>
                              {currentHero.pickReason === 'latest'
                                ? 'أحدث الحلقات اليوم'
                                : 'مختارة اليوم'}
                            </span>
                            <span aria-hidden="true" className="text-zinc-500">
                              ·
                            </span>
                            <span className="text-zinc-300">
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
                            className="text-3xl sm:text-5xl lg:text-[3.25rem] 2xl:text-[3.75rem] font-bold text-white leading-[1.18] tracking-tight"
                            style={{textWrap: 'balance'}}
                          >
                            {currentHero.title}
                          </h1>

                          <div className="flex flex-wrap items-center gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() => handleOpenMedia(currentHero)}
                              className="tv-focusable btn-cinema-primary inline-flex items-center gap-2.5 min-h-[48px] px-7 py-3 rounded-xl bg-gradient-to-l from-rose-600 via-rose-500 to-amber-500 text-white font-bold text-sm sm:text-base shadow-[0_14px_34px_-10px_rgba(244,63,94,0.65)] cursor-pointer"
                            >
                              <Play className="w-5 h-5 fill-current" />
                              <span>مشاهدة الآن</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleFavorite(currentHero)}
                              className="tv-focusable btn-cinema-glass inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 hover:border-white/20 text-white font-semibold text-sm cursor-pointer"
                            >
                              <Bookmark
                                className={`w-4 h-4 ${
                                  favorites.some((f) => f.url === currentHero.url)
                                    ? 'fill-amber-400 text-amber-400'
                                    : ''
                                }`}
                              />
                              <span>
                                {favorites.some((f) => f.url === currentHero.url)
                                  ? 'في قائمتي'
                                  : 'حفظ للمشاهدة'}
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* Razor-Sharp 2:3 Portrait Poster Frame on Large & 4K/8K Screens */}
                        {currentHero.poster && (
                          <button
                            type="button"
                            onClick={() => handleOpenMedia(currentHero)}
                            aria-label={`مشاهدة ${currentHero.title}`}
                            className="tv-focusable animate-poster-settle hidden lg:block w-48 xl:w-56 2xl:w-64 aspect-[2/3] rounded-2xl overflow-hidden border border-white/15 shadow-[0_28px_70px_-15px_rgba(0,0,0,0.92)] shrink-0 group cursor-pointer transition-transform duration-300 hover:scale-[1.03] active:scale-[0.98]"
                          >
                            <img
                              src={currentHero.poster}
                              alt={currentHero.title}
                              loading="eager"
                              decoding="sync"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                            />
                          </button>
                        )}
                      </div>

                      {/* المختارات — Curated Daily Rotating & Latest Showcase */}
                      {featured.length > 0 && (
                        <div className="space-y-4 pt-5 border-t border-white/[0.08]">
                          <div className="flex items-center justify-between gap-4">
                            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                              <span className="h-5 w-1 rounded-full bg-gradient-to-b from-amber-400 to-rose-500" />
                              <h2 className="text-base sm:text-xl font-bold text-white tracking-tight">
                                المختارات
                              </h2>
                              <span aria-hidden="true" className="hidden sm:inline text-zinc-600">
                                ·
                              </span>
                              <p className="hidden sm:block text-xs sm:text-sm text-zinc-400">
                                تتجدد يومياً بأحدث الحلقات وأبرز الأعمال
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs sm:text-sm text-zinc-400 font-mono-nums ml-1">
                                {String(heroIdx + 1).padStart(2, '0')} /{' '}
                                {String(featured.length).padStart(2, '0')}
                              </span>
                              {featured.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    aria-label="المختار السابق"
                                    onClick={() => selectHeroIndex(heroIdx - 1)}
                                    className="tv-focusable min-w-[38px] min-h-[38px] rounded-xl bg-[#0D101A]/90 hover:bg-[#171B2B] border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition-all cursor-pointer"
                                  >
                                    <ChevronRight className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="المختار التالي"
                                    onClick={() => selectHeroIndex(heroIdx + 1)}
                                    className="tv-focusable min-w-[38px] min-h-[38px] rounded-xl bg-[#0D101A]/90 hover:bg-[#171B2B] border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white active:scale-95 transition-all cursor-pointer"
                                  >
                                    <ChevronLeft className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          <div
                            ref={picksStripRef}
                            className="flex items-stretch gap-3.5 overflow-x-auto no-scrollbar snap-x snap-proximity pb-1"
                          >
                            {featured.map((item, idx) => {
                              const isActive = idx === heroIdx;
                              const kindText =
                                item.pickReason === 'latest'
                                  ? 'أحدث حلقة'
                                  : item.type === 'movie'
                                    ? 'فيلم'
                                    : item.type === 'series'
                                      ? 'مسلسل'
                                      : 'مختارة';
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => {
                                    if (isActive) {
                                      handleOpenMedia(item);
                                    } else {
                                      selectHeroIndex(idx);
                                    }
                                  }}
                                  onMouseEnter={() => setHeroIdx(idx)}
                                  className={`tv-focusable group relative flex items-center gap-3.5 w-[16.5rem] sm:w-[19rem] 2xl:w-[21rem] p-2.5 rounded-2xl border text-right shrink-0 snap-start overflow-hidden transition-all duration-300 active:scale-[0.98] cursor-pointer ${
                                    isActive
                                      ? 'bg-[#141826]/95 border-amber-400/70 shadow-[0_18px_36px_-14px_rgba(251,146,60,0.4)] -translate-y-0.5'
                                      : 'bg-[#0B0E18]/80 backdrop-blur-md border-white/10 opacity-80 hover:opacity-100 hover:border-white/25 hover:-translate-y-0.5'
                                  }`}
                                >
                                  {isActive && item.poster && (
                                    <img
                                      src={item.poster}
                                      alt=""
                                      aria-hidden="true"
                                      referrerPolicy="no-referrer"
                                      className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-15 blur-xl scale-125"
                                    />
                                  )}

                                  <div className="relative w-16 sm:w-[4.5rem] aspect-[2/3] rounded-xl overflow-hidden bg-[#161925] border border-white/10 shrink-0 shadow-md">
                                    {item.poster && (
                                      <img
                                        src={item.poster}
                                        alt={item.title}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                                      />
                                    )}
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                                    <div
                                      className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${
                                        isActive
                                          ? 'opacity-100'
                                          : 'opacity-0 group-hover:opacity-100'
                                      }`}
                                    >
                                      <div className="w-8 h-8 rounded-full bg-black/70 backdrop-blur-sm border border-white/20 flex items-center justify-center text-amber-300">
                                        <Play className="w-3.5 h-3.5 fill-current mr-[-1px]" />
                                      </div>
                                    </div>
                                  </div>

                                  <div className="relative min-w-0 flex-1 flex flex-col justify-between self-stretch py-0.5">
                                    <div className="flex items-center gap-1.5 text-[11px] font-medium">
                                      <span
                                        className={`font-mono-nums font-bold ${
                                          isActive ? 'text-amber-300' : 'text-zinc-500'
                                        }`}
                                      >
                                        {String(idx + 1).padStart(2, '0')}
                                      </span>
                                      <span aria-hidden="true" className="text-zinc-600">
                                        ·
                                      </span>
                                      <span
                                        className={`truncate ${
                                          item.pickReason === 'latest'
                                            ? 'text-rose-300'
                                            : isActive
                                              ? 'text-amber-200'
                                              : 'text-zinc-400'
                                        }`}
                                      >
                                        {kindText}
                                      </span>
                                    </div>

                                    <p
                                      className={`text-xs sm:text-sm font-bold line-clamp-2 leading-snug transition-colors ${
                                        isActive
                                          ? 'text-white'
                                          : 'text-zinc-200 group-hover:text-white'
                                      }`}
                                    >
                                      {item.title}
                                    </p>

                                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                                      <span
                                        className={
                                          isActive ? 'text-amber-300 font-semibold' : ''
                                        }
                                      >
                                        {isActive ? 'اضغط للمشاهدة الآن' : 'معاينة في الواجهة'}
                                      </span>
                                    </div>
                                  </div>

                                  {isActive && (
                                    <span className="pointer-events-none absolute bottom-0 inset-x-4 h-[2px] rounded-full bg-gradient-to-l from-amber-400 via-orange-500 to-rose-500" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
            </section>

            {/* Continue Watching (Local Persistence) */}
            {watchHistory.length > 0 && (
              <RevealSection immediate className="space-y-4">
                <div className="flex items-center justify-between px-4 sm:px-6 lg:px-10 2xl:px-14 max-w-[1840px] mx-auto">
                  <div>
                    <h2 className="text-xl sm:text-2xl 2xl:text-[1.7rem] font-bold text-white">
                      متابعة المشاهدة
                    </h2>
                    <p className="text-xs sm:text-sm 2xl:text-base text-zinc-400 mt-1">
                      أكمل من اللحظة التي توقفت عندها
                    </p>
                  </div>
                </div>
                <div className="flex items-stretch gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 lg:px-10 2xl:px-14 pb-2 snap-x snap-proximity max-w-[1840px] mx-auto">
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
                        className="tv-focusable animate-card-drop group w-64 sm:w-72 shrink-0 rounded-2xl bg-[#10121B] border border-white/[0.07] overflow-hidden text-right hover:border-amber-400/45 hover:shadow-[0_14px_30px_-12px_rgba(251,146,60,0.28)] active:scale-[0.97] transition-all cursor-pointer"
                      >
                        <div className="relative aspect-video bg-[#161925]">
                          {item.poster && (
                            <img
                              src={item.poster}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
                            />
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div className="w-11 h-11 rounded-full bg-amber-500/90 text-black flex items-center justify-center shadow-lg">
                              <Play className="w-5 h-5 fill-current mr-[-2px]" />
                            </div>
                          </div>
                          {pct > 0 && (
                            <div className="absolute bottom-0 inset-x-0 h-1 bg-white/20">
                              <div
                                className="h-full bg-gradient-to-l from-amber-400 to-rose-500"
                                style={{width: `${pct}%`}}
                              />
                            </div>
                          )}
                        </div>
                        <div className="p-3">
                          <p className="text-sm font-bold text-white line-clamp-1 group-hover:text-amber-300">
                            {item.title}
                          </p>
                          <p className="text-xs text-zinc-400 mt-1">اضغط لاستكمال المشاهدة</p>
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
                title="قائمتي المحفوظة"
                subtitle="الأفلام والمسلسلات التي قمت بحفظها"
                items={favorites}
                onSelect={handleOpenMedia}
              />
            )}

            {/* Main Live Catalog Carousels */}
            {homeLoading ? (
              <div className="px-4 sm:px-6 lg:px-10 2xl:px-14 max-w-[1840px] mx-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-7 gap-3.5 sm:gap-4">
                {Array.from({length: 12}).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] rounded-2xl bg-[#10121B] border border-white/[0.05] overflow-hidden relative"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/[0.04] to-transparent animate-shimmer" />
                  </div>
                ))}
              </div>
            ) : (
              homeData && (
                <>
                  <CarouselRow
                    immediate
                    title="أحدث الحلقات المضافة"
                    subtitle="أحدث حلقات اليوم مترجمة بأعلى جودة"
                    items={homeData.latestEpisodes}
                    onSelect={handleOpenMedia}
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
                    title="الأفلام المترجمة"
                    subtitle="مكتبة مختارة من أحدث الأفلام التركية المترجمة"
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
                    title="أشهر المسلسلات"
                    subtitle="اختر المسلسل لاستعراض جميع حلقاته المرتبة"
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
                    title="مسلسلات كاملة"
                    subtitle="أعمال مكتملة الحلقات للمشاهدة المتواصلة"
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
                                <Sparkles className="w-4 h-4 text-amber-400" />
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

            {seriesDetail && seriesDetail.episodes.length > 0 && (
              <div className="max-w-[1840px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 py-10 space-y-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xl sm:text-2xl font-bold text-white">جميع الحلقات</h2>
                  <p className="text-xs sm:text-sm text-zinc-400">
                    مرتبة من الحلقة الأولى من الأعلى إلى الأسفل
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3.5 sm:gap-5">
                  {seriesDetail.episodes.map((ep, idx) => (
                    <MediaCard key={ep.id} item={ep} onSelect={handleOpenMedia} index={idx} />
                  ))}
                </div>
              </div>
            )}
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

                  {/* Full Episode Switcher Grid */}
                  {watchDetail.episodes.length > 0 && (
                    <div className="space-y-4">
                      <h2 className="text-lg sm:text-xl font-bold text-white">
                        حلقات المسلسل ({watchDetail.episodes.length})
                      </h2>
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
                        {watchDetail.episodes.map((ep, idx) => {
                          const isCurrent = ep.url === watchDetail.url;
                          return (
                            <button
                              key={ep.id}
                              type="button"
                              onClick={() => handleOpenMedia(ep)}
                              style={{animationDelay: `${Math.min(idx * 24, 240)}ms`}}
                              className={`tv-focusable animate-card-drop min-h-[52px] px-4 py-3 rounded-xl border text-right transition-all duration-200 active:scale-[0.97] cursor-pointer flex items-center justify-between gap-2 ${
                                isCurrent
                                  ? 'bg-gradient-to-l from-rose-500/20 to-amber-500/20 border-amber-400 text-white font-bold shadow-[0_10px_24px_-12px_rgba(251,146,60,0.45)]'
                                  : 'bg-[#10121B] border-white/[0.07] text-zinc-300 hover:text-white hover:border-amber-400/35 hover:-translate-y-0.5'
                              }`}
                            >
                              <span className="text-xs sm:text-sm line-clamp-1">
                                {ep.episodeNumber ? `الحلقة ${ep.episodeNumber}` : ep.title}
                              </span>
                              <Play
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isCurrent ? 'text-amber-400 fill-current' : 'text-zinc-500'
                                }`}
                              />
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
      <footer className="border-t border-white/[0.06] bg-[#07080D] py-8 px-4 sm:px-6 lg:px-10 2xl:px-14 mb-[calc(3.5rem+env(safe-area-inset-bottom))] md:mb-0">
        <div className="max-w-[1840px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs sm:text-sm text-zinc-400">
          <button
            type="button"
            onClick={() => navigateTo({kind: 'home'})}
            aria-label="العودة إلى الرئيسية"
            className="tv-focusable rounded-xl p-1 transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer"
          >
            <img
              src="/assets/eilin-logo-cutout.png"
              alt="ايلين"
              loading="lazy"
              decoding="sync"
              className="h-11 sm:h-12 2xl:h-14 w-auto object-contain drop-shadow-[0_6px_18px_rgba(244,63,94,0.35)]"
              referrerPolicy="no-referrer"
            />
          </button>
          <p className="text-xs text-zinc-500 font-mono-nums">ايلين © 2027</p>
        </div>
      </footer>

      {/* Smooth Floating Scroll-to-Top Action */}
      {scrollProgress > 0.12 && (
        <button
          type="button"
          onClick={() => window.scrollTo({top: 0, behavior: 'smooth'})}
          aria-label="العودة إلى الأعلى"
          className="tv-focusable animate-view-enter fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 md:bottom-6 md:left-6 z-30 w-11 h-11 rounded-full bg-[#141724]/90 backdrop-blur-xl border border-amber-400/35 text-amber-300 hover:text-white hover:border-amber-400 shadow-[0_12px_30px_-8px_rgba(0,0,0,0.85)] flex items-center justify-center transition-all duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}

      {/* Mobile Thumb-Zone Bottom Bar with Safe-Area Inset */}
      <nav
        aria-label="التنقل السريع"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(3.5rem+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-[#0B0D15]/95 backdrop-blur-xl border-t border-white/[0.08] grid grid-cols-4 items-center"
      >
        <button
          type="button"
          onClick={() => navigateTo({kind: 'home'})}
          className={`tv-focusable relative flex flex-col items-center justify-center h-full gap-0.5 transition-all duration-200 active:scale-95 cursor-pointer ${
            view.kind === 'home' ? 'text-amber-400' : 'text-zinc-400'
          }`}
        >
          {view.kind === 'home' && (
            <span className="absolute top-0 w-8 h-[2px] rounded-full bg-gradient-to-l from-amber-400 to-rose-500" />
          )}
          <Home className="w-5 h-5" />
          <span className="text-[11px] font-medium">الرئيسية</span>
        </button>

        <button
          type="button"
          onClick={() =>
            navigateTo({kind: 'catalog', category: 'latest', title: 'أحدث الحلقات', page: 1})
          }
          className={`tv-focusable relative flex flex-col items-center justify-center h-full gap-0.5 transition-all duration-200 active:scale-95 cursor-pointer ${
            view.kind === 'catalog' && view.category === 'latest'
              ? 'text-amber-400'
              : 'text-zinc-400'
          }`}
        >
          {view.kind === 'catalog' && view.category === 'latest' && (
            <span className="absolute top-0 w-8 h-[2px] rounded-full bg-gradient-to-l from-amber-400 to-rose-500" />
          )}
          <Clapperboard className="w-5 h-5" />
          <span className="text-[11px] font-medium">الحلقات</span>
        </button>

        <button
          type="button"
          onClick={() =>
            navigateTo({kind: 'catalog', category: 'series', title: 'جميع المسلسلات', page: 1})
          }
          className={`tv-focusable relative flex flex-col items-center justify-center h-full gap-0.5 transition-all duration-200 active:scale-95 cursor-pointer ${
            view.kind === 'catalog' && view.category === 'series'
              ? 'text-amber-400'
              : 'text-zinc-400'
          }`}
        >
          {view.kind === 'catalog' && view.category === 'series' && (
            <span className="absolute top-0 w-8 h-[2px] rounded-full bg-gradient-to-l from-amber-400 to-rose-500" />
          )}
          <Tv className="w-5 h-5" />
          <span className="text-[11px] font-medium">المسلسلات</span>
        </button>

        <button
          type="button"
          onClick={() =>
            navigateTo({kind: 'catalog', category: 'movies', title: 'الأفلام المترجمة', page: 1})
          }
          className={`tv-focusable relative flex flex-col items-center justify-center h-full gap-0.5 transition-all duration-200 active:scale-95 cursor-pointer ${
            view.kind === 'catalog' && view.category === 'movies'
              ? 'text-amber-400'
              : 'text-zinc-400'
          }`}
        >
          {view.kind === 'catalog' && view.category === 'movies' && (
            <span className="absolute top-0 w-8 h-[2px] rounded-full bg-gradient-to-l from-amber-400 to-rose-500" />
          )}
          <Film className="w-5 h-5" />
          <span className="text-[11px] font-medium">الأفلام</span>
        </button>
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
          <div className="w-full max-w-5xl mx-auto rounded-3xl bg-[#10121B] border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[82dvh]">
            <div className="flex items-center gap-3 px-5 py-4 border-b border-white/[0.07]">
              <Search className="w-5 h-5 text-amber-400 shrink-0" />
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
