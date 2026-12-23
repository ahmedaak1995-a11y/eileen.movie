import type {MediaItem, SeriesSeason} from '../src/types.ts';

const ARABIC_ORDINALS: Array<[RegExp, number]> = [
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:العاشر|10\b)/i, 10],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:التاسع|9\b)/i, 9],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:الثامن|8\b)/i, 8],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:السابع|7\b)/i, 7],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:السادس|6\b)/i, 6],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:الخامس|5\b)/i, 5],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:الرابع|4\b)/i, 4],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:الثالث|3\b)/i, 3],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:الثاني|التاني|2\b)/i, 2],
  [/(?:الموسم|الجزء|موسم|جزء)\s+(?:الأول|الاول|1\b)/i, 1],
];

const ARABIC_EP_WORD_MAP: Array<[RegExp, number]> = [
  [/(?:الحلقة|الحلقه)\s+(?:الأولى|الاولى|الأول|الاول)(?:[^\p{L}]|$)/iu, 1],
  [/(?:الحلقة|الحلقه)\s+(?:الثانية|الثانيه|التانية)(?:[^\p{L}]|$)/iu, 2],
  [/(?:الحلقة|الحلقه)\s+(?:الثالثة|الثالثه)(?:[^\p{L}]|$)/iu, 3],
  [/(?:الحلقة|الحلقه)\s+(?:الرابعة|الرابعه)(?:[^\p{L}]|$)/iu, 4],
  [/(?:الحلقة|الحلقه)\s+(?:الخامسة|الخامسه)(?:[^\p{L}]|$)/iu, 5],
  [/(?:الحلقة|الحلقه)\s+(?:السادسة|السادسه)(?:[^\p{L}]|$)/iu, 6],
  [/(?:الحلقة|الحلقه)\s+(?:السابعة|السابعه)(?:[^\p{L}]|$)/iu, 7],
  [/(?:الحلقة|الحلقه)\s+(?:الثامنة|الثامنه)(?:[^\p{L}]|$)/iu, 8],
  [/(?:الحلقة|الحلقه)\s+(?:التاسعة|التاسعه)(?:[^\p{L}]|$)/iu, 9],
  [/(?:الحلقة|الحلقه)\s+(?:العاشرة|العاشره)(?:[^\p{L}]|$)/iu, 10],
  [/(?:الحلقة\s+)?(?:الأخيرة|الاخيرة|نهاية الموسم)(?:[^\p{L}]|$)/iu, 9999],
];

export function normalizeEasternDigits(raw: string): string {
  return raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function extractEpisodeNumberSafe(item: MediaItem): number | null {
  const candidates = [item.episodeNumber, item.title, item.url];
  for (const raw of candidates) {
    if (!raw) continue;
    const normalized = normalizeEasternDigits(raw);
    const match =
      raw === item.episodeNumber
        ? normalized.match(/\d+/)
        : normalized.match(
            /(?:الحلقة|الحلقه|حلقة|الحلقتين|الحلقتان|حلقتين|حلقتان|episode[-_\s]*|ep[-_\s]*|ح\s*)\s*(\d+)/i,
          ) ||
          (raw === item.title
            ? normalized.match(/[-–—:|]\s*(\d{1,3})\s*(?:[+&]|و)\s*\d{1,3}/)
            : null);
    if (match) {
      const n = parseInt(match[1] ?? match[0], 10);
      if (!Number.isNaN(n) && n > 0 && n < 2000) return n;
    }
    if (raw === item.title) {
      for (const [rx, num] of ARABIC_EP_WORD_MAP) {
        if (rx.test(normalized)) return num;
      }
    }
  }
  return null;
}

export function extractSeasonInfo(
  title: string,
  url: string,
  seriesTitle?: string,
): {season: number; label: string; isExplicit: boolean} {
  const normTitle = normalizeEasternDigits(title || '');
  const normUrl = normalizeEasternDigits(url || '');
  const combined = `${normTitle} ${normUrl}`;
  const isPartWord =
    /الجزء|جزء|part/i.test(combined) && !/الموسم|موسم|season|sezon/i.test(combined);
  const labelPrefix = isPartWord ? 'الجزء' : 'الموسم';

  for (const [rx, num] of ARABIC_ORDINALS) {
    if (rx.test(combined)) {
      return {season: num, label: `${labelPrefix} ${num}`, isExplicit: true};
    }
  }

  const numericPatterns = [
    /(?:الموسم|موسم)\s*(\d{1,2})/i,
    /(?:الجزء|جزء)\s*(\d{1,2})/i,
    /(?:^|[^\p{L}])ج\s*(\d{1,2})(?:[^\p{L}\d]|$)/iu,
    /(?:season|sezon|part)[-_\s]*(\d{1,2})/i,
    /(?:^|[-_\s/])s(\d{1,2})[-_\s]?e\d+/i,
    /(?:^|[-_\s/])s(\d{1,2})(?:[-_\s/]|$)/i,
  ];
  for (const rx of numericPatterns) {
    const m = combined.match(rx);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!Number.isNaN(n) && n >= 1 && n <= 25) {
        return {season: n, label: `${labelPrefix} ${n}`, isExplicit: true};
      }
    }
  }

  // Catch classic Arabic Turkish-series title patterns like:
  // "الحفرة 2 – الحلقة 1", "وادي الذئاب 8 الحلقتين 29+30", "وادي الذئاب 9 الحلقتان 5+6",
  // "وادي الذئاب 10 – ح 7 + 8", or "وادي الذئاب 8 – 63 & 64"
  const inlinePartMatch =
    normTitle.match(
      /^.{2,60}?\s+(\d{1,2})\s*(?:[-–—:|]+\s*)?(?:الحلقة|الحلقه|حلقة|الحلقتين|الحلقتان|حلقتين|حلقتان|الأخيرة|الاخيرة|نهاية|ح(?=\s|\d))/i,
    ) ||
    normTitle.match(
      /^.{2,60}?\s+(\d{1,2})\s*[-–—:|]+\s*\d{1,3}\s*(?:[+&]|و)\s*\d{1,3}/i,
    );
  if (inlinePartMatch) {
    const n = parseInt(inlinePartMatch[1], 10);
    if (!Number.isNaN(n) && n >= 1 && n <= 25) {
      return {season: n, label: `الموسم ${n}`, isExplicit: true};
    }
  }

  // Fallback to the parent series title if it explicitly names a season/part
  if (seriesTitle) {
    const normSeries = normalizeEasternDigits(seriesTitle);
    for (const [rx, num] of ARABIC_ORDINALS) {
      if (rx.test(normSeries)) {
        const part =
          /الجزء|جزء|part/i.test(normSeries) && !/الموسم|موسم|season/i.test(normSeries);
        return {season: num, label: `${part ? 'الجزء' : 'الموسم'} ${num}`, isExplicit: true};
      }
    }
  }

  return {season: 1, label: 'الموسم 1', isExplicit: false};
}

