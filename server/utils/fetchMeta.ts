const USER_AGENT = 'Mozilla/5.0 (compatible; LaunchpadBot/1.0)';
const MAX_HTML_BYTES = 256 * 1024;
const MAX_ICON_BYTES = 512 * 1024;

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('网址不能为空');
  }
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('请输入有效的网址格式，例如 https://panel.example.com/');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http:// 或 https:// 协议的网址');
  }

  return parsed.toString();
}

export function deriveTitleFromUrl(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const parts = u.hostname.split('.');
    if (parts.length >= 3 && parts[0].toLowerCase() === 'node') {
      return `${capitalize(parts[1])} 节点`;
    }
    if (parts.length >= 2) {
      const meaningful = parts[0] === 'www' ? parts[1] : parts[0];
      return capitalize(meaningful);
    }
    return u.hostname;
  } catch {
    return urlStr;
  }
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

async function readResponseUpTo(res: globalThis.Response, limitBytes: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = limitBytes - total;
      if (remaining <= 0) {
        await reader.cancel().catch(() => {});
        break;
      }
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    // ignore partial stream cancellation errors
  }

  return Buffer.concat(chunks, total);
}

function extractMetaContent(html: string, nameOrProp: string): string {
  const regex = new RegExp(
    `<meta[^>]+(?:name|property)=["']${nameOrProp}["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${nameOrProp}["']`,
    'i'
  );
  const match = html.match(regex);
  return decodeHtmlEntities(match?.[1] || match?.[2] || '');
}

function extractIconHref(html: string, baseUrl: string): string {
  const linkRegex = /<link\b[^>]*>/gi;
  const candidates: Array<{ href: string; priority: number }> = [];
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(html)) !== null) {
    const tag = match[0];
    const relMatch = tag.match(/rel=["']([^"']+)["']/i);
    if (!relMatch) continue;
    const rel = relMatch[1].toLowerCase();
    if (!rel.includes('icon')) continue;

    const hrefMatch = tag.match(/href=["']([^"']+)["']/i);
    if (!hrefMatch || !hrefMatch[1] || hrefMatch[1].startsWith('data:')) continue;

    try {
      const resolved = new URL(hrefMatch[1], baseUrl).toString();
      const priority = rel.includes('apple-touch-icon')
        ? 3
        : rel.includes('shortcut')
          ? 1
          : 2;
      candidates.push({ href: resolved, priority });
    } catch {
      // ignore invalid URL
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  if (candidates.length > 0) return candidates[0].href;

  try {
    return new URL('/favicon.ico', baseUrl).toString();
  } catch {
    return '';
  }
}

export interface SiteMetaResult {
  url: string;
  title: string;
  description: string;
  faviconUrl: string;
  reachable: boolean;
  latencyMs: number | null;
}

export async function fetchSiteMetadata(rawUrl: string): Promise<SiteMetaResult> {
  const url = normalizeUrl(rawUrl);
  const fallbackTitle = deriveTitleFromUrl(url);
  const started = performance.now();

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
    });

    const latencyMs = Math.round(performance.now() - started);
    const contentType = res.headers.get('content-type') || '';

    if (!contentType.toLowerCase().includes('html')) {
      await res.body?.cancel().catch(() => {});
      return {
        url,
        title: fallbackTitle,
        description: '',
        faviconUrl: new URL('/favicon.ico', res.url || url).toString(),
        reachable: res.status < 500,
        latencyMs,
      };
    }

    const buf = await readResponseUpTo(res, MAX_HTML_BYTES);
    const html = buf.toString('utf8');

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const rawTitle =
      decodeHtmlEntities(titleMatch?.[1] || '') ||
      extractMetaContent(html, 'og:title') ||
      fallbackTitle;

    const description =
      extractMetaContent(html, 'description') ||
      extractMetaContent(html, 'og:description') ||
      '';

    const faviconUrl = extractIconHref(html, res.url || url);

    return {
      url,
      title: rawTitle.slice(0, 80),
      description: description.slice(0, 200),
      faviconUrl,
      reachable: res.status < 500,
      latencyMs,
    };
  } catch {
    return {
      url,
      title: fallbackTitle,
      description: '',
      faviconUrl: '',
      reachable: false,
      latencyMs: null,
    };
  }
}

export interface HealthCheckResult {
  status: 'online' | 'offline';
  latencyMs: number | null;
  httpStatus: number | null;
}

export async function checkSiteHealth(rawUrl: string): Promise<HealthCheckResult> {
  const url = normalizeUrl(rawUrl);
  const started = performance.now();

  try {
    let res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': USER_AGENT },
    });

    if (res.status === 405 || res.status === 501) {
      res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(5000),
        headers: { 'User-Agent': USER_AGENT },
      });
      await res.body?.cancel().catch(() => {});
    }

    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    return {
      status: res.status < 500 ? 'online' : 'offline',
      latencyMs,
      httpStatus: res.status,
    };
  } catch {
    return {
      status: 'offline',
      latencyMs: null,
      httpStatus: null,
    };
  }
}

async function tryDownloadIcon(iconUrl: string): Promise<{ contentType: string; data: Buffer } | null> {
  try {
    const res = await fetch(iconUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(4000),
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }

    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const looksLikeImage =
      ct.startsWith('image/') ||
      ct === 'application/octet-stream' ||
      iconUrl.toLowerCase().endsWith('.ico') ||
      iconUrl.toLowerCase().endsWith('.png') ||
      iconUrl.toLowerCase().endsWith('.svg');

    if (!looksLikeImage) {
      await res.body?.cancel().catch(() => {});
      return null;
    }

    const data = await readResponseUpTo(res, MAX_ICON_BYTES);
    if (data.byteLength < 16) return null;

    // Reject accidental HTML error pages masquerading as octet-stream
    const headStr = data.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
    if (headStr.startsWith('<!doctype html') || headStr.startsWith('<html')) {
      return null;
    }

    const finalContentType = ct.startsWith('image/')
      ? ct
      : headStr.includes('<svg')
        ? 'image/svg+xml'
        : 'image/x-icon';

    return { contentType: finalContentType, data };
  } catch {
    return null;
  }
}

export async function fetchFaviconBytes(
  siteUrl: string,
  explicitIconUrl?: string
): Promise<{ contentType: string; data: Buffer } | null> {
  const candidates: string[] = [];

  if (explicitIconUrl) {
    try {
      candidates.push(normalizeUrl(explicitIconUrl));
    } catch {
      // ignore invalid explicit URL
    }
  }

  try {
    const parsed = new URL(normalizeUrl(siteUrl));
    const defaultIco = new URL('/favicon.ico', parsed.origin).toString();
    if (!candidates.includes(defaultIco)) {
      candidates.push(defaultIco);
    }
  } catch {
    return null;
  }

  for (const candidate of candidates) {
    const result = await tryDownloadIcon(candidate);
    if (result) return result;
  }

  // Fallback: inspect HTML for <link rel="icon">
  const meta = await fetchSiteMetadata(siteUrl);
  if (meta.faviconUrl && !candidates.includes(meta.faviconUrl)) {
    const result = await tryDownloadIcon(meta.faviconUrl);
    if (result) return result;
  }

  return null;
}
