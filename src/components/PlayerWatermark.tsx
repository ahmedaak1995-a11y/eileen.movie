import {useEffect, useState, type CSSProperties} from 'react';
import type {
  LogoTextConfig,
  PlayerLogoFrame,
  PlayerLogoSize,
  WatermarkPosition,
} from '../types.ts';
import {EILIN_LOGO_FALLBACK, EILIN_LOGO_URL} from '../lib/branding.ts';
import {buildLogoImgAnimStyle, getPlayerLogoEffect} from '../lib/playerEffects.ts';

interface PlayerWatermarkProps {
  visible?: boolean;
  logoUrl?: string;
  position?: WatermarkPosition;
  effectId?: string;
  speed?: number;
  size?: PlayerLogoSize;
  opacity?: number;
  frame?: PlayerLogoFrame;
  logoText?: LogoTextConfig;
  previewMode?: boolean;
  insideVideoFrame?: boolean;
  frameWidth?: number;
}

const SIZE_CLASSES: Record<PlayerLogoSize, string> = {
  sm: 'w-[clamp(28px,5.2vw,44px)]',
  md: 'w-[clamp(36px,6.5vw,58px)]',
  lg: 'w-[clamp(44px,8vw,74px)]',
  xl: 'w-[clamp(52px,9.5vw,92px)]',
};

const PREVIEW_SIZE_CLASSES: Record<PlayerLogoSize, string> = {
  sm: 'w-11',
  md: 'w-14',
  lg: 'w-16',
  xl: 'w-20',
};

const FRAME_SIZE_CONFIG: Record<PlayerLogoSize, {ratio: number; min: number; max: number}> = {
  sm: {ratio: 0.068, min: 26, max: 46},
  md: {ratio: 0.086, min: 32, max: 60},
  lg: {ratio: 0.105, min: 38, max: 76},
  xl: {ratio: 0.126, min: 44, max: 92},
};

function computeFrameLogoWidth(size: PlayerLogoSize, frameWidth?: number): number | undefined {
  if (!frameWidth || !Number.isFinite(frameWidth) || frameWidth <= 0) return undefined;
  const cfg = FRAME_SIZE_CONFIG[size] || FRAME_SIZE_CONFIG.md;
  return Math.round(Math.max(cfg.min, Math.min(cfg.max, frameWidth * cfg.ratio)));
}

const POSITION_CLASSES: Record<WatermarkPosition, string> = {
  'top-right':
    'top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] sm:top-[max(1rem,env(safe-area-inset-top))] sm:right-[max(1rem,env(safe-area-inset-right))]',
  'top-left':
    'top-[max(0.75rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))] sm:top-[max(1rem,env(safe-area-inset-top))] sm:left-[max(1rem,env(safe-area-inset-left))]',
  'bottom-right':
    'bottom-[max(4.4rem,env(safe-area-inset-bottom))] right-[max(0.75rem,env(safe-area-inset-right))] sm:bottom-[max(4.8rem,env(safe-area-inset-bottom))] sm:right-[max(1rem,env(safe-area-inset-right))]',
  'bottom-left':
    'bottom-[max(4.4rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] sm:bottom-[max(4.8rem,env(safe-area-inset-bottom))] sm:left-[max(1rem,env(safe-area-inset-left))]',
};

// Strictly pinned to the actual rendered video picture edges (never floats into empty letterbox/pillarbox bars)
const VIDEO_FRAME_POSITION_CLASSES: Record<WatermarkPosition, string> = {
  'top-right': 'top-[clamp(8px,3.2%,22px)] right-[clamp(8px,2.4%,24px)]',
  'top-left': 'top-[clamp(8px,3.2%,22px)] left-[clamp(8px,2.4%,24px)]',
  'bottom-right': 'bottom-[clamp(48px,11%,68px)] right-[clamp(8px,2.4%,24px)]',
  'bottom-left': 'bottom-[clamp(48px,11%,68px)] left-[clamp(8px,2.4%,24px)]',
};

