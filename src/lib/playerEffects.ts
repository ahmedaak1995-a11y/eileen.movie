import type {CSSProperties} from 'react';

export type LogoEffectCategory =
  | 'glow'
  | 'motion'
  | 'spin'
  | 'cinema'
  | 'wave'
  | 'color'
  | 'morph'
  | 'aura';

export interface PlayerLogoEffectDef {
  id: string;
  name: string;
  category: LogoEffectCategory;
  categoryLabel: string;
  imgAnim: string;
  baseDurationSec: number;
  ring?: 'none' | 'pulse-ring' | 'orbit-ring' | 'double-ring' | 'corners' | 'radar' | 'neon-border' | 'gold-border' | 'plasma-border' | 'bottom-glow';
  sheen?: 'none' | 'diagonal' | 'horizontal' | 'vertical' | 'flash' | 'diamond' | 'laser-red';
  glowColor: string;
  extraFilter?: string;
}

export const EFFECT_CATEGORY_LABELS: Record<LogoEffectCategory, string> = {
  glow: 'توهج وهالة',
  motion: 'حركة وانسياب',
  spin: 'دوران وعمق 3D',
  cinema: 'لمعان سينمائي',
  wave: 'تموج وإيقاع',
  color: 'ألوان وطيف',
  morph: 'انبثاق وتلاشي',
  aura: 'إطارات وطاقة',
};

type RawEffectTuple = [
  id: string,
  name: string,
  imgAnim: string,
  baseDurationSec: number,
  glowColor: string,
  ring?: PlayerLogoEffectDef['ring'],
  sheen?: PlayerLogoEffectDef['sheen'],
  extraFilter?: string,
];

function buildCategory(
  category: LogoEffectCategory,
  items: RawEffectTuple[],
): PlayerLogoEffectDef[] {
  const categoryLabel = EFFECT_CATEGORY_LABELS[category];
  return items.map(([id, name, imgAnim, baseDurationSec, glowColor, ring = 'none', sheen = 'none', extraFilter]) => ({
    id,
    name,
    category,
    categoryLabel,
    imgAnim,
    baseDurationSec,
    glowColor,
    ring,
    sheen,
    extraFilter,
  }));
}

