import { pinyin } from 'pinyin-pro';
import type { Category, Site } from '../types';

export function formatDisplayHost(urlStr: string): string {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
    const cleanPath =
      parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '';
    return cleanPath ? `${host}${cleanPath}` : host;
  } catch {
    return urlStr.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }
}

export function suggestTitleFromUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    const parts = u.hostname.split('.').filter(Boolean);
    if (parts.length >= 3 && parts[0].toLowerCase() === 'node') {
      return `${capitalize(parts[1])} 节点`;
    }
    if (parts.length >= 2) {
      const main = parts[0].toLowerCase() === 'www' ? parts[1] : parts[0];
      return capitalize(main);
    }
    return u.hostname;
  } catch {
    return '';
  }
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function extractMonogram(title: string, urlStr: string): string {
  const cleanTitle = title.trim();
  if (cleanTitle) {
    if (/[\u4e00-\u9fa5]/.test(cleanTitle[0])) {
      return cleanTitle.slice(0, 2);
    }
    const words = cleanTitle.split(/[\s\-_.]+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return cleanTitle.slice(0, 2).toUpperCase();
  }
  const host = formatDisplayHost(urlStr);
  const seg = host.split('.')[0] || 'LP';
  return seg.slice(0, 2).toUpperCase();
}

export function looksLikeUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(:\d+)?(\/.*)?$/.test(trimmed);
}

/**
 * Returns a positive score if every character of `needle` appears in order in `haystack`.
 * Rewards consecutive matches and word-boundary matches.
 */
function subsequenceScore(haystack: string, needle: string): number {
  if (!needle || needle.length < 2 || needle.length > haystack.length) return 0;
  let hi = 0;
  let ni = 0;
  let consecutive = 0;
  let score = 0;

  while (hi < haystack.length && ni < needle.length) {
    if (haystack[hi] === needle[ni]) {
      consecutive += 1;
      const atBoundary = hi === 0 || /[\s.\-_/:]/.test(haystack[hi - 1]);
      score += 4 + consecutive * 2 + (atBoundary ? 5 : 0);
      ni += 1;
    } else {
      consecutive = 0;
    }
    hi += 1;
  }

  return ni === needle.length ? Math.min(score, 60) : 0;
}

interface SearchIndexEntry {
  titleLower: string;
  titlePinyin: string;
  titleInitials: string;
  hostLower: string;
  urlLower: string;
  descLower: string;
  descPinyin: string;
  userLower: string;
  tagsLower: string[];
  tagsPinyin: string[];
  catLower: string;
  catPinyin: string;
}

function toPinyinKeys(text: string): { full: string; initials: string } {
  if (!text || !/[\u4e00-\u9fa5]/.test(text)) {
    const lower = text.toLowerCase();
    return { full: lower, initials: lower };
  }
  const full = pinyin(text, { toneType: 'none', separator: '' }).toLowerCase();
  const initials = pinyin(text, { pattern: 'first', toneType: 'none', separator: '' }).toLowerCase();
  return { full, initials };
}

export function buildSearchEntry(site: Site, categoryName: string): SearchIndexEntry {
  const titlePy = toPinyinKeys(site.title);
  const descPy = toPinyinKeys(site.description);
  const catPy = toPinyinKeys(categoryName);

  return {
    titleLower: site.title.toLowerCase(),
    titlePinyin: titlePy.full,
    titleInitials: titlePy.initials,
    hostLower: formatDisplayHost(site.url).toLowerCase(),
    urlLower: site.url.toLowerCase(),
    descLower: site.description.toLowerCase(),
    descPinyin: `${descPy.full} ${descPy.initials}`,
    userLower: (site.loginUsername || '').toLowerCase(),
    tagsLower: site.tags.map((t) => t.toLowerCase()),
    tagsPinyin: site.tags.map((t) => {
      const py = toPinyinKeys(t);
      return `${py.full} ${py.initials}`;
    }),
    catLower: categoryName.toLowerCase(),
    catPinyin: `${catPy.full} ${catPy.initials}`,
  };
}

export function scoreSiteMatch(
  site: Site,
  entry: SearchIndexEntry,
  rawQuery: string
): number {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) return 1;

  let totalScore = 0;

  for (const token of tokens) {
    let best = 0;

    if (entry.titleLower === token) best = Math.max(best, 120);
    else if (entry.titleLower.startsWith(token)) best = Math.max(best, 100);
    else if (entry.titleLower.includes(token)) best = Math.max(best, 85);

    if (entry.hostLower.startsWith(token)) best = Math.max(best, 95);
    else if (entry.hostLower.includes(token)) best = Math.max(best, 82);
    else if (entry.urlLower.includes(token)) best = Math.max(best, 65);

    if (entry.titleInitials.startsWith(token)) best = Math.max(best, 88);
    else if (entry.titleInitials.includes(token)) best = Math.max(best, 72);
    else if (entry.titlePinyin.includes(token)) best = Math.max(best, 70);

    if (entry.tagsLower.some((t) => t === token)) best = Math.max(best, 90);
    else if (entry.tagsLower.some((t) => t.includes(token))) best = Math.max(best, 76);
    else if (entry.tagsPinyin.some((t) => t.includes(token))) best = Math.max(best, 62);

    if (entry.catLower.includes(token) || entry.catPinyin.includes(token)) {
      best = Math.max(best, 55);
    }

    if (entry.descLower.includes(token) || entry.descPinyin.includes(token)) {
      best = Math.max(best, 48);
    }

    if (entry.userLower && entry.userLower.includes(token)) {
      best = Math.max(best, 45);
    }

    // Subsequence fuzzy fallback (e.g. "pnl" -> "panel", "st" -> "status")
    if (best === 0) {
      const subHost = subsequenceScore(entry.hostLower, token);
      const subTitle = subsequenceScore(entry.titleLower, token);
      const subPinyin = subsequenceScore(entry.titlePinyin, token);
      best = Math.max(subHost, subTitle, subPinyin);
    }

    if (best === 0) return 0;
    totalScore += best;
  }

  if (site.pinned) totalScore += 6;
  totalScore += Math.min(site.visitCount, 20) * 0.25;

  return totalScore;
}

export function searchSites(
  sites: Site[],
  categories: Category[],
  query: string
): Site[] {
  const trimmed = query.trim();
  if (!trimmed) return sites;

  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const scored: Array<{ site: Site; score: number }> = [];

  for (const site of sites) {
    const catName = site.categoryId ? catMap.get(site.categoryId) || '' : '';
    const entry = buildSearchEntry(site, catName);
    const score = scoreSiteMatch(site, entry, trimmed);
    if (score > 0) {
      scored.push({ site, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((item) => item.site);
}

/**
 * Splits text into matched/unmatched segments for subtle visual highlighting.
 */
export function splitHighlightSegments(
  text: string,
  rawQuery: string
): Array<{ text: string; match: boolean }> {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 1);

  if (!text || tokens.length === 0) {
    return [{ text, match: false }];
  }

  const lower = text.toLowerCase();
  const mask = new Array<boolean>(text.length).fill(false);

  for (const token of tokens) {
    let idx = lower.indexOf(token);
    while (idx !== -1) {
      for (let i = idx; i < idx + token.length; i++) {
        mask[i] = true;
      }
      idx = lower.indexOf(token, idx + token.length);
    }
  }

  const segments: Array<{ text: string; match: boolean }> = [];
  let start = 0;
  let currentMatch = mask[0];

  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || mask[i] !== currentMatch) {
      segments.push({ text: text.slice(start, i), match: currentMatch });
      start = i;
      currentMatch = mask[i];
    }
  }

  return segments;
}
