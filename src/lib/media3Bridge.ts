import type {ResolvedStream, WatermarkPosition} from '../types.ts';

export const MEDIA3_VERSION = '1.11.2';

export interface Media3PlaybackPayload {
  id: string;
  title: string;
  poster: string;
  resumeSeconds: number;
  autoPlayNext: boolean;
  hasNextEpisode: boolean;
  nextEpisodeTitle?: string;
  logoUrl?: string;
  watermarkPosition?: WatermarkPosition;
  streams: Array<{
    name: string;
    label: string;
    mode: 'hls' | 'mp4' | 'iframe';
    url: string;
    quality?: string;
    isAdFree?: boolean;
    headers?: Record<string, string>;
  }>;
}

export interface Media3NativeBridge {
  isAvailable?: () => boolean;
  getVersion?: () => string;
  isTvDevice?: () => boolean;
  play: (payloadJson: string) => boolean | void;
  pause?: () => void;
  seekBy?: (deltaSeconds: number) => void;
  close?: () => void;
}

export interface Media3ProgressEventDetail {
  id?: string;
  currentTime: number;
  duration: number;
  ended?: boolean;
}

declare global {
  interface Window {
    EilinMedia3Bridge?: Media3NativeBridge;
  }
}

export function getMedia3Bridge(): Media3NativeBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.EilinMedia3Bridge;
  if (!bridge || typeof bridge.play !== 'function') return null;
  try {
    if (typeof bridge.isAvailable === 'function' && !bridge.isAvailable()) {
      return null;
    }
  } catch {
    return null;
  }
  return bridge;
}

export function isAndroidTvRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = getMedia3Bridge();
  if (bridge && typeof bridge.isTvDevice === 'function') {
    try {
      if (bridge.isTvDevice()) return true;
    } catch {
      // Ignore bridge error
    }
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /Android.*(TV|AFT|BRAVIA|SHIELD|MIBOX|GoogleTV|SmartTV|CrKey|Chromecast)|Web0S|Tizen|NetCast|Roku|Viera|Xbox/i.test(
    ua,
  );
}

export function buildMedia3Payload(params: {
  id: string;
  title: string;
  poster: string;
  resumeSeconds: number;
  autoPlayNext: boolean;
  hasNextEpisode: boolean;
  nextEpisodeTitle?: string;
  logoUrl?: string;
  watermarkPosition?: WatermarkPosition;
  streams: ResolvedStream[];
}): Media3PlaybackPayload {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const abs = (maybeRel?: string): string => {
    if (!maybeRel) return '';
    if (maybeRel.startsWith('http://') || maybeRel.startsWith('https://')) return maybeRel;
    if (maybeRel.startsWith('/')) return `${origin}${maybeRel}`;
    return `${origin}/${maybeRel}`;
  };

  return {
    id: params.id,
    title: params.title,
    poster: abs(params.poster),
    resumeSeconds: Math.max(0, Math.floor(params.resumeSeconds || 0)),
    autoPlayNext: params.autoPlayNext,
    hasNextEpisode: params.hasNextEpisode,
    nextEpisodeTitle: params.nextEpisodeTitle,
    logoUrl: abs(params.logoUrl),
    watermarkPosition: params.watermarkPosition || 'top-right',
    streams: params.streams
      .filter((s) => s.mode !== 'unavailable')
      .map((s) => {
        const directUrl =
          s.mode === 'hls'
            ? (s.preferProxy && s.proxyUrl ? abs(s.proxyUrl) : abs(s.url)) || abs(s.proxyUrl)
            : s.mode === 'mp4'
              ? abs(s.url) || abs(s.proxyUrl)
              : abs(s.embedUrl || s.url);
        return {
          name: s.name,
          label: s.label || s.name,
          mode: s.mode as 'hls' | 'mp4' | 'iframe',
          url: directUrl,
          quality: s.quality || (s.mode === 'hls' ? 'Multi-HD HLS' : 'HD'),
          isAdFree: s.isAdFree ?? true,
          headers:
            s.mode === 'hls' || s.mode === 'mp4'
              ? {
                  'User-Agent':
                    'Mozilla/5.0 (Linux; Android 14; TV) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
                  Referer: `${origin}/`,
                }
              : undefined,
        };
      })
      .filter((s) => Boolean(s.url)),
  };
}

export function launchNativeMedia3Player(payload: Media3PlaybackPayload): boolean {
  const bridge = getMedia3Bridge();
  if (!bridge) return false;
  try {
    const result = bridge.play(JSON.stringify(payload));
    return result !== false;
  } catch {
    return false;
  }
}