export const PLAYER_LOGO_EFFECTS: PlayerLogoEffectDef[] = [
  // 1. Glow & Halo (14)
  ...buildCategory('glow', [
    ['glow-crimson-pulse', 'نبض قرمزي سينمائي', 'fx-breathe', 3.4, 'rgba(255,30,45,0.75)', 'pulse-ring', 'none'],
    ['glow-royal-gold', 'هالة ملكية ذهبية', 'fx-breathe', 3.8, 'rgba(245,190,65,0.72)', 'none', 'diagonal'],
    ['glow-ruby-flash', 'وميض ياقوتي فاخر', 'fx-glow-strong', 2.4, 'rgba(225,29,72,0.85)', 'pulse-ring', 'none'],
    ['glow-ice-blue', 'تنفس أزرق ثلجي', 'fx-breathe', 4.0, 'rgba(56,189,248,0.68)', 'none', 'none'],
    ['glow-emerald', 'إشعاع زمردي ناعم', 'fx-breathe', 3.6, 'rgba(16,185,129,0.68)', 'none', 'none'],
    ['glow-violet-aurora', 'شفق أرجواني', 'fx-glow-strong', 4.2, 'rgba(168,85,247,0.72)', 'none', 'diagonal'],
    ['glow-pure-white', 'هالة بيضاء نقية', 'fx-breathe', 3.2, 'rgba(255,255,255,0.6)', 'none', 'none'],
    ['glow-amber-warm', 'توهج عنبري دافئ', 'fx-glow-soft', 3.5, 'rgba(251,146,60,0.75)', 'none', 'none'],
    ['glow-cyan-neon', 'نبض نيون سماوي', 'fx-glow-strong', 2.6, 'rgba(34,211,238,0.78)', 'neon-border', 'none'],
    ['glow-fire-crimson', 'تدرج نار قرمزية', 'fx-flicker-warm', 2.2, 'rgba(255,60,20,0.85)', 'bottom-glow', 'none'],
    ['glow-cloud-shift', 'توهج سحابي متغير', 'fx-hue-soft', 6.5, 'rgba(244,63,94,0.62)', 'none', 'none'],
    ['glow-lightning-snap', 'برق خاطف متقطع', 'fx-lightning', 4.8, 'rgba(255,255,255,0.9)', 'none', 'flash'],
    ['glow-cinema-double', 'نبض سينمائي مزدوج', 'fx-heartbeat', 2.4, 'rgba(255,30,45,0.82)', 'double-ring', 'none'],
    ['glow-eclipse-deep', 'هالة كسوف عميقة', 'fx-eclipse', 5.0, 'rgba(220,38,38,0.8)', 'orbit-ring', 'none'],
  ]),

  // 2. Motion & Flow (14)
  ...buildCategory('motion', [
    ['motion-float-calm', 'طفو هادئ', 'fx-float', 4.2, 'rgba(255,30,45,0.45)', 'none', 'none'],
    ['motion-glide-x', 'انزلاق أفقي ناعم', 'fx-glide-x', 4.6, 'rgba(255,30,45,0.4)', 'none', 'none'],
    ['motion-pendulum', 'تمايل بندولي', 'fx-pendulum', 3.8, 'rgba(255,30,45,0.48)', 'none', 'none'],
    ['motion-wave-y', 'صعود وهبوط موجي', 'fx-wave-y', 3.2, 'rgba(255,60,60,0.5)', 'none', 'none'],
    ['motion-bounce-soft', 'نبضة قفز خفيفة', 'fx-bounce-soft', 2.6, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['motion-infinity', 'حركة لانهائية ∞', 'fx-figure8', 5.4, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['motion-float-tilt', 'طفو مائل سينمائي', 'fx-float-tilt', 4.4, 'rgba(244,63,94,0.5)', 'none', 'diagonal'],
    ['motion-diag-drift', 'انسياب قطري', 'fx-diag-drift', 5.0, 'rgba(255,30,45,0.42)', 'none', 'none'],
    ['motion-micro-vibe', 'اهتزاز ترددي لطيف', 'fx-micro-vibe', 1.8, 'rgba(255,30,45,0.52)', 'none', 'none'],
    ['motion-elastic', 'ارتداد مطاطي ناعم', 'fx-elastic', 3.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['motion-slide-nudge', 'انزلاق يميني متدرج', 'fx-nudge-right', 3.4, 'rgba(255,30,45,0.46)', 'none', 'none'],
    ['motion-breath-shift', 'تنفس مع إزاحة', 'fx-breath-shift', 4.0, 'rgba(255,30,45,0.52)', 'pulse-ring', 'none'],
    ['motion-handheld', 'حركة كاميرا يدوية', 'fx-handheld', 6.0, 'rgba(255,30,45,0.38)', 'none', 'none'],
    ['motion-zero-g', 'طفو جاذبية صفرية', 'fx-zero-g', 7.2, 'rgba(255,80,80,0.48)', 'none', 'none'],
  ]),

  // 3. Spin & 3D Depth (14)
  ...buildCategory('spin', [
    ['spin-slow-360', 'دوران بطيء مستمر', 'fx-spin-slow', 12.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['spin-flip-y', 'التفاف ثلاثي Y', 'fx-flip-y', 5.2, 'rgba(255,30,45,0.62)', 'none', 'none'],
    ['spin-tilt-x', 'ميلان ثلاثي X', 'fx-tilt-x', 4.8, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['spin-coin-pause', 'عملة دوارة متقطعة', 'fx-coin-pause', 6.0, 'rgba(245,190,65,0.62)', 'none', 'diagonal'],
    ['spin-cube-sway', 'تأرجح مكعبي 3D', 'fx-cube-sway', 4.5, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['spin-planet', 'دوران كوكبي مزدوج', 'fx-tilt-3d', 5.6, 'rgba(255,30,45,0.65)', 'orbit-ring', 'none'],
    ['spin-persp-float', 'منظور سينمائي عائم', 'fx-persp-float', 5.0, 'rgba(244,63,94,0.52)', 'none', 'none'],
    ['spin-mirror-3d', 'انعكاس مرآتي ثلاثي', 'fx-mirror-3d', 4.4, 'rgba(255,255,255,0.45)', 'none', 'none'],
    ['spin-gyro', 'جيروسكوب متوازن', 'fx-gyro', 6.4, 'rgba(255,30,45,0.58)', 'double-ring', 'none'],
    ['spin-spiral-soft', 'التفاف حلزوني ناعم', 'fx-spiral-soft', 4.2, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['spin-pulse-5s', 'دوران نبضي متقطع', 'fx-spin-pulse', 5.0, 'rgba(255,30,45,0.65)', 'none', 'flash'],
    ['spin-card-luxury', 'تأرجح بطاقة فاخرة', 'fx-card-luxury', 4.6, 'rgba(245,190,65,0.55)', 'gold-border', 'diagonal'],
    ['spin-zoom-turn', 'زوم ودوران معاً', 'fx-zoom-turn', 5.4, 'rgba(255,30,45,0.6)', 'none', 'none'],
    ['spin-horizon-rock', 'أرجحة أفقية عميقة', 'fx-horizon-rock', 4.8, 'rgba(255,30,45,0.48)', 'none', 'none'],
  ]),

  // 4. Cinema Sheen & Lens (14)
  ...buildCategory('cinema', [
    ['cinema-diag-sheen', 'بريق قطري مستمر', 'fx-still-subtle', 4.2, 'rgba(255,30,45,0.5)', 'none', 'diagonal'],
    ['cinema-camera-flash', 'ومضة كاميرا سريعة', 'fx-flash-pop', 4.5, 'rgba(255,255,255,0.85)', 'none', 'flash'],
    ['cinema-anamorphic', 'خط أنامورفيك أفقي', 'fx-still-subtle', 3.8, 'rgba(255,30,45,0.65)', 'none', 'horizontal'],
    ['cinema-glass-lux', 'انعكاس زجاجي فخم', 'fx-float', 5.0, 'rgba(255,255,255,0.45)', 'none', 'diagonal'],
    ['cinema-scan-vert', 'مسح ضوئي عمودي', 'fx-still-subtle', 3.4, 'rgba(255,30,45,0.62)', 'none', 'vertical'],
    ['cinema-diamond', 'لمعان ماسي متقاطع', 'fx-contrast-pop', 3.6, 'rgba(255,255,255,0.75)', 'none', 'diamond'],
    ['cinema-lens-flare', 'عدسة بؤرية متوهجة', 'fx-breathe', 3.8, 'rgba(251,146,60,0.7)', 'pulse-ring', 'horizontal'],
    ['cinema-double-flash', 'فلاش سينمائي مزدوج', 'fx-double-flash', 5.2, 'rgba(255,255,255,0.8)', 'none', 'flash'],
    ['cinema-metallic', 'لمعان معدني فضي', 'fx-still-subtle', 4.0, 'rgba(226,232,240,0.62)', 'none', 'diagonal', 'saturate(0.9) contrast(1.12)'],
    ['cinema-gold-sweep', 'بريق ذهبي متسلل', 'fx-glow-soft', 4.4, 'rgba(245,190,65,0.72)', 'gold-border', 'diagonal'],
    ['cinema-projector', 'هالة بروجكتر قديم', 'fx-projector', 2.8, 'rgba(255,220,160,0.52)', 'none', 'none', 'sepia(0.18) contrast(1.06)'],
    ['cinema-vignette-live', 'تظليل فينيت حي', 'fx-breathe', 4.2, 'rgba(229,9,20,0.72)', 'bottom-glow', 'none'],
    ['cinema-hdr-lift', 'سطوع متدرج HDR', 'fx-hdr-lift', 3.6, 'rgba(255,30,45,0.55)', 'none', 'diagonal'],
    ['cinema-laser-red', 'خط مسح ليزري أحمر', 'fx-still-subtle', 2.8, 'rgba(255,20,35,0.88)', 'neon-border', 'laser-red'],
  ]),

  // 5. Wave & Rhythm (14)
  ...buildCategory('wave', [
    ['wave-heartbeat', 'نبضة قلب سينمائية', 'fx-heartbeat', 1.9, 'rgba(255,30,45,0.78)', 'none', 'none'],
    ['wave-double-fast', 'نبضة مزدوجة سريعة', 'fx-double-beat', 1.5, 'rgba(255,30,45,0.8)', 'pulse-ring', 'none'],
    ['wave-bass-drop', 'تردد باص عميق', 'fx-bass-drop', 1.6, 'rgba(229,9,20,0.78)', 'pulse-ring', 'none'],
    ['wave-signal-tx', 'تذبذب إشارة بث', 'fx-signal', 2.4, 'rgba(255,40,55,0.68)', 'radar', 'none'],
    ['wave-calm-pulse', 'نبض هادئ متكرر', 'fx-calm-pulse', 4.4, 'rgba(255,30,45,0.48)', 'none', 'none'],
    ['wave-radar-ring', 'موجة رادار دائرية', 'fx-still-subtle', 3.0, 'rgba(255,30,45,0.72)', 'radar', 'none'],
    ['wave-echo-rings', 'حلقات صدى متتابعة', 'fx-breathe', 3.2, 'rgba(255,30,45,0.68)', 'double-ring', 'none'],
    ['wave-energy-jitter', 'ارتجاف طاقة لحظي', 'fx-energy-jitter', 3.8, 'rgba(255,50,60,0.78)', 'none', 'laser-red'],
    ['wave-shake-h', 'موجة اهتزاز أفقية', 'fx-shake-h', 3.2, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['wave-barometric', 'نبض ضغط بارومتري', 'fx-barometric', 4.8, 'rgba(255,30,45,0.52)', 'pulse-ring', 'none'],
    ['wave-soft-ripple', 'تذبذب ناعم كالموج', 'fx-skew-wave', 4.0, 'rgba(255,30,45,0.46)', 'none', 'none'],
    ['wave-drama-tempo', 'إيقاع سينمائي درامي', 'fx-drama-tempo', 2.8, 'rgba(229,9,20,0.74)', 'bottom-glow', 'none'],
    ['wave-rising', 'موجة متصاعدة', 'fx-rise-pulse', 3.0, 'rgba(255,30,45,0.62)', 'none', 'vertical'],
    ['wave-fade-beat', 'نبض متلاشي تدريجي', 'fx-fade-beat', 2.6, 'rgba(255,30,45,0.65)', 'radar', 'none'],
  ]),

  // 6. Color & Spectrum (14)
  ...buildCategory('color', [
    ['color-spectrum', 'دورة ألوان الطيف', 'fx-hue-cycle', 8.0, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['color-red-gold', 'تناوب أحمر وذهبي', 'fx-red-gold', 4.0, 'rgba(245,170,40,0.75)', 'gold-border', 'none'],
    ['color-crimson-purple', 'تحول قرمزي-أرجواني', 'fx-crimson-purple', 5.0, 'rgba(192,38,211,0.7)', 'plasma-border', 'none'],
    ['color-sunset', 'تدرج غروب تركي', 'fx-sunset', 6.0, 'rgba(249,115,22,0.72)', 'none', 'diagonal'],
    ['color-cyber-neon', 'نيون سايبر متبدل', 'fx-cyber-neon', 3.8, 'rgba(6,182,212,0.78)', 'neon-border', 'none'],
    ['color-white-red', 'بريق أبيض وأحمر', 'fx-white-red', 3.4, 'rgba(255,255,255,0.75)', 'pulse-ring', 'none'],
    ['color-drama-contrast', 'تباين درامي متغير', 'fx-contrast-pop', 3.6, 'rgba(229,9,20,0.65)', 'none', 'none'],
    ['color-aurora', 'ألوان شفق قطبي', 'fx-aurora', 7.0, 'rgba(52,211,153,0.68)', 'plasma-border', 'none'],
    ['color-amber-emerald', 'وميض كهرماني-زمردي', 'fx-hue-soft', 5.5, 'rgba(245,158,11,0.7)', 'none', 'none'],
    ['color-honey-warm', 'دفء عسلي متموج', 'fx-warm-glow', 4.6, 'rgba(251,191,36,0.66)', 'none', 'none'],
    ['color-crystal-cold', 'برودة بلورية متجددة', 'fx-crystal-cold', 4.8, 'rgba(125,211,252,0.72)', 'none', 'diamond'],
    ['color-deep-cinema', 'طيف سينمائي عميق', 'fx-cinema-deep', 6.2, 'rgba(220,38,38,0.72)', 'bottom-glow', 'none'],
    ['color-metal-shift', 'تدرج معدني متبدل', 'fx-metal-shift', 5.0, 'rgba(203,213,225,0.6)', 'none', 'diagonal'],
    ['color-disco-calm', 'إضاءة طيف هادئة', 'fx-hue-fast', 3.4, 'rgba(236,72,153,0.68)', 'orbit-ring', 'none'],
  ]),

  // 7. Morph & Reveal (12)
  ...buildCategory('morph', [
    ['morph-cinema-fade', 'تلاشي وظهور سينمائي', 'fx-fade-cycle', 5.4, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['morph-blur-emerge', 'انبثاق من ضباب', 'fx-blur-cycle', 5.2, 'rgba(255,30,45,0.56)', 'none', 'none'],
    ['morph-focus-zoom', 'تكبير وتصغير بؤري', 'fx-focus-zoom', 4.4, 'rgba(255,30,45,0.58)', 'none', 'none'],
    ['morph-curtain-r', 'كشف ستارة يميني', 'fx-curtain-r', 5.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['morph-curtain-l', 'كشف ستارة يساري', 'fx-curtain-l', 5.0, 'rgba(255,30,45,0.55)', 'none', 'none'],
    ['morph-alpha-elegant', 'نبض شفافية أنيق', 'fx-alpha-elegant', 4.2, 'rgba(255,30,45,0.45)', 'none', 'none'],
    ['morph-snap-hold', 'ظهور خاطف ثم ثبات', 'fx-snap-hold', 6.0, 'rgba(255,30,45,0.6)', 'none', 'flash'],
    ['morph-lens-deep', 'زوم عدسة عميق', 'fx-lens-deep', 4.8, 'rgba(255,30,45,0.62)', 'none', 'none'],
    ['morph-stretch-x', 'تمدد أفقي ناعم', 'fx-stretch-x', 4.2, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['morph-stretch-y', 'تمدد عمودي ناعم', 'fx-stretch-y', 4.2, 'rgba(255,30,45,0.5)', 'none', 'none'],
    ['morph-tv-power', 'وميض تشغيل تلفزيوني', 'fx-tv-power', 5.6, 'rgba(255,255,255,0.75)', 'none', 'horizontal'],
    ['morph-rise-glow', 'إشراق وانطفاء متدرج', 'fx-rise-glow', 4.6, 'rgba(255,30,45,0.68)', 'bottom-glow', 'none'],
  ]),

  // 8. Frames & Energy Rings (12)
  ...buildCategory('aura', [
    ['aura-neon-orbit', 'حلقة نيون دوارة', 'fx-still-subtle', 3.2, 'rgba(255,30,45,0.85)', 'orbit-ring', 'none'],
    ['aura-crimson-flow', 'إطار قرمزي متدفق', 'fx-breathe', 3.6, 'rgba(255,30,45,0.82)', 'neon-border', 'none'],
    ['aura-edge-scan', 'مسح حدّي ضوئي', 'fx-still-subtle', 3.0, 'rgba(255,30,45,0.72)', 'neon-border', 'horizontal'],
    ['aura-electric-arc', 'قوس كهربائي حول الشعار', 'fx-energy-jitter', 2.6, 'rgba(56,189,248,0.85)', 'orbit-ring', 'flash'],
    ['aura-gold-breath', 'إطار ذهبي متنفس', 'fx-breathe', 4.0, 'rgba(245,190,65,0.8)', 'gold-border', 'diagonal'],
    ['aura-multi-halo', 'هالة متعددة الطبقات', 'fx-glow-strong', 3.6, 'rgba(255,30,45,0.78)', 'double-ring', 'none'],
    ['aura-plasma-band', 'شريط ضوئي دائر', 'fx-still-subtle', 3.0, 'rgba(192,38,211,0.82)', 'plasma-border', 'none'],
    ['aura-broadcast-corners', 'زاويتا بث سينمائيتان', 'fx-calm-pulse', 3.8, 'rgba(255,30,45,0.78)', 'corners', 'none'],
    ['aura-ripple-out', 'نبضة موجة خارجية', 'fx-still-subtle', 2.8, 'rgba(255,30,45,0.75)', 'radar', 'none'],
    ['aura-dual-counter', 'حدود مزدوجة متعاكسة', 'fx-float', 4.2, 'rgba(255,40,60,0.82)', 'double-ring', 'diagonal'],
    ['aura-dramatic-under', 'وهج سفلي درامي', 'fx-breathe', 3.4, 'rgba(229,9,20,0.88)', 'bottom-glow', 'none'],
    ['aura-glass-rim', 'بريق حافة زجاجية', 'fx-still-subtle', 4.0, 'rgba(255,255,255,0.58)', 'corners', 'diagonal'],
  ]),
];

export const PLAYER_LOGO_EFFECT_MAP: Record<string, PlayerLogoEffectDef> = Object.fromEntries(
  PLAYER_LOGO_EFFECTS.map((e) => [e.id, e]),
);

export function getPlayerLogoEffect(id?: string): PlayerLogoEffectDef {
  if (id && PLAYER_LOGO_EFFECT_MAP[id]) return PLAYER_LOGO_EFFECT_MAP[id];
  return PLAYER_LOGO_EFFECTS[0];
}

export interface LogoTextEffectDef {
  id:
    | 'slide-left'
    | 'slide-right'
    | 'unfold-horizontal'
    | 'blur-emerge'
    | 'glow-sweep'
    | 'rise-up'
    | 'drop-down'
    | 'zoom-reveal'
    | 'typewriter'
    | 'marquee-loop'
    | 'cinema-fade'
    | 'letter-spread'
    | 'filmstrip-slide'
    | 'neon-glow-pulse'
    | 'gold-sweep'
    | 'split-curtain'
    | 'ember-rise'
    | 'wave-float'
    | 'stamp-pop'
    | 'glass-shimmer';
  name: string;
}

export const LOGO_TEXT_EFFECTS: LogoTextEffectDef[] = [
  {id: 'slide-left', name: 'انزلاق من خلف الشعار لليسار'},
  {id: 'slide-right', name: 'انزلاق من خلف الشعار لليمين'},
  {id: 'unfold-horizontal', name: 'فتح أفقي تدريجي'},
  {id: 'blur-emerge', name: 'انبثاق ضبابي سينمائي'},
  {id: 'glow-sweep', name: 'بريق قرمزي متحرك'},
  {id: 'rise-up', name: 'صعود هادئ من الأسفل'},
  {id: 'drop-down', name: 'نزول ناعم من الأعلى'},
  {id: 'zoom-reveal', name: 'توسّع بؤري من الخلف'},
  {id: 'typewriter', name: 'كتابة حرفية سينمائية'},
  {id: 'marquee-loop', name: 'شريط متدفق مستمر'},
  {id: 'cinema-fade', name: 'تلاشي سينمائي ناعم'},
  {id: 'letter-spread', name: 'تباعد أحرف فخم'},
  {id: 'filmstrip-slide', name: 'شريط سينمائي منزلق'},
  {id: 'neon-glow-pulse', name: 'نبض نيون متوهج'},
  {id: 'gold-sweep', name: 'مسح ذهبي ملكي'},
  {id: 'split-curtain', name: 'كشف ستارة مزدوجة'},
  {id: 'ember-rise', name: 'صعود جمر متقد'},
  {id: 'wave-float', name: 'تموّج عائم أنيق'},
  {id: 'stamp-pop', name: 'ختم سينمائي بارز'},
  {id: 'glass-shimmer', name: 'لمعان زجاجي فاخر'},
];

export const INTRO_TEXT_EFFECTS: Array<{id: string; name: string}> = [
  {id: 'word-cascade', name: 'تتابع كلمات سينمائي'},
  {id: 'cinema-gold-dust', name: 'غبار ذهبي ملكي'},
  {id: 'gold-shimmer', name: 'بريق ذهبي متسلل'},
  {id: 'crimson-slice', name: 'قطع قرمزي حاد'},
  {id: 'filmstrip-roll', name: 'دوران شريط سينمائي'},
  {id: 'spotlight-sweep', name: 'مسح كشاف ضوئي'},
  {id: 'ember-rise', name: 'صعود جمر متوهج'},
  {id: 'royal-stamp', name: 'ختم ملكي ثلاثي الأبعاد'},
  {id: 'mirror-reflect', name: 'التفاف مرآتي أنيق'},
  {id: 'glitch-cinema', name: 'وميض تشويش سينمائي'},
  {id: 'typewriter-cinema', name: 'كتابة حرفية سريعة'},
  {id: 'blur-emerge', name: 'انبثاق من الضباب'},
  {id: 'split-curtain', name: 'انفتاح ستارة من الوسط'},
  {id: 'neon-pulse', name: 'نبض نيون قرمزي'},
  {id: 'zoom-impact', name: 'ضربة زوم درامية'},
  {id: 'rise-dramatic', name: 'صعود منظور ثلاثي'},
  {id: 'letter-spread', name: 'تباعد أحرف فخم'},
  {id: 'wave-drift', name: 'انسياب موجي ناعم'},
];

export function buildLogoImgAnimStyle(
  fx: PlayerLogoEffectDef,
  speed = 1,
): CSSProperties {
  const safeSpeed = Math.max(0.4, Math.min(2.5, speed || 1));
  const dur = `${(fx.baseDurationSec / safeSpeed).toFixed(2)}s`;
  const style: CSSProperties = {
    animationName: fx.imgAnim,
    animationDuration: dur,
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
    ['--fx-glow' as string]: fx.glowColor,
  };
  if (fx.extraFilter) {
    style.filter = fx.extraFilter;
  }
  return style;
}