/**
 * Separates episodes strictly into ascending per-season buckets so multi-season
 * or multi-part series NEVER mix episodes across seasons.
 */
export function groupEpisodesBySeason(
  episodes: MediaItem[],
  seriesTitle?: string,
): {seasons: SeriesSeason[]; orderedEpisodes: MediaItem[]} {
  if (episodes.length === 0) {
    return {seasons: [], orderedEpisodes: []};
  }

  // Reverse first because source sites typically list newest-first
  const chronological = [...episodes].reverse();
  const buckets = new Map<number, {label: string; episodes: MediaItem[]}>();

  for (const ep of chronological) {
    const info = extractSeasonInfo(ep.title, ep.url, seriesTitle);
    const seasonNum =
      typeof ep.season === 'number' && ep.season > 0 ? ep.season : info.season;
    const seasonLabel = ep.seasonLabel || info.label;
    const epNum = extractEpisodeNumberSafe(ep);

    const enriched: MediaItem = {
      ...ep,
      season: seasonNum,
      seasonLabel,
      ...(epNum !== null && epNum < 9000 && !ep.episodeNumber
        ? {episodeNumber: String(epNum)}
        : {}),
    };

    if (!buckets.has(seasonNum)) {
      buckets.set(seasonNum, {label: seasonLabel, episodes: []});
    }
    buckets.get(seasonNum)!.episodes.push(enriched);
  }

  const seasonNumbers = [...buckets.keys()].sort((a, b) => a - b);
  const seasons: SeriesSeason[] = seasonNumbers.map((num) => {
    const bucket = buckets.get(num)!;
    const sortedEps = bucket.episodes.sort((a, b) => {
      const na = extractEpisodeNumberSafe(a);
      const nb = extractEpisodeNumberSafe(b);
      if (na !== null && nb !== null) return na - nb;
      if (na !== null) return -1;
      if (nb !== null) return 1;
      return 0;
    });
    return {
      number: num,
      label: bucket.label,
      episodes: sortedEps,
    };
  });

  // Detect implicit season resets when a single-bucket archive restarts numbering from 1
  if (seasons.length === 1 && seasons[0].episodes.length > 6) {
    const rawChron = [...episodes].reverse();
    let maxSeen = 0;
    let detectedSeason = 1;
    let hasReset = false;
    const splitBuckets = new Map<number, MediaItem[]>();

    for (const ep of rawChron) {
      const n = extractEpisodeNumberSafe(ep);
      if (n !== null && n < 9000) {
        if (n === 1 && maxSeen >= 8) {
          detectedSeason += 1;
          maxSeen = 1;
          hasReset = true;
        } else if (n > maxSeen) {
          maxSeen = n;
        }
      }
      if (!splitBuckets.has(detectedSeason)) splitBuckets.set(detectedSeason, []);
      splitBuckets.get(detectedSeason)!.push({
        ...ep,
        season: detectedSeason,
        seasonLabel: `الموسم ${detectedSeason}`,
      });
    }

    if (hasReset) {
      const splitSeasons: SeriesSeason[] = [...splitBuckets.keys()]
        .sort((a, b) => a - b)
        .map((num) => {
          const sorted = splitBuckets.get(num)!.sort((a, b) => {
            const na = extractEpisodeNumberSafe(a);
            const nb = extractEpisodeNumberSafe(b);
            if (na !== null && nb !== null) return na - nb;
            return 0;
          });
          return {
            number: num,
            label: `الموسم ${num}`,
            episodes: sorted,
          };
        });
      return {
        seasons: splitSeasons,
        orderedEpisodes: splitSeasons.flatMap((s) => s.episodes),
      };
    }
  }

  return {
    seasons,
    orderedEpisodes: seasons.flatMap((s) => s.episodes),
  };
}