const FRAME_CLASSES: Record<PlayerLogoFrame, string> = {
  none: 'p-0 bg-transparent border-0 shadow-none rounded-xl',
  rounded: 'p-0.5 rounded-xl bg-black/35 border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.65)]',
  circle: 'p-0.5 rounded-full bg-black/35 border border-white/20 shadow-[0_8px_24px_rgba(0,0,0,0.65)]',
  glass: 'p-1 rounded-2xl bg-black/45 backdrop-blur-md border border-white/20 shadow-[0_10px_28px_rgba(0,0,0,0.75)]',
  crimson:
    'p-0.5 rounded-2xl bg-gradient-to-br from-[#FF2A38] via-[#7A0008] to-[#FF1E2D]/70 shadow-[0_0_22px_rgba(229,9,20,0.65)]',
};

const IMG_ROUND_CLASSES: Record<PlayerLogoFrame, string> = {
  none: 'rounded-xl',
  rounded: 'rounded-[10px]',
  circle: 'rounded-full',
  glass: 'rounded-xl',
  crimson: 'rounded-[14px]',
};

const TEXT_SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'text-[10px] sm:text-xs',
  md: 'text-xs sm:text-sm',
  lg: 'text-sm sm:text-base',
};

const TEXT_BG_CLASSES: Record<'glass' | 'crimson' | 'transparent', string> = {
  glass: 'bg-black/68 backdrop-blur-md border border-white/18 shadow-xl',
  crimson:
    'bg-gradient-to-l from-[#99000A]/92 via-[#E50914]/88 to-[#660006]/92 border border-red-400/50 shadow-[0_6px_22px_rgba(229,9,20,0.55)]',
  transparent: 'bg-transparent border-0 shadow-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)]',
};

export function PlayerWatermark({
  visible = true,
  logoUrl = EILIN_LOGO_URL,
  position = 'top-right',
  effectId = 'glow-crimson-pulse',
  speed = 1,
  size = 'md',
  opacity = 0.95,
  frame = 'rounded',
  logoText,
  previewMode = false,
  insideVideoFrame = false,
  frameWidth,
}: PlayerWatermarkProps) {
  const [resolvedSrc, setResolvedSrc] = useState(logoUrl || EILIN_LOGO_URL);
  const [textOpen, setTextOpen] = useState(false);

  useEffect(() => {
    setResolvedSrc(logoUrl || EILIN_LOGO_URL);
  }, [logoUrl]);

  const textEnabled = Boolean(logoText?.enabled && logoText.text?.trim());
  const displayMode = logoText?.displayMode || 'repeat';
  const durationMs = Math.max(2000, Math.min(30000, (logoText?.durationSeconds || 5) * 1000));
  const intervalMs = Math.max(
    durationMs + 1500,
    Math.min(120000, (logoText?.intervalSeconds || 12) * 1000),
  );

  // Cycle visibility of the behind-logo emerging text
  useEffect(() => {
    if (!textEnabled) {
      setTextOpen(false);
      return;
    }
    if (displayMode === 'permanent') {
      setTextOpen(true);
      return;
    }

    let showTimer: number | null = null;
    let hideTimer: number | null = null;
    let loopTimer: number | null = null;

    const triggerCycle = () => {
      setTextOpen(true);
      hideTimer = window.setTimeout(() => {
        setTextOpen(false);
      }, durationMs);
    };

    showTimer = window.setTimeout(triggerCycle, previewMode ? 250 : 900);
    if (displayMode === 'repeat') {
      loopTimer = window.setInterval(triggerCycle, intervalMs);
    }

    return () => {
      if (showTimer) window.clearTimeout(showTimer);
      if (hideTimer) window.clearTimeout(hideTimer);
      if (loopTimer) window.clearInterval(loopTimer);
    };
  }, [textEnabled, displayMode, durationMs, intervalMs, logoText?.text, logoText?.effect, previewMode]);

  if (!visible) return null;

  const fx = getPlayerLogoEffect(effectId);
  const imgAnimStyle = buildLogoImgAnimStyle(fx, speed);
  const safeOpacity = Math.max(0.25, Math.min(1, Number.isFinite(opacity) ? opacity : 0.95));
  const computedPxWidth = insideVideoFrame ? computeFrameLogoWidth(size, frameWidth) : undefined;

  const textPos = logoText?.position || 'left';
  const textEffect = logoText?.effect || 'slide-left';
  const textGlow =
    logoText?.glowColor && /^#[0-9a-fA-F]{3,8}$/.test(logoText.glowColor.trim())
      ? logoText.glowColor.trim()
      : '#FF1E2D';
  const textSpeed = Math.max(0.4, Math.min(2.5, Number(logoText?.animationSpeed ?? 1)));
  const transitionMs = Math.round(650 / textSpeed);
  const weightClass =
    logoText?.fontWeight === 'black'
      ? 'font-black'
      : logoText?.fontWeight === 'semibold'
        ? 'font-semibold'
        : 'font-bold';
  const spacingClass =
    logoText?.letterSpacing === 'wider'
      ? 'tracking-widest'
      : logoText?.letterSpacing === 'wide'
        ? 'tracking-wide'
        : 'tracking-normal';
  const borderClass =
    logoText?.borderStyle === 'none'
      ? 'border-0'
      : logoText?.borderStyle === 'gold'
        ? 'border border-[#F5D393]/75'
        : logoText?.borderStyle === 'crimson'
          ? 'border border-red-400/65'
          : 'border border-white/18';

  // Position text container physically anchored right behind the logo
  const isVerticalText = textPos === 'top' || textPos === 'bottom';
  const wrapperDirClass =
    textPos === 'right'
      ? 'flex-row-reverse'
      : textPos === 'top'
        ? 'flex-col-reverse'
        : textPos === 'bottom'
          ? 'flex-col'
          : 'flex-row';

  const getClosedTransform = (): string => {
    switch (textEffect) {
      case 'slide-right':
        return 'translate3d(-110%, 0, 0)';
      case 'unfold-horizontal':
      case 'split-curtain':
        return 'scaleX(0)';
      case 'blur-emerge':
      case 'glass-shimmer':
        return 'translate3d(18%, 0, 0) scale(0.92)';
      case 'rise-up':
      case 'ember-rise':
        return 'translate3d(0, 75%, 0)';
      case 'drop-down':
        return 'translate3d(0, -75%, 0)';
      case 'zoom-reveal':
      case 'stamp-pop':
        return 'scale(0.35)';
      case 'cinema-fade':
        return 'translate3d(0, 0, 0)';
      default:
        return textPos === 'right'
          ? 'translate3d(-110%, 0, 0)'
          : textPos === 'bottom'
            ? 'translate3d(0, -100%, 0)'
            : textPos === 'top'
              ? 'translate3d(0, 100%, 0)'
              : 'translate3d(110%, 0, 0)';
    }
  };

  const textPanelStyle: CSSProperties = {
    color: logoText?.textColor || '#FFFFFF',
    opacity: textOpen ? 1 : 0,
    transform: textOpen ? 'translate3d(0, 0, 0) scale(1)' : getClosedTransform(),
    filter: textOpen ? 'blur(0px)' : textEffect === 'blur-emerge' ? 'blur(8px)' : 'none',
    transformOrigin:
      textEffect === 'split-curtain'
        ? 'center center'
        : textPos === 'right'
          ? 'left center'
          : textPos === 'top'
            ? 'bottom center'
            : textPos === 'bottom'
              ? 'top center'
              : 'right center',
    boxShadow:
      logoText?.bgStyle === 'transparent' ? undefined : `0 6px 22px -4px ${textGlow}99`,
    transition: `transform ${transitionMs}ms cubic-bezier(0.16, 1, 0.3, 1), opacity ${Math.round(500 / textSpeed)}ms ease, filter ${Math.round(500 / textSpeed)}ms ease`,
    ['--wm-glow' as string]: textGlow,
  };

  const textExtraAnimClass =
    !textOpen
      ? ''
      : textEffect === 'typewriter'
        ? 'wm-text-typewriter'
        : textEffect === 'letter-spread'
          ? 'wm-text-spread'
          : textEffect === 'ember-rise'
            ? 'wm-text-ember'
            : textEffect === 'wave-float'
              ? 'wm-text-wave'
              : textEffect === 'neon-glow-pulse'
                ? 'wm-text-neon'
                : textEffect === 'stamp-pop'
                  ? 'wm-text-stamp'
                  : '';

  return (
    <div
      dir="rtl"
      aria-hidden="true"
      className={
        previewMode
          ? 'pointer-events-none select-none inline-flex items-center justify-center'
          : `pointer-events-none select-none absolute z-20 animate-player-bug ${
              insideVideoFrame ? VIDEO_FRAME_POSITION_CLASSES[position] : POSITION_CLASSES[position]
            }`
      }
      style={{opacity: safeOpacity}}
    >
      <div className={`relative flex items-center ${wrapperDirClass}`}>
        {/* LOGO ICON LAYER (z-20 so emerging text physically comes out from BEHIND it) */}
        <div
          className={`relative z-20 shrink-0 ${FRAME_CLASSES[frame]} ${
            previewMode
              ? PREVIEW_SIZE_CLASSES[size]
              : computedPxWidth
                ? ''
                : SIZE_CLASSES[size]
          } aspect-square`}
          style={computedPxWidth ? {width: `${computedPxWidth}px`, height: `${computedPxWidth}px`} : undefined}
        >
          {/* Decorative Effect Rings */}
          {fx.ring === 'pulse-ring' && (
            <span
              className="pointer-events-none absolute -inset-1.5 rounded-[inherit] border-2 wm-pulse-ring"
              style={{borderColor: fx.glowColor}}
            />
          )}
          {fx.ring === 'double-ring' && (
            <>
              <span
                className="pointer-events-none absolute -inset-1.5 rounded-[inherit] border wm-pulse-ring"
                style={{borderColor: fx.glowColor}}
              />
              <span
                className="pointer-events-none absolute -inset-3 rounded-[inherit] border wm-pulse-ring"
                style={{borderColor: fx.glowColor, animationDelay: '0.8s'}}
              />
            </>
          )}
          {fx.ring === 'radar' && (
            <span
              className="pointer-events-none absolute -inset-2 rounded-full border-2 wm-pulse-ring"
              style={{borderColor: fx.glowColor}}
            />
          )}
          {fx.ring === 'orbit-ring' && (
            <span
              className="pointer-events-none absolute -inset-1.5 rounded-full animate-player-logo-orbit"
              style={{
                background: `conic-gradient(from 0deg, transparent 0%, ${fx.glowColor} 40%, transparent 75%)`,
                WebkitMask:
                  'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px))',
                mask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px))',
              }}
            />
          )}
          {fx.ring === 'neon-border' && (
            <span
              className="pointer-events-none absolute -inset-[2px] rounded-[inherit] border"
              style={{
                borderColor: fx.glowColor,
                boxShadow: `0 0 14px ${fx.glowColor}, inset 0 0 8px ${fx.glowColor}`,
              }}
            />
          )}
          {fx.ring === 'gold-border' && (
            <span
              className="pointer-events-none absolute -inset-[2px] rounded-[inherit] border border-amber-300/90"
              style={{boxShadow: '0 0 14px rgba(245,190,65,0.65)'}}
            />
          )}
          {fx.ring === 'plasma-border' && (
            <span
              className="pointer-events-none absolute -inset-[2px] rounded-[inherit] border-2 animate-player-logo-orbit"
              style={{
                borderColor: fx.glowColor,
                borderTopColor: 'transparent',
                borderBottomColor: 'rgba(255,255,255,0.75)',
              }}
            />
          )}
          {fx.ring === 'corners' && (
            <>
              <span className="pointer-events-none absolute -top-1 -right-1 w-2.5 h-2.5 border-t-2 border-r-2 border-red-400 rounded-tr-sm" />
              <span className="pointer-events-none absolute -bottom-1 -left-1 w-2.5 h-2.5 border-b-2 border-l-2 border-red-400 rounded-bl-sm" />
            </>
          )}
          {fx.ring === 'bottom-glow' && (
            <span
              className="pointer-events-none absolute -bottom-1.5 inset-x-1 h-2 rounded-full blur-md"
              style={{background: fx.glowColor}}
            />
          )}

          {/* Clipped Aspect-Safe Icon Surface */}
          <div className={`relative w-full h-full aspect-square overflow-hidden ${IMG_ROUND_CLASSES[frame]}`}>
            <img
              src={resolvedSrc}
              alt="شعار ايلين"
              loading="eager"
              decoding="sync"
              referrerPolicy="no-referrer"
              onError={() => setResolvedSrc(EILIN_LOGO_FALLBACK)}
              style={imgAnimStyle}
              className="w-full h-full aspect-square object-cover block will-change-transform"
            />

            {/* Sheen & Laser Layers */}
            {fx.sheen === 'diagonal' && (
              <span
                className="pointer-events-none absolute inset-y-0 w-10 animate-player-logo-sheen"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.45) 50%, transparent 100%)',
                }}
              />
            )}
            {fx.sheen === 'horizontal' && (
              <span
                className="pointer-events-none absolute inset-y-0 w-8 wm-sheen-horiz"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.5) 50%, transparent 100%)',
                }}
              />
            )}
            {fx.sheen === 'vertical' && (
              <span
                className="pointer-events-none absolute inset-x-0 h-5 wm-sheen-vert"
                style={{
                  background:
                    'linear-gradient(180deg, transparent 0%, rgba(255,255,255,0.45) 50%, transparent 100%)',
                }}
              />
            )}
            {fx.sheen === 'laser-red' && (
              <span
                className="pointer-events-none absolute inset-x-0 h-[3px] bg-red-400 wm-laser-red"
                style={{boxShadow: '0 0 10px #FF1E2D, 0 0 18px #FF1E2D'}}
              />
            )}
            {fx.sheen === 'flash' && (
              <span className="pointer-events-none absolute inset-0 bg-white wm-flash-burst" />
            )}
            {fx.sheen === 'diamond' && (
              <span
                className="pointer-events-none absolute inset-0 animate-player-logo-sheen"
                style={{
                  background:
                    'radial-gradient(circle at 30% 30%, rgba(255,255,255,0.65) 0%, transparent 55%)',
                }}
              />
            )}
          </div>
        </div>

        {/* EMERGING TEXT LAYER (z-10, clipped inside edge container so it slides out from BEHIND logo) */}
        {textEnabled && logoText && (
          <div
            className={`relative z-10 overflow-hidden ${
              isVerticalText
                ? textPos === 'top'
                  ? '-mb-1.5 pb-1'
                  : '-mt-1.5 pt-1'
                : textPos === 'right'
                  ? '-mr-2 pr-2'
                  : '-ml-2 pl-2'
            }`}
          >
            <div
              style={textPanelStyle}
              className={`relative overflow-hidden whitespace-nowrap rounded-xl px-3 py-1 leading-relaxed ${weightClass} ${spacingClass} ${borderClass} ${
                TEXT_BG_CLASSES[logoText.bgStyle || 'glass']
              } ${TEXT_SIZE_CLASSES[logoText.fontSize || 'sm']} ${
                !isVerticalText
                  ? textPos === 'right'
                    ? 'pr-4 pl-3'
                    : 'pl-3 pr-4'
                  : 'text-center'
              }`}
            >
              {textEffect === 'filmstrip-slide' && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 inset-x-0 h-[3px] opacity-65 filmstrip-perforated-edge"
                />
              )}
              {(textEffect === 'glow-sweep' || textEffect === 'glass-shimmer') && textOpen && (
                <span
                  className="pointer-events-none absolute inset-y-0 w-10 wm-sheen-horiz"
                  style={{
                    background:
                      textEffect === 'glass-shimmer'
                        ? 'linear-gradient(90deg, transparent, rgba(255,255,255,0.52), transparent)'
                        : `linear-gradient(90deg, transparent, ${textGlow}99, transparent)`,
                  }}
                />
              )}
              {textEffect === 'gold-sweep' && textOpen && (
                <span
                  className="pointer-events-none absolute inset-y-0 w-12 wm-sheen-horiz"
                  style={{
                    background:
                      'linear-gradient(90deg, transparent, rgba(245,211,147,0.68), transparent)',
                  }}
                />
              )}
              {textEffect === 'marquee-loop' && textOpen ? (
                <span className="inline-block wm-text-marquee">{logoText.text}</span>
              ) : (
                <span className={`relative z-10 inline-block ${textExtraAnimClass}`}>
                  {logoText.text}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
