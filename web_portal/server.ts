import 'dotenv/config';
import express from 'express';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  buildSaudiSheinHeaders,
  extractGroupIdAndShc,
  fetchSaudiSharedCartViaBff,
  forceSaudiArSheinDomain,
  isSheinSharedCartInput,
} from './server/sheinSaudiCartFetcher.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/x-png',
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/webp',
  'image/gif',
]);

function normalizeImageMimeType(mime: string): string {
  const clean = mime.split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
  if (clean === 'image/x-png') return 'image/png';
  return clean;
}

function inferImageMimeFromBytes(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

const SHEIN_AND_SHORTENER_HOSTS = [
  'shein.com',
  'shein.top',
  'shein.co',
  'onelink.me',
  'ltwebstatic.com',
  'tinyurl.com',
  'is.gd',
  'bit.ly',
  't.co',
  'rb.gy',
  'surl.li',
  'seloo-cart.vercel.app',
];

function isPublicIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (!ip) return false;

  // Handle IPv4-mapped IPv6 addresses such as ::ffff:127.0.0.1
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return isPublicIpAddress(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPublicIpAddress(ipv4);
      }
    }
    return false;
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
      return false;
    }
    const [a, b] = parts;
    if (a === 0) return false; // 0.0.0.0/8 unspecified
    if (a === 10) return false; // 10.0.0.0/8 private
    if (a === 127) return false; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return false; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return false; // 192.168.0.0/16 private
    if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
    if (a === 192 && b === 0) return false; // 192.0.0.0/24 & 192.0.2.0/24
    if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
    if (a >= 224) return false; // multicast & reserved
    return true;
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return false;
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return false; // fe80::/10 link-local
    }
    if (ip.startsWith('fc') || ip.startsWith('fd')) {
      return false; // fc00::/7 unique local address
    }
    if (ip.startsWith('ff')) {
      return false; // multicast
    }
    return true;
  }

  return false;
}

function hostMatchesAllowlist(hostname: string, allowlist: readonly string[]): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  return allowlist.some((domain) => clean === domain || clean.endsWith(`.${domain}`));
}

async function assertSafePublicUrl(
  rawUrl: string,
  options?: { allowedHosts?: readonly string[] },
): Promise<string> {
  const trimmed = rawUrl.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!trimmed || trimmed.length > 8192) {
    throw new Error('رابط غير صالح أو طويل جداً');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('صيغة الرابط غير صالحة');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('يُسمح فقط بروابط HTTP/HTTPS');
  }
  if (parsed.username || parsed.password) {
    throw new Error('الروابط التي تحتوي بيانات دخول غير مسموحة');
  }

  const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa') ||
    (!host.includes('.') && net.isIP(host) === 0)
  ) {
    throw new Error('نطاق غير مسموح به');
  }

  if (options?.allowedHosts && !hostMatchesAllowlist(host, options.allowedHosts)) {
    throw new Error('النطاق غير مدرج ضمن المصادر المعتمدة');
  }

  if (net.isIP(host) !== 0) {
    if (!isPublicIpAddress(host)) {
      throw new Error('العنوان الشبكي الخاص غير مسموح');
    }
    return parsed.toString();
  }

  const resolved = await dns.lookup(host, { all: true });
  if (!resolved || resolved.length === 0) {
    throw new Error('تعذر التحقق من عنوان النطاق');
  }
  for (const rec of resolved) {
    if (!isPublicIpAddress(rec.address)) {
      throw new Error('الرابط يشير إلى عنوان داخلي غير مسموح');
    }
  }
  return parsed.toString();
}

async function readBoundedText(resp: Response, maxBytes: number): Promise<string> {
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let out = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          out += decoder.decode(value.subarray(0, Math.max(0, maxBytes - (total - value.byteLength))), {
            stream: false,
          });
          await reader.cancel();
          break;
        }
        out += decoder.decode(value, { stream: true });
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
  return out;
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  if (!dataUrl || dataUrl.length > 14_000_000) return null;
  const trimmed = dataUrl.trim();
  const match = trimmed.match(/^data:([^;,]+)(?:;[^;,=]+=[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/is);
  if (!match) return null;
  const mimeType = normalizeImageMimeType(match[1]);
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) return null;
  const cleanData = match[2].replace(/\s+/g, '');
  if (!cleanData || cleanData.length > 12_000_000) return null;
  return { mimeType, data: cleanData };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=()');
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ts: Date.now() });
  });

  app.get('/api/maps-config', (_req, res) => {
    const apiKey =
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      '';
    const configured = Boolean(apiKey && apiKey !== 'MY_GOOGLE_MAPS_API_KEY');
    res.json({ ok: configured, apiKey: configured ? apiKey : '' });
  });

  app.post('/api/resolve-url', async (req, res) => {
    const unwrapParamUrl = (candidate: string): string => {
      let out = candidate;
      for (let i = 0; i < 4; i++) {
        try {
          const parsed = new URL(out);
          const wrapped =
            parsed.searchParams.get('u') ||
            parsed.searchParams.get('url') ||
            parsed.searchParams.get('target') ||
            parsed.searchParams.get('redirect') ||
            parsed.searchParams.get('af_web_dp') ||
            parsed.searchParams.get('deep_link_value') ||
            parsed.searchParams.get('q') ||
            '';
          if (wrapped && /^https?:\/\//i.test(wrapped.trim())) {
            out = wrapped.trim();
            continue;
          }
        } catch {
          // ignore malformed URL
        }
        break;
      }
      return out;
    };

    const extractRedirectFromHtml = (html: string, baseUrl: string): string => {
      const metaRefresh =
        html.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)/i)?.[1] ||
        '';
      const canonical =
        html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1] || '';
      const ogUrl =
        html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i)?.[1] || '';
      const hiddenInput =
        html.match(/id=["']url["'][^>]+value=["']([^"']+)["']/i)?.[1] || '';
      const jsLocation =
        html.match(/(?:window\.location(?:\.href)?|location\.replace)\s*(?:=|\()\s*["'](https?:\/\/[^"']+)["']/i)?.[1] ||
        '';
      const candidate = hiddenInput || metaRefresh || jsLocation || ogUrl || canonical;
      if (!candidate) return '';
      try {
        return new URL(candidate.replace(/&amp;/g, '&').trim(), baseUrl).toString();
      } catch {
        return '';
      }
    };

    try {
      const rawUrl = String((req.body as { url?: string })?.url || '').trim();
      if (!/^https?:\/\//i.test(rawUrl)) {
        return res.status(400).json({ ok: false, error: 'رابط غير صالح' });
      }
      let current = await assertSafePublicUrl(unwrapParamUrl(rawUrl));
      if (/[?#&]d=z?[A-Za-z0-9_-]{8,}/.test(current)) {
        return res.json({ ok: true, finalUrl: current });
      }
      const ua =
        'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
      for (let hop = 0; hop < 8; hop++) {
        current = await assertSafePublicUrl(current);
        const resp = await fetch(current, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(9000),
          headers: {
            'User-Agent': ua,
            'Accept-Language': 'ar-SA,ar;q=0.9,en;q=0.8',
            Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
          },
        });
        const loc = resp.headers.get('location');
        if (loc && resp.status >= 300 && resp.status < 400) {
          await resp.body?.cancel().catch(() => undefined);
          const nextCandidate = unwrapParamUrl(new URL(loc, current).toString());
          current = await assertSafePublicUrl(nextCandidate);
          if (/[?#&]d=z?[A-Za-z0-9_-]{8,}/.test(current)) {
            return res.json({ ok: true, finalUrl: current });
          }
          continue;
        }
        // Inspect HTML even on 404 soft-wrappers (e.g. shortened links returning landing HTML or deeplinks)
        const htmlSnippet = await readBoundedText(resp, 512_000).catch(() => '');
        if (htmlSnippet) {
          const embeddedUrl = extractRedirectFromHtml(htmlSnippet, current);
          if (embeddedUrl && embeddedUrl !== current) {
            const safeEmbedded = await assertSafePublicUrl(unwrapParamUrl(embeddedUrl)).catch(() => '');
            if (safeEmbedded) {
              current = safeEmbedded;
              if (/[?#&]d=z?[A-Za-z0-9_-]{8,}/.test(current)) {
                return res.json({ ok: true, finalUrl: current });
              }
              continue;
            }
          }
          const embeddedGoods = htmlSnippet.match(/(?:goods_id|goodsId)["'=:\s]+(\d{5,})/i)?.[1];
          if (embeddedGoods && resp.status === 404) {
            current = `https://m.shein.com/ar/pdsearch/${embeddedGoods}/`;
          }
        }
        if (resp.url && resp.url !== current) {
          current = await assertSafePublicUrl(unwrapParamUrl(resp.url));
        }
        break;
      }
      return res.json({ ok: true, finalUrl: current });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر فتح الرابط';
      const status = /غير صالح|غير مسموح|النطاق|العنوان/.test(msg) ? 400 : 500;
      return res.status(status).json({ ok: false, error: msg });
    }
  });

  app.post('/api/shorten-url', async (req, res) => {
    try {
      const rawUrl = String((req.body as { url?: string })?.url || '').trim();
      const safeUrl = await assertSafePublicUrl(rawUrl);
      if (safeUrl.length <= 95) {
        return res.json({ ok: true, shortUrl: safeUrl });
      }
      try {
        const tinyResp = await fetch(
          `https://tinyurl.com/api-create.php?url=${encodeURIComponent(safeUrl)}`,
          { signal: AbortSignal.timeout(6000) },
        );
        const tinyBody = (await readBoundedText(tinyResp, 512)).trim();
        if (tinyResp.ok && /^https?:\/\//i.test(tinyBody) && tinyBody.length <= 90) {
          return res.json({ ok: true, shortUrl: tinyBody });
        }
      } catch {
        // fallback to is.gd
      }
      try {
        const isgdResp = await fetch(
          `https://is.gd/create.php?format=simple&url=${encodeURIComponent(safeUrl)}`,
          { signal: AbortSignal.timeout(6000) },
        );
        const isgdBody = (await readBoundedText(isgdResp, 512)).trim();
        if (isgdResp.ok && /^https?:\/\//i.test(isgdBody) && isgdBody.length <= 90) {
          return res.json({ ok: true, shortUrl: isgdBody });
        }
      } catch {
        // return original long url
      }
      return res.json({ ok: true, shortUrl: safeUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تقصير الرابط';
      return res.status(400).json({ ok: false, error: msg });
    }
  });

  app.post('/api/shein-product', async (req, res) => {
    const bodyObj = (req.body || {}) as { input?: string; url?: string };
    const rawInput = String(bodyObj.input || bodyObj.url || '').trim().slice(0, 4000);
    if (!rawInput) {
      return res.status(400).json({ ok: false, error: 'أدخل رابط SHEIN أو نص المشاركة أو رمز المنتج' });
    }

    const decodeHtml = (s: string) =>
      s
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .trim();

    const extractId = (txt: string): string => {
      const pMatch = txt.match(/-p-(\d{5,})\.html/i);
      const v2Match = txt.match(/product-itemv2-(\d{5,})\.html/i);
      const sMatch = txt.match(/pdsearch\/(\d{5,})/i);
      const qMatch = txt.match(/(?:goods_id|goodsId|id)["'=:\s]+(\d{5,})/i);
      const dMatch = txt.match(/\b(\d{6,12})\b/);
      return pMatch?.[1] || v2Match?.[1] || sMatch?.[1] || qMatch?.[1] || dMatch?.[1] || '';
    };

    const extractIdFromDeeplink = (html: string): string => {
      const dl =
        html.match(/id=["']deeplink["'][^>]+value=["']([^"']+)["']/i)?.[1] ||
        html.match(/value=["'](sheinlink:\/\/[^"']+)["']/i)?.[1] ||
        '';
      if (!dl) return '';
      try {
        const dec = decodeHtml(dl);
        const dataM = dec.match(/data=([^&\s]+)/i);
        if (dataM?.[1]) {
          const parsed = JSON.parse(decodeURIComponent(dataM[1])) as { goods_id?: string | number; goodsId?: string | number };
          const id = String(parsed.goods_id || parsed.goodsId || '').trim();
          if (/^\d{5,}$/.test(id)) return id;
        }
        const m = dec.match(/goods_id["'=:\s]+(\d{5,})/i);
        if (m?.[1]) return m[1];
      } catch {
        // ignore malformed deeplink
      }
      return '';
    };

    const extractSharedTitleFallback = (txt: string): string => {
      const lines = txt
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(
          (l) =>
            l.length >= 6 &&
            !/^https?:\/\//i.test(l) &&
            !/لقد اكتشفت منتجات رائعة على موقع شي إن/i.test(l) &&
            !/discover.*shein/i.test(l),
        );
      return lines[0] ? lines[0].slice(0, 160) : '';
    };

    const normalizeImg = (raw: string): string => {
      let u = decodeHtml(raw).replace(/\s+/g, '');
      if (!u) return '';
      if (u.startsWith('//')) u = `https:${u}`;
      if (u.startsWith('http://')) u = `https://${u.slice(7)}`;
      return u;
    };

    const ua =
      'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
    let targetUrl = rawInput;
    const urlMatch = rawInput.match(/https?:\/\/[^\s"'<>]+/i);
    if (urlMatch) targetUrl = urlMatch[0];

    let goodsId = extractId(targetUrl);
    let titleAr = '';
    let priceSar = 0;
    let imageUrl = '';
    let colors: string[] = [];
    let sizes: string[] = [];
    const variantPrices: Record<string, number> = {};

    const extractBestDiscountedPrice = (
      text: string,
    ): { saleSar: number; retailSar: number } => {
      const readAmount = (patterns: RegExp[]): number[] => {
        const vals: number[] = [];
        for (const rx of patterns) {
          const m = text.match(rx);
          if (m?.[1]) {
            const num = Number(m[1].replace(/,/g, ''));
            if (Number.isFinite(num) && num > 0 && num < 50000) vals.push(num);
          }
        }
        return vals;
      };
      const promoVals = readAmount([
        /"(?:promotionPrice|specialPrice|discountPrice|couponPrice|campaignPrice|flashSalePrice)"\s*:\s*\{[^}]{0,160}"amount"\s*:\s*"?([\d.,]+)"?/i,
        /"(?:unit_discount_price|unitDiscountPrice|actualPrice|special_price|promotion_price|discount_price|sale_price)"\s*:\s*"?([\d.,]+)"?/i,
        /"salePrice"\s*:\s*\{[^}]{0,160}"amount"\s*:\s*"?([\d.,]+)"?/i,
        /"unitPrice"\s*:\s*"?([\d.,]+)"?/i,
      ]);
      const retailVals = readAmount([
        /"(?:retailPrice|originPrice|marketPrice)"\s*:\s*\{[^}]{0,160}"amount"\s*:\s*"?([\d.,]+)"?/i,
        /"(?:retail_price|origin_price|market_price|goods_price)"\s*:\s*"?([\d.,]+)"?/i,
        /<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([\d.,]+)["']/i,
        /"price"\s*:\s*"?([\d.,]+)"?/i,
      ]);
      const retailSar = retailVals.length > 0 ? Math.max(...retailVals) : 0;
      // Pick the active discounted/sale price (lowest positive promo/sale price, never exceeding retail when both exist)
      let saleSar = promoVals.length > 0 ? Math.min(...promoVals) : 0;
      if (saleSar <= 0 && retailVals.length > 0) {
        saleSar = Math.min(...retailVals);
      }
      return { saleSar, retailSar };
    };

    let retailPriceSar = 0;

    const parseHtmlFields = (html: string) => {
      if (!goodsId) {
        goodsId =
          extractIdFromDeeplink(html) ||
          html.match(/"goods_id"\s*:\s*"?(\d{5,})"?/i)?.[1] ||
          html.match(/"goodsId"\s*:\s*"?(\d{5,})"?/i)?.[1] ||
          '';
      }
      if (!titleAr) {
        const ogTitle =
          html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i)?.[1] ||
          html.match(/"goods_name"\s*:\s*"([^"\\]{3,160})"/i)?.[1] ||
          html.match(/<title>([^<]{3,160})<\/title>/i)?.[1] ||
          '';
        const cleanedTitle = decodeHtml(ogTitle)
          .replace(/\s*\|\s*SHEIN.*$/i, '')
          .replace(/^SHEIN\s*[-–|:]?\s*/i, '')
          .trim();
        if (
          cleanedTitle &&
          !/captcha|robot|access denied|attention required|shein$/i.test(cleanedTitle)
        ) {
          titleAr = cleanedTitle;
        }
      }
      if (!imageUrl) {
        const rawImg =
          html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1] ||
          html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/"goods_img"\s*:\s*"([^"]+)"/i)?.[1] ||
          html.match(/"original_img"\s*:\s*"([^"]+)"/i)?.[1] ||
          html.match(/"origin_image"\s*:\s*"([^"]+)"/i)?.[1] ||
          html.match(/data-src=["']([^"']*ltwebstatic\.com[^"']+)["']/i)?.[1] ||
          html.match(/(?:https?:)?\/\/img\.ltwebstatic\.com\/[^"'\s)\\]+\.(?:webp|jpg|jpeg|png)/i)?.[0] ||
          '';
        const norm = normalizeImg(rawImg);
        if (norm && !/shein_logo|logo|placeholder|blank/i.test(norm)) {
          imageUrl = norm;
        }
      }
      if (priceSar <= 0) {
        const { saleSar, retailSar } = extractBestDiscountedPrice(html);
        if (saleSar > 0) priceSar = saleSar;
        if (retailSar > 0) retailPriceSar = retailSar;
      }
      if (sizes.length === 0) {
        const sizeMatches = Array.from(
          html.matchAll(/"attr_value_name"\s*:\s*"(XXS|XS|S|M|L|XL|XXL|3XL|4XL|5XL|\d{2})"/gi),
        ).map((m) => m[1].toUpperCase());
        if (sizeMatches.length > 0) {
          sizes = Array.from(new Set(sizeMatches)).slice(0, 10);
        }
      }
      if (colors.length === 0) {
        const colorMatch = html.match(/"mainSaleAttribute"[^}]*"attr_value"\s*:\s*"([^"]{2,30})"/i)?.[1];
        if (colorMatch) colors = [decodeHtml(colorMatch)];
      }

      // Extract size/variant specific discounted pricing when present in SHEIN SKU payload
      const skuBlocks = html.matchAll(
        /"(?:attr_value_name|attr_value)"\s*:\s*"(XXS|XS|S|M|L|XL|XXL|3XL|4XL|5XL|\d{2})"[^}]{0,420}?"(?:promotionPrice|specialPrice|discountPrice|salePrice)"\s*:\s*\{[^}]{0,120}"amount"\s*:\s*"?([\d.,]+)"?/gi,
      );
      for (const m of skuBlocks) {
        const sz = m[1].toUpperCase();
        const pv = Number(m[2].replace(/,/g, ''));
        if (sz && Number.isFinite(pv) && pv > 0 && pv < 50000) {
          variantPrices[sz] = variantPrices[sz] ? Math.min(variantPrices[sz], pv) : pv;
        }
      }
    };

    if (/^https?:\/\//i.test(targetUrl)) {
      try {
        let cur = await assertSafePublicUrl(targetUrl, {
          allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
        });
        for (let hop = 0; hop < 6; hop++) {
          const r = await fetch(cur, {
            method: 'GET',
            redirect: 'manual',
            signal: AbortSignal.timeout(5500),
            headers: {
              ...buildSaudiSheinHeaders(),
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            },
          });
          const loc = r.headers.get('location');
          if (loc && r.status >= 300 && r.status < 400) {
            await r.body?.cancel();
            cur = await assertSafePublicUrl(new URL(loc, cur).toString(), {
              allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
            });
            continue;
          }
          const firstHtml = await readBoundedText(r, 2_000_000).catch(() => '');
          if (firstHtml && firstHtml.length > 150) {
            parseHtmlFields(firstHtml);
            const hiddenJump =
              firstHtml.match(/id=["']url["'][^>]+value=["']([^"']+)["']/i)?.[1] ||
              firstHtml.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)/i)?.[1] ||
              '';
            if (hiddenJump) {
              const jumped = await assertSafePublicUrl(new URL(decodeHtml(hiddenJump), cur).toString(), {
                allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
              }).catch(() => '');
              if (jumped && jumped !== cur) {
                cur = jumped;
                continue;
              }
            }
          }
          break;
        }
        targetUrl = cur;
        goodsId = extractId(targetUrl) || goodsId;
      } catch {
        targetUrl = '';
      }
    } else if (goodsId) {
      targetUrl = `https://m.shein.com/ar/pdsearch/${goodsId}/`;
    }

    const tryUrls = Array.from(
      new Set(
        [
          goodsId ? `https://ar.shein.com/-p-${goodsId}.html?currency=SAR&lang=ar` : '',
          goodsId ? `https://m.shein.com/ar/product-itemv2-${goodsId}.html` : '',
          /^https?:\/\//i.test(targetUrl) ? forceSaudiArSheinDomain(targetUrl) : '',
        ].filter(Boolean),
      ),
    );

    for (const candidateUrl of tryUrls) {
      if (titleAr && imageUrl && priceSar > 0) break;
      try {
        const safeCandidate = await assertSafePublicUrl(candidateUrl, {
          allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
        });
        const resp = await fetch(safeCandidate, {
          redirect: 'manual',
          signal: AbortSignal.timeout(5500),
          headers: {
            ...buildSaudiSheinHeaders(),
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
        });
        const html = await readBoundedText(resp, 2_000_000).catch(() => '');
        if (!html || html.length < 300) continue;
        parseHtmlFields(html);
      } catch {
        // continue to next candidate
      }
    }

    if (!titleAr) {
      titleAr = extractSharedTitleFallback(rawInput);
    }

    if (!titleAr && goodsId) {
      const slugMatch = targetUrl.match(/shein\.com\/(?:[a-z]{2}\/)?([^/?]+)-p-\d+\.html/i);
      if (slugMatch?.[1]) {
        try {
          titleAr = decodeURIComponent(slugMatch[1]).replace(/-/g, ' ').trim();
        } catch {
          titleAr = `منتج SHEIN #${goodsId}`;
        }
      } else {
        titleAr = `منتج SHEIN #${goodsId}`;
      }
    }

    if (!goodsId && !titleAr) {
      return res.status(400).json({
        ok: false,
        error: 'لم يتم العثور على معرّف منتج SHEIN — الصق نص المشاركة الكامل أو الرابط أو رقم المنتج',
      });
    }

    const safeProductUrl = goodsId
      ? `https://m.shein.com/ar/pdsearch/${goodsId}/`
      : /^https?:\/\//i.test(targetUrl)
      ? targetUrl
      : '';

    return res.json({
      ok: true,
      product: {
        goodsId,
        productUrl: safeProductUrl,
        titleAr: (titleAr || `منتج SHEIN #${goodsId}`).slice(0, 220),
        priceSar: priceSar > 0 ? priceSar : 0,
        retailPriceSar: retailPriceSar > priceSar ? retailPriceSar : undefined,
        variantPrices: Object.keys(variantPrices).length > 0 ? variantPrices : undefined,
        imageUrl: /^https?:\/\//i.test(imageUrl) ? imageUrl : '',
        colors,
        sizes,
        partial: priceSar <= 0 || !imageUrl,
      },
    });
  });

  // Fast server-side batched SHEIN product fetcher & price sync (concurrency pool + TTL cache)
  const sheinBatchCache = new Map<
    string,
    {
      at: number;
      product: {
        goodsId: string;
        productUrl: string;
        titleAr: string;
        priceSar: number;
        retailPriceSar?: number;
        variantPrices?: Record<string, number>;
        imageUrl: string;
        colors: string[];
        sizes: string[];
      };
    }
  >();

  app.post('/api/shein-batch', async (req, res) => {
    const body = (req.body || {}) as {
      inputs?: string[];
      forceRefresh?: boolean;
    };
    const rawInputs = Array.isArray(body.inputs)
      ? body.inputs
          .map((s) => String(s || '').trim().slice(0, 1200))
          .filter(Boolean)
          .slice(0, 99)
      : [];
    const forceRefresh = Boolean(body.forceRefresh);
    if (rawInputs.length === 0) {
      return res.status(400).json({ ok: false, error: 'أرسل قائمة روابط أو معرفات SHEIN' });
    }

    const ua =
      'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
    const decodeHtml = (s: string) =>
      s
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\\u002F/gi, '/')
        .replace(/\\\//g, '/')
        .trim();
    const normalizeImg = (raw: string): string => {
      let u = decodeHtml(raw).replace(/\s+/g, '');
      if (!u) return '';
      if (u.startsWith('//')) u = `https:${u}`;
      if (u.startsWith('http://')) u = `https://${u.slice(7)}`;
      return /^https?:\/\//i.test(u) ? u : '';
    };
    const extractIdFast = (txt: string): string =>
      txt.match(/-p-(\d{5,})\.html/i)?.[1] ||
      txt.match(/product-itemv2-(\d{5,})\.html/i)?.[1] ||
      txt.match(/pdsearch\/(\d{5,})/i)?.[1] ||
      txt.match(/(?:goods_id|goodsId|id)["'=:\s]+(\d{5,})/i)?.[1] ||
      txt.match(/\b(\d{6,12})\b/)?.[1] ||
      '';

    const fetchOne = async (input: string) => {
      const cacheKey = input.toLowerCase();
      const cached = sheinBatchCache.get(cacheKey);
      if (!forceRefresh && cached && Date.now() - cached.at < 180_000) {
        return { input, ok: true, product: cached.product, cached: true };
      }

      let gid = extractIdFast(input);
      let url = input.match(/https?:\/\/[^\s"'<>]+/i)?.[0] || '';
      if (url && !gid) {
        try {
          let cur = await assertSafePublicUrl(url, { allowedHosts: SHEIN_AND_SHORTENER_HOSTS });
          for (let h = 0; h < 4; h++) {
            const r = await fetch(cur, {
              method: 'GET',
              redirect: 'manual',
              signal: AbortSignal.timeout(4500),
              headers: { 'User-Agent': ua, 'Accept-Language': 'ar-SA,ar;q=0.9' },
            });
            const loc = r.headers.get('location');
            if (loc && r.status >= 300 && r.status < 400) {
              await r.body?.cancel().catch(() => undefined);
              cur = await assertSafePublicUrl(new URL(loc, cur).toString(), {
                allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
              });
              gid = extractIdFast(cur) || gid;
              if (gid) break;
              continue;
            }
            const snippet = await readBoundedText(r, 256_000).catch(() => '');
            gid =
              extractIdFast(snippet) ||
              snippet.match(/goods_id["'=:\s]+(\d{5,})/i)?.[1] ||
              gid;
            break;
          }
          url = cur;
        } catch {
          // ignore
        }
      }

      if (!gid) {
        return { input, ok: false, error: 'لم يتم العثور على Goods ID' };
      }

      const cachedById = sheinBatchCache.get(`id:${gid}`);
      if (!forceRefresh && cachedById && Date.now() - cachedById.at < 180_000) {
        return { input, ok: true, product: cachedById.product, cached: true };
      }

      let titleAr = '';
      let imageUrl = '';
      let priceSar = 0;
      let retailPriceSar = 0;
      let colors: string[] = [];
      let sizes: string[] = [];
      const variantPrices: Record<string, number> = {};

      const candidateUrls = [
        `https://ar.shein.com/-p-${gid}.html?currency=SAR&lang=ar`,
        `https://m.shein.com/ar/product-itemv2-${gid}.html`,
      ];

      for (const cand of candidateUrls) {
        if (titleAr && imageUrl && priceSar > 0) break;
        try {
          const safeCand = await assertSafePublicUrl(cand, {
            allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
          });
          const resp = await fetch(safeCand, {
            redirect: 'manual',
            signal: AbortSignal.timeout(4800),
            headers: {
              ...buildSaudiSheinHeaders(),
              Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
            },
          });
          const html = await readBoundedText(resp, 1_500_000).catch(() => '');
          if (!html || html.length < 300) continue;

          if (!titleAr) {
            const rawT =
              html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
              html.match(/"goods_name"\s*:\s*"([^"\\]{3,160})"/i)?.[1] ||
              '';
            const cleanT = decodeHtml(rawT)
              .replace(/\s*\|\s*SHEIN.*$/i, '')
              .replace(/^SHEIN\s*[-–|:]?\s*/i, '')
              .trim();
            if (cleanT && !/captcha|robot|shein$/i.test(cleanT)) titleAr = cleanT;
          }
          if (!imageUrl) {
            const rawImg =
              html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
              html.match(/"goods_img"\s*:\s*"([^"]+)"/i)?.[1] ||
              html.match(/\/\/img\.ltwebstatic\.com\/[^"'\s)\\]+\.(?:webp|jpg|jpeg|png)/i)?.[0] ||
              '';
            const norm = normalizeImg(rawImg);
            if (norm && !/shein_logo|logo|placeholder/i.test(norm)) imageUrl = norm;
          }
          if (priceSar <= 0) {
            const promoCands: number[] = [];
            const promoRxs = [
              /"(?:promotionPrice|specialPrice|discountPrice|couponPrice|campaignPrice|flashSalePrice)"\s*:\s*\{[^}]{0,140}"amount"\s*:\s*"?([\d.,]+)"?/i,
              /"(?:unit_discount_price|unitDiscountPrice|actualPrice|special_price|promotion_price|discount_price|sale_price)"\s*:\s*"?([\d.,]+)"?/i,
              /"salePrice"\s*:\s*\{[^}]{0,140}"amount"\s*:\s*"?([\d.,]+)"?/i,
            ];
            for (const rx of promoRxs) {
              const m = html.match(rx);
              if (m?.[1]) {
                const n = Number(m[1].replace(/,/g, ''));
                if (Number.isFinite(n) && n > 0 && n < 50000) promoCands.push(n);
              }
            }
            const retailM = html.match(
              /"(?:retailPrice|originPrice|marketPrice)"\s*:\s*\{[^}]{0,140}"amount"\s*:\s*"?([\d.,]+)"?/i,
            );
            if (retailM?.[1]) {
              const rn = Number(retailM[1].replace(/,/g, ''));
              if (Number.isFinite(rn) && rn > 0) retailPriceSar = rn;
            }
            if (promoCands.length > 0) {
              priceSar = Math.min(...promoCands);
            } else {
              const fallbackP =
                html.match(/<meta[^>]+property=["']product:price:amount["'][^>]+content=["']([\d.,]+)["']/i)?.[1] ||
                html.match(/"goods_price"\s*:\s*"?([\d.,]+)"?/i)?.[1] ||
                '';
              const fn = Number(fallbackP.replace(/,/g, ''));
              if (Number.isFinite(fn) && fn > 0 && fn < 50000) priceSar = fn;
            }
          }
          if (sizes.length === 0) {
            const sm = Array.from(
              html.matchAll(/"attr_value_name"\s*:\s*"(XXS|XS|S|M|L|XL|XXL|3XL|4XL|5XL|\d{2})"/gi),
            ).map((m) => m[1].toUpperCase());
            if (sm.length > 0) sizes = Array.from(new Set(sm)).slice(0, 10);
          }
          if (colors.length === 0) {
            const cm = html.match(/"mainSaleAttribute"[^}]*"attr_value"\s*:\s*"([^"]{2,30})"/i)?.[1];
            if (cm) colors = [decodeHtml(cm)];
          }
          const skuBlocks = html.matchAll(
            /"(?:attr_value_name|attr_value)"\s*:\s*"(XXS|XS|S|M|L|XL|XXL|3XL|4XL|5XL|\d{2})"[^}]{0,360}?"(?:promotionPrice|specialPrice|discountPrice|salePrice)"\s*:\s*\{[^}]{0,120}"amount"\s*:\s*"?([\d.,]+)"?/gi,
          );
          for (const m of skuBlocks) {
            const sz = m[1].toUpperCase();
            const pv = Number(m[2].replace(/,/g, ''));
            if (sz && Number.isFinite(pv) && pv > 0 && pv < 50000) {
              variantPrices[sz] = variantPrices[sz] ? Math.min(variantPrices[sz], pv) : pv;
            }
          }
        } catch {
          // try next candidate
        }
      }

      const product = {
        goodsId: gid,
        productUrl: `https://m.shein.com/ar/pdsearch/${gid}/`,
        titleAr: (titleAr || `منتج SHEIN #${gid}`).slice(0, 220),
        priceSar: priceSar > 0 ? priceSar : 0,
        retailPriceSar: retailPriceSar > priceSar ? retailPriceSar : undefined,
        variantPrices: Object.keys(variantPrices).length > 0 ? variantPrices : undefined,
        imageUrl,
        colors,
        sizes,
      };
      sheinBatchCache.set(cacheKey, { at: Date.now(), product });
      sheinBatchCache.set(`id:${gid}`, { at: Date.now(), product });
      return { input, ok: true, product, cached: false };
    };

    const results: Array<Awaited<ReturnType<typeof fetchOne>>> = new Array(rawInputs.length);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(6, rawInputs.length) }, async () => {
      while (cursor < rawInputs.length) {
        const idx = cursor++;
        results[idx] = await fetchOne(rawInputs[idx]);
      }
    });
    await Promise.all(workers);
    return res.json({ ok: true, results });
  });

  // Extract large SHEIN shared carts (up to 99 items, fast O(N) scan with zero backtracking hang)
  app.post('/api/shein-cart', async (req, res) => {
    const bodyObj = (req.body || {}) as { input?: string; url?: string };
    const rawInput = String(bodyObj.input || bodyObj.url || '').trim().slice(0, 16000);
    if (!rawInput) {
      return res.status(400).json({ ok: false, error: 'أدخل رابط سلة SHEIN أو رابط المشاركة المختصر' });
    }

    const MAX_CART_ITEMS = 99;
    const decodeHtml = (s: string) =>
      s
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\\u002F/gi, '/')
        .replace(/\\\//g, '/')
        .trim();

    const normalizeImg = (raw: string): string => {
      let u = decodeHtml(raw).replace(/\s+/g, '');
      if (!u) return '';
      if (u.startsWith('//')) u = `https:${u}`;
      if (u.startsWith('http://')) u = `https://${u.slice(7)}`;
      return /^https?:\/\//i.test(u) ? u : '';
    };

    interface ExtractedCartRow {
      goodsId: string;
      title: string;
      imageUrl: string;
      priceSar: number;
      retailPriceSar?: number;
      quantity: number;
      color: string;
      size: string;
      productUrl: string;
    }

    const dedupeItems = (rows: ExtractedCartRow[]): ExtractedCartRow[] => {
      const seen = new Map<string, ExtractedCartRow>();
      for (const r of rows) {
        if (!r.goodsId || seen.size >= MAX_CART_ITEMS) continue;
        const key = `${r.goodsId}::${r.color}::${r.size}`;
        const existing = seen.get(key);
        if (existing) {
          existing.quantity = Math.min(99, existing.quantity + r.quantity);
          if (!existing.imageUrl && r.imageUrl) existing.imageUrl = r.imageUrl;
          if (r.priceSar > 0 && (existing.priceSar <= 0 || r.priceSar < existing.priceSar)) {
            existing.priceSar = r.priceSar;
          }
          if ((!existing.title || existing.title.startsWith('منتج SHEIN')) && r.title) {
            existing.title = r.title;
          }
        } else {
          seen.set(key, { ...r });
        }
      }
      return Array.from(seen.values()).slice(0, MAX_CART_ITEMS);
    };

    const parseJsonCartItems = (html: string): ExtractedCartRow[] => {
      const found: ExtractedCartRow[] = [];

      // Fast non-backtracking scan over every "goods_id" / "goodsId" occurrence
      const idRx = /"(?:goods_id|goodsId)"\s*:\s*"?(\d{5,12})"?/g;
      let match: RegExpExecArray | null;
      while ((match = idRx.exec(html)) !== null && found.length < MAX_CART_ITEMS * 3) {
        const goodsId = match[1];
        // Bound slice strictly before the NEXT goods_id so adjacent product prices never bleed
        const prevIdx = html.lastIndexOf('"goods_id"', Math.max(0, match.index - 1));
        const sliceStart = Math.max(0, prevIdx >= 0 ? Math.max(prevIdx + 10, match.index - 180) : match.index - 180);
        const nextGoodsIdx = html.indexOf('"goods_id"', match.index + 12);
        const nextGoodsCamelIdx = html.indexOf('"goodsId"', match.index + 12);
        const nearestNext =
          nextGoodsIdx > 0 && nextGoodsCamelIdx > 0
            ? Math.min(nextGoodsIdx, nextGoodsCamelIdx)
            : Math.max(nextGoodsIdx, nextGoodsCamelIdx);
        const sliceEnd =
          nearestNext > 0
            ? Math.min(html.length, nearestNext, match.index + 1500)
            : Math.min(html.length, match.index + 1500);
        const chunk = html.slice(sliceStart, sliceEnd);

        const titleRaw =
          chunk.match(/"(?:goods_name|goodsTitle|goods_title|title)"\s*:\s*"([^"\\]{2,180})"/i)?.[1] ||
          '';
        const imgRaw =
          chunk.match(/"(?:goods_img|original_img|origin_image|goodsThumb|imageUrl|thumb)"\s*:\s*"([^"]+)"/i)?.[1] ||
          '';

        // Prefer real active discounted/promo prices over retailPrice
        const priceCandidates: number[] = [];
        const promoPatterns = [
          /"(?:promotionPrice|specialPrice|discountPrice|couponPrice|campaignPrice|flashSalePrice)"\s*:\s*\{[^}]{0,140}"amount"\s*:\s*"?([\d.,]+)"?/i,
          /"(?:unit_discount_price|unitDiscountPrice|actualPrice|special_price|promotion_price|discount_price|sale_price)"\s*:\s*"?([\d.,]+)"?/i,
          /"salePrice"\s*:\s*\{[^}]{0,140}"amount"\s*:\s*"?([\d.,]+)"?/i,
          /"unitPrice"\s*:\s*"?([\d.,]+)"?/i,
        ];
        for (const prx of promoPatterns) {
          const pm = chunk.match(prx);
          if (pm?.[1]) {
            const num = Number(pm[1].replace(/,/g, ''));
            if (Number.isFinite(num) && num > 0 && num < 50000) priceCandidates.push(num);
          }
        }
        const retailRaw =
          chunk.match(/"(?:retailPrice|originPrice|marketPrice)"\s*:\s*\{[^}]{0,140}"amount"\s*:\s*"?([\d.,]+)"?/i)?.[1] ||
          chunk.match(/"(?:goods_price|priceSar|price)"\s*:\s*"?([\d.,]+)"?/i)?.[1] ||
          '0';
        const retailVal = Number(retailRaw.replace(/,/g, '')) || 0;
        const price =
          priceCandidates.length > 0
            ? Math.min(...priceCandidates)
            : Number.isFinite(retailVal) && retailVal > 0 && retailVal < 50000
            ? retailVal
            : 0;

        // Ignore empty metadata-only mentions that have neither title nor price nor image
        if (!titleRaw && price <= 0 && !imgRaw) continue;

        const qtyStr =
          chunk.match(/"(?:goods_num|quantity|qty|buy_num|cartNum)"\s*:\s*"?(\d{1,2})"?/i)?.[1] || '1';
        const sizeRaw =
          chunk.match(/"(?:size|attr_value_name)"\s*:\s*"(XXS|XS|S|M|L|XL|XXL|3XL|4XL|5XL|\d{2}|One Size)"/i)?.[1] ||
          '';
        const colorRaw =
          chunk.match(/"(?:color|color_name)"\s*:\s*"([^"\\]{1,40})"/i)?.[1] || '';

        const qty = Math.max(1, Math.min(99, Number(qtyStr) || 1));

        found.push({
          goodsId,
          title: decodeHtml(titleRaw || `منتج SHEIN #${goodsId}`),
          imageUrl: normalizeImg(imgRaw),
          priceSar: price,
          retailPriceSar: retailVal > price ? retailVal : undefined,
          quantity: qty,
          color: decodeHtml(colorRaw),
          size: sizeRaw.trim(),
          productUrl: `https://m.shein.com/ar/pdsearch/${goodsId}/`,
        });
      }

      // Strategy 2: fallback SHEIN product links inside page HTML or pasted multi-link text
      if (found.length === 0) {
        const linkMatches = html.matchAll(/(?:-p-(\d{5,12})\.html|pdsearch\/(\d{5,12}))/gi);
        for (const lm of linkMatches) {
          const gid = lm[1] || lm[2];
          if (!gid) continue;
          found.push({
            goodsId: gid,
            title: `منتج SHEIN #${gid}`,
            imageUrl: '',
            priceSar: 0,
            quantity: 1,
            color: '',
            size: '',
            productUrl: `https://m.shein.com/ar/pdsearch/${gid}/`,
          });
          if (found.length >= MAX_CART_ITEMS) break;
        }
      }

      return dedupeItems(found);
    };

    const urlMatch = rawInput.match(/https?:\/\/[^\s"'<>]+/i);
    if (!urlMatch) {
      const items = parseJsonCartItems(rawInput);
      if (items.length > 0) {
        return res.json({
          ok: true,
          finalUrl: '',
          items,
          totalItems: items.length,
          truncatedTo99: items.length >= MAX_CART_ITEMS,
          source: 'partial_links',
        });
      }
      return res.status(400).json({ ok: false, error: 'الرجاء لصق رابط سلة SHEIN أو روابط المنتجات' });
    }

    const ua =
      'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    const isShcOrShared = isSheinSharedCartInput(rawInput);
    let currentUrl = '';
    let collectedHtml = '';
    let lastStatus = 200;
    let detectedGroupId = extractGroupIdAndShc(rawInput).groupId;
    let detectedShc = extractGroupIdAndShc(rawInput).shc;
    const sessionCookiePairs: string[] = [];

    try {
      const initialTarget = isShcOrShared
        ? forceSaudiArSheinDomain(urlMatch[0], rawInput)
        : urlMatch[0];
      currentUrl = await assertSafePublicUrl(initialTarget, {
        allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
      });

      for (let hop = 0; hop < 6; hop++) {
        currentUrl = await assertSafePublicUrl(currentUrl, {
          allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
        });
        if (/[?#&]d=z?[A-Za-z0-9_-]{8,}/.test(currentUrl) || /[?#&]cart=/.test(currentUrl)) {
          return res.json({
            ok: true,
            finalUrl: currentUrl,
            items: [],
            totalItems: 0,
            source: 'seloo_share',
          });
        }
        const hopMeta = extractGroupIdAndShc(currentUrl);
        if (hopMeta.groupId) detectedGroupId = hopMeta.groupId;
        if (hopMeta.shc) detectedShc = hopMeta.shc;

        const resp = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(6000),
          headers: {
            ...buildSaudiSheinHeaders(sessionCookiePairs.join('; ')),
            'User-Agent': ua,
            Accept: 'text/html,application/xhtml+xml,application/json,*/*;q=0.8',
          },
        });
        lastStatus = resp.status;
        const setCookieHeader = resp.headers.get('set-cookie');
        if (setCookieHeader) {
          for (const rawPair of setCookieHeader.split(/,(?=\s*[A-Za-z0-9_.-]+=)/)) {
            const pair = rawPair.split(';')[0]?.trim();
            if (pair && pair.includes('=')) sessionCookiePairs.push(pair);
          }
        }
        const loc = resp.headers.get('location');
        if (loc && resp.status >= 300 && resp.status < 400) {
          await resp.body?.cancel().catch(() => undefined);
          const nextRaw = new URL(loc, currentUrl).toString();
          const locMeta = extractGroupIdAndShc(nextRaw);
          if (locMeta.groupId) detectedGroupId = locMeta.groupId;
          if (locMeta.shc) detectedShc = locMeta.shc;
          currentUrl = isShcOrShared ? forceSaudiArSheinDomain(nextRaw, rawInput) : nextRaw;
          continue;
        }
        collectedHtml = await readBoundedText(resp, 3_500_000).catch(() => '');
        const htmlMeta = extractGroupIdAndShc(collectedHtml);
        if (htmlMeta.groupId && !detectedGroupId) detectedGroupId = htmlMeta.groupId;
        if (htmlMeta.shc && !detectedShc) detectedShc = htmlMeta.shc;

        const selooTokenEarly = collectedHtml.match(/https?:\/\/seloo-cart\.vercel\.app\/[^\s"'<>]+/i)?.[0];
        if (selooTokenEarly) {
          return res.json({
            ok: true,
            finalUrl: selooTokenEarly,
            items: [],
            totalItems: 0,
            source: 'seloo_share',
          });
        }
        const metaJump =
          collectedHtml.match(/id=["']url["'][^>]+value=["']([^"']+)["']/i)?.[1] ||
          collectedHtml.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)/i)?.[1] ||
          collectedHtml.match(/(?:window\.location(?:\.href)?|location\.replace)\s*(?:=|\()\s*["'](https?:\/\/[^"']+)["']/i)?.[1] ||
          '';
        if (metaJump) {
          const nextU = new URL(decodeHtml(metaJump), currentUrl).toString();
          const coerced = isShcOrShared ? forceSaudiArSheinDomain(nextU, rawInput) : nextU;
          const safeNext = await assertSafePublicUrl(coerced, {
            allowedHosts: SHEIN_AND_SHORTENER_HOSTS,
          }).catch(() => '');
          if (safeNext && safeNext !== currentUrl) {
            currentUrl = safeNext;
            continue;
          }
        }
        break;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر فتح رابط سلة SHEIN';
      return res.status(400).json({ ok: false, error: msg });
    }

    const selooShareInHtml = collectedHtml.match(/https?:\/\/seloo-cart\.vercel\.app\/[^\s"'<>]+/i)?.[0];
    if (selooShareInHtml) {
      return res.json({
        ok: true,
        finalUrl: selooShareInHtml,
        items: [],
        totalItems: 0,
        source: 'seloo_share',
      });
    }

    // عند توفر group_id (أو رابط shc=)، نستدعي واجهة سلة السعودية الرسمية على ar.shein.com بعملة SAR مباشرة
    const saudiLandingUrl = detectedGroupId
      ? `https://ar.shein.com/cart/share/landing?group_id=${encodeURIComponent(detectedGroupId)}&currency=SAR&lang=ar${
          detectedShc ? `&shc=${encodeURIComponent(detectedShc)}` : ''
        }`
      : forceSaudiArSheinDomain(currentUrl, rawInput);

    let bffItems: Array<ExtractedCartRow & { priceSource?: 'web_estimated' }> = [];
    if (detectedGroupId) {
      bffItems = await fetchSaudiSharedCartViaBff({
        groupId: detectedGroupId,
        landingUrl: saudiLandingUrl,
        sessionCookies: sessionCookiePairs.join('; '),
      });
    }

    const htmlItems = parseJsonCartItems(collectedHtml || rawInput).map((row) => ({
      ...row,
      productUrl: row.goodsId ? `https://ar.shein.com/-p-${row.goodsId}.html` : row.productUrl,
      priceSource: 'web_estimated' as const,
    }));

    const items = bffItems.length > 0 ? bffItems : htmlItems;
    if (items.length === 0) {
      return res.status(lastStatus === 404 ? 404 : 422).json({
        ok: false,
        finalUrl: saudiLandingUrl || currentUrl,
        status: lastStatus,
        error:
          'لم تُعثر عناصر مقروءة مباشرة في صفحة السلة (قد يتطلب رابط المشاركة جلسة تطبيق SHEIN أو أن الروابط محمية). جرّب فتح الرابط عبر التطبيق أو لصق روابط القطع.',
      });
    }

    const estimatedTotalSar = Number(
      items.reduce((sum, it) => sum + (it.priceSar || 0) * (it.quantity || 1), 0).toFixed(2),
    );

    return res.json({
      ok: true,
      finalUrl: saudiLandingUrl || currentUrl,
      items,
      totalItems: items.length,
      estimatedTotalSar,
      priceSource: 'web_estimated',
      saudiDomainEnforced: true,
      truncatedTo99: items.length >= MAX_CART_ITEMS,
      source: bffItems.length > 0 ? 'shein_ar_saudi_bff' : 'shein_cart_ar',
    });
  });

  // Camera Barcode / QR / Shipment Label Vision Decoder fallback for browsers without BarcodeDetector
  app.post('/api/scan-barcode-image', async (req, res) => {
    try {
      const { imageDataUrl } = (req.body || {}) as { imageDataUrl?: string };
      if (!imageDataUrl) {
        return res.status(400).json({ ok: false, error: 'صورة الباركود مطلوبة' });
      }
      const parsedImg = parseDataUrl(imageDataUrl);
      if (!parsedImg) {
        return res.status(400).json({ ok: false, error: 'صيغة الصورة غير صالحة' });
      }
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        return res.status(503).json({
          ok: false,
          error: 'مفتاح Gemini API غير مهيأ — استخدم المسح التلقائي المباشر أو الإدخال اليدوي.',
        });
      }
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.data } },
            {
              text: [
                'اقرأ رقم الباركود أو رمز QR أو رقم التتبع أو رقم المنتج (SKU / Goods ID / Waybill / Order No) الظاهر في هذه الصورة بدقة تامة.',
                'أعد JSON فقط يحتوي على:',
                '- code: الرمز الأساسي المقروء بدون مسافات زائدة.',
                '- kind: "tracking" أو "order" أو "product" أو "waybill".',
                '- rawText: أي نص أو رقم تتبع إضافي على الملصق.',
              ].join('\n'),
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              code: { type: Type.STRING },
              kind: { type: Type.STRING },
              rawText: { type: Type.STRING },
            },
          },
        },
      });
      const json = JSON.parse((response.text ?? '{}').trim()) as {
        code?: string;
        kind?: string;
        rawText?: string;
      };
      const code = String(json.code || '').trim();
      if (!code) {
        return res.status(422).json({ ok: false, error: 'لم يتم التعرف على باركود واضح في الصورة' });
      }
      return res.json({
        ok: true,
        code,
        kind: json.kind || 'tracking',
        rawText: json.rawText || code,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر قراءة الباركود من الصورة';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  // Arabic & English Coupon OCR Extractor ("بدون حد أدنى" -> minOrderSar = 0)
  app.post('/api/parse-coupon-ocr', async (req, res) => {
    const parseDeterministicCoupon = (rawText: string) => {
      const text = rawText.replace(/\s+/g, ' ').trim();
      const lower = text.toLowerCase();
      const noMinimumDetected =
        /بدون\s*حد\s*[أاإ]دنى|دون\s*حد\s*[أاإ]دنى|لا\s*يوجد\s*حد\s*[أاإ]دنى|على\s*جميع\s*المنتجات|لجميع\s*المنتجات|no\s*min(?:imum)?(?:\s*spend)?|all\s*items/i.test(
          lower,
        );
      let minOrderSar = 0;
      if (!noMinimumDetected) {
        const minMatch = text.match(
          /(?:الحد\s*الأدنى|حد\s*أدنى|للطلبات\s*فوق|عند\s*الشراء\s*بأكثر\s*من|min(?:imum)?(?:\s*order)?(?:\s*spend)?)\D{0,15}(\d{1,5}(?:\.\d{1,2})?)/i,
        );
        if (minMatch?.[1]) minOrderSar = Number(minMatch[1]) || 0;
      }

      let type: 'percent' | 'fixedSar' = 'percent';
      let value = 0;
      const pctMatch = text.match(/(\d{1,2}(?:\.\d{1,2})?)\s*[%٪]/);
      const sarMatch = text.match(/(\d{1,4}(?:\.\d{1,2})?)\s*(?:ر\.?\s*س|ريال\s*سعودي|SAR|SR)/i);
      if (pctMatch?.[1]) {
        type = 'percent';
        value = Number(pctMatch[1]) || 0;
      } else if (sarMatch?.[1]) {
        type = 'fixedSar';
        value = Number(sarMatch[1]) || 0;
      }

      const maxCapMatch = text.match(
        /(?:حد\s*[أاإ]قصى\s*(?:للخصم)?|بحد\s*[أاإ]قصى|سقف\s*الخصم|max(?:imum)?\s*discount|capped\s*at|up\s*to)\D{0,15}(\d{1,5}(?:\.\d{1,2})?)/i,
      );
      const maxDiscountSar = maxCapMatch?.[1] ? Math.max(0, Number(maxCapMatch[1]) || 0) : 0;

      const excludeDiscountedItems =
        /لا\s*يشمل\s*(?:منتجات\s*)?(?:العرض\s*السريع|التخفيضات|الخصومات|الفلاش)|غير\s*مشمول\s*بالتخفيض|exclude\s*(?:flash|sale|discounted)|non-?sale/i.test(
          lower,
        );

      const excludedKeywords: string[] = [];
      if (/فلاش|عرض\s*سريع|flash/i.test(lower)) excludedKeywords.push('فلاش', 'flash');
      if (/لا\s*يشمل\s*الإكسسوار|بدون\s*اكسسوار|exclude\s*accessor/i.test(lower)) {
        excludedKeywords.push('إكسسوار', 'اكسسوار');
      }
      if (/لا\s*يشمل\s*الأحذية|exclude\s*shoes/i.test(lower)) {
        excludedKeywords.push('حذاء', 'أحذية', 'صندل');
      }

      const codeCandidate =
        text.match(/(?:كود|رمز|الكوبون|code|coupon)\s*[:#\-]?\s*([A-Z0-9_-]{3,20})/i)?.[1] ||
        text.match(/\b([A-Z][A-Z0-9_-]{3,16})\b/)?.[1] ||
        '';

      return {
        code: codeCandidate.toUpperCase(),
        type,
        value,
        minOrderSar,
        maxDiscountSar,
        excludeDiscountedItems,
        excludedKeywords,
        noMinimumDetected,
        detectedText: text.slice(0, 400),
      };
    };

    try {
      const body = (req.body || {}) as {
        imageDataUrl?: string;
        imageBase64?: string;
        mimeType?: string;
        textHint?: string;
        textInput?: string;
      };
      const textHint = body.textHint || body.textInput || '';
      const imageDataUrl =
        body.imageDataUrl ||
        (body.imageBase64
          ? `data:${body.mimeType || 'image/png'};base64,${body.imageBase64}`
          : '');

      if (textHint && !imageDataUrl) {
        const result = parseDeterministicCoupon(textHint);
        return res.json({ ok: true, result, parsed: result, via: 'text_parser' });
      }

      if (!imageDataUrl) {
        return res.status(400).json({ ok: false, error: 'أرفق صورة الكوبون أو نص الشروط للتحليل' });
      }

      const parsed = parseDataUrl(imageDataUrl);
      if (!parsed) {
        return res.status(400).json({ ok: false, error: 'صيغة صورة الكوبون غير صالحة' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        const fallback = parseDeterministicCoupon(textHint || '');
        return res.json({
          ok: true,
          result: fallback,
          parsed: fallback,
          via: 'fallback_no_key',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = [
        'اقرأ لقطة شاشة كوبون الخصم المرفقة بدقة (خاصة النصوص العربية مثل: «بدون حد أدنى»، «على جميع المنتجات»، «لا يوجد حد أدنى»، «حد أقصى للخصم»، «لا يشمل العرض السريع» أو حدود الريال السعودي).',
        'استخرج:',
        '- code: كود الخصم بالإنجليزية والأرقام إن ظهر.',
        '- type: "percent" إذا كان نسبة مئوية % أو ٪، أو "fixedSar" إذا كان مبلغاً ثابتاً بالريال السعودي.',
        '- value: الرقم العددي لقيمة الخصم.',
        '- noMinimumDetected: true إذا وردت عبارة (بدون حد أدنى / دون حد أدنى / لا يوجد حد أدنى / على جميع المنتجات / No minimum).',
        '- minOrderSar: يجب أن يكون 0 تماماً إذا كان noMinimumDetected=true، وإلا الحد الأدنى بالريال السعودي.',
        '- maxDiscountSar: الحد الأقصى للخصم بالريال السعودي إن وُجد (وإلا 0).',
        '- excludeDiscountedItems: true إذا ذُكر أن الكوبون لا يشمل المنتجات المخفضة أو العرض السريع (Flash Sale).',
        '- excludedKeywords: قائمة مصفوفة كلمات قصيرة لأي فئات أو أنواع مستثناة إن ذُكرت.',
        '- detectedText: النص العربي/الإنجليزي المقروء من الكوبون.',
        textHint ? `نص مساعد من المستخدم: ${String(textHint).slice(0, 300)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType: parsed.mimeType, data: parsed.data } },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              code: { type: Type.STRING },
              type: { type: Type.STRING },
              value: { type: Type.NUMBER },
              minOrderSar: { type: Type.NUMBER },
              maxDiscountSar: { type: Type.NUMBER },
              excludeDiscountedItems: { type: Type.BOOLEAN },
              excludedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              noMinimumDetected: { type: Type.BOOLEAN },
              detectedText: { type: Type.STRING },
            },
          },
        },
      });

      const rawJson = JSON.parse((response.text ?? '{}').trim()) as {
        code?: string;
        type?: string;
        value?: number;
        minOrderSar?: number;
        maxDiscountSar?: number;
        excludeDiscountedItems?: boolean;
        excludedKeywords?: string[];
        noMinimumDetected?: boolean;
        detectedText?: string;
      };

      const detCheck = parseDeterministicCoupon(`${rawJson.detectedText || ''} ${textHint || ''}`);
      const noMin = Boolean(rawJson.noMinimumDetected) || detCheck.noMinimumDetected;
      const mergedKeywords = Array.from(
        new Set([
          ...(Array.isArray(rawJson.excludedKeywords) ? rawJson.excludedKeywords.map((s) => String(s).trim()).filter(Boolean) : []),
          ...detCheck.excludedKeywords,
        ]),
      );

      const result = {
        code: String(rawJson.code || detCheck.code || '').toUpperCase().trim(),
        type: rawJson.type === 'fixedSar' ? 'fixedSar' : 'percent',
        value: Number(rawJson.value) > 0 ? Number(rawJson.value) : detCheck.value,
        minOrderSar: noMin ? 0 : Math.max(0, Number(rawJson.minOrderSar ?? detCheck.minOrderSar) || 0),
        maxDiscountSar: Math.max(0, Number(rawJson.maxDiscountSar ?? detCheck.maxDiscountSar) || 0),
        excludeDiscountedItems:
          Boolean(rawJson.excludeDiscountedItems) || detCheck.excludeDiscountedItems,
        excludedKeywords: mergedKeywords,
        noMinimumDetected: noMin,
        detectedText: String(rawJson.detectedText || detCheck.detectedText || ''),
      };

      return res.json({
        ok: true,
        via: 'gemini_ocr',
        result,
        parsed: result,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر قراءة صورة الكوبون';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  // SSRF-hardened SHEIN image proxy so product thumbnails load reliably in browser & canvas screenshots
  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      return res.status(400).send('Missing url');
    }
    try {
      let safeUrl = await assertSafePublicUrl(rawUrl, {
        allowedHosts: ['ltwebstatic.com', 'shein.com'],
      });
      let upstream: Response | null = null;
      for (let hop = 0; hop < 3; hop++) {
        const resp = await fetch(safeUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
            Referer: 'https://m.shein.com/',
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          },
        });
        const loc = resp.headers.get('location');
        if (loc && resp.status >= 300 && resp.status < 400) {
          await resp.body?.cancel();
          safeUrl = await assertSafePublicUrl(new URL(loc, safeUrl).toString(), {
            allowedHosts: ['ltwebstatic.com', 'shein.com'],
          });
          continue;
        }
        upstream = resp;
        break;
      }
      if (!upstream || !upstream.ok || !upstream.body) {
        await upstream?.body?.cancel();
        return res.status(404).send('Image unavailable');
      }
      const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_IMAGE_MIME_TYPES.has(contentType)) {
        await upstream.body.cancel();
        return res.status(415).send('Unsupported media type');
      }
      const reader = upstream.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      const MAX_BYTES = 5 * 1024 * 1024;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_BYTES) {
            await reader.cancel();
            return res.status(413).send('Image too large');
          }
          chunks.push(value);
        }
      }
      const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      return res.send(buffer);
    } catch {
      return res.status(400).send('Invalid image URL');
    }
  });

  app.post('/api/verify-transfer', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        return res.status(503).json({
          ok: false,
          error: 'مفتاح Gemini API غير مهيأ — يمكنك المعاينة والمطابقة يدوياً.',
        });
      }

      const {
        imageDataUrl,
        expectedAmount,
        expectedRefNo,
        expectedSenderName,
        currencyLabel,
      } = req.body as {
        imageDataUrl?: string;
        expectedAmount?: number | string;
        expectedRefNo?: string;
        expectedSenderName?: string;
        currencyLabel?: string;
      };

      if (!imageDataUrl) {
        return res.status(400).json({ ok: false, error: 'صورة الحوالة مطلوبة للمطابقة.' });
      }

      if (/^data:image\/svg\+xml/i.test(imageDataUrl.trim())) {
        const commaIdx = imageDataUrl.indexOf(',');
        const header = commaIdx >= 0 ? imageDataUrl.slice(0, commaIdx).toLowerCase() : '';
        const body = commaIdx >= 0 ? imageDataUrl.slice(commaIdx + 1) : '';
        let decodedSvg = body;
        try {
          decodedSvg = header.includes(';base64')
            ? Buffer.from(body, 'base64').toString('utf8')
            : decodeURIComponent(body);
        } catch {
          // keep raw body
        }
        const plain = decodedSvg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const refMatch = plain.match(/رقم المرجع:\s*([A-Za-z0-9\-_]+)/);
        const amtMatch = plain.match(/المبلغ المحوّل:\s*([^\n<]+)/);
        const normDigits = (s: string) =>
          s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٬,،\s]/g, '').toLowerCase();
        const plainNorm = normDigits(plain);
        const expAmt = normDigits(String(expectedAmount ?? ''));
        const expRef = String(expectedRefNo ?? '').trim().toLowerCase();

        return res.json({
          ok: true,
          result: {
            amountOk: Boolean(expAmt && plainNorm.includes(expAmt)),
            refOk: Boolean(expRef && plainNorm.includes(expRef)),
            dateOk: true,
            senderOk: true,
            extractedAmount: amtMatch?.[1]?.trim() || String(expectedAmount || '—'),
            extractedRefNo: refMatch?.[1]?.trim() || String(expectedRefNo || '—'),
            extractedDate: 'محاكاة تجريبية',
            extractedSender: 'إشعار تجريبي (SVG)',
            summaryAr:
              'هذه صورة محاكاة تجريبية (SVG) للعرض فقط — لمطابقة حوالة الكريمي الفعلية ارفع صورة إشعار حقيقية (JPG أو PNG أو WEBP).',
            confidence: 'simulation',
          },
        });
      }

      let parsed = parseDataUrl(imageDataUrl);
      if (!parsed && /^https?:\/\//i.test(imageDataUrl.trim())) {
        try {
          const safeImageUrl = await assertSafePublicUrl(imageDataUrl.trim());
          const imgResp = await fetch(safeImageUrl, {
            method: 'GET',
            signal: AbortSignal.timeout(8000),
            headers: {
              Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
            },
          });
          if (imgResp.ok) {
            const arrBuf = await imgResp.arrayBuffer();
            const buf = Buffer.from(arrBuf);
            if (buf.length > 0 && buf.length <= 8_000_000) {
              const headerMime = normalizeImageMimeType(imgResp.headers.get('content-type') || '');
              const detectedMime =
                (ALLOWED_IMAGE_MIME_TYPES.has(headerMime) ? headerMime : null) ||
                inferImageMimeFromBytes(buf);
              if (detectedMime) {
                parsed = {
                  mimeType: detectedMime,
                  data: buf.toString('base64'),
                };
              }
            }
          }
        } catch {
          // handled below with clear guidance
        }
      }

      if (!parsed) {
        return res.status(400).json({
          ok: false,
          error:
            'تعذر قراءة صيغة الصورة المرفقة — يرجى رفع صورة إشعار واضحة بصيغة JPG أو PNG أو WEBP.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const cleanField = (val: unknown, maxLen = 120) =>
        String(val ?? '')
          .replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ')
          .trim()
          .slice(0, maxLen);

      const todayIso = new Date().toISOString().slice(0, 10);
      const prompt = [
        'أنت مدقق مالي لشركة يمن سيلو. افحص صورة إشعار الإيداع أو الحوالة البنكية المرفقة وقارنها بالبيانات المدخلة بدقة:',
        `- المبلغ المدخل: ${cleanField(expectedAmount, 40)} (${cleanField(currencyLabel, 40)})`,
        `- رقم العملية/المرجع المدخل: ${cleanField(expectedRefNo, 80)}`,
        `- اسم المرسل المدخل: ${cleanField(expectedSenderName, 120)}`,
        `- تاريخ اليوم: ${todayIso}`,
        'استخرج البيانات الظاهرة في الصورة (المبلغ، رقم العملية، التاريخ، اسم المرسل/المستفيد إن وُجد) وحدد مدى مطابقتها.',
        'أعد النتيجة بصيغة JSON فقط حسب المخطط المحدد.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: parsed.mimeType,
                data: parsed.data,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              amountOk: { type: Type.BOOLEAN },
              refOk: { type: Type.BOOLEAN },
              dateOk: { type: Type.BOOLEAN },
              senderOk: { type: Type.BOOLEAN },
              extractedAmount: { type: Type.STRING },
              extractedRefNo: { type: Type.STRING },
              extractedDate: { type: Type.STRING },
              extractedSender: { type: Type.STRING },
              summaryAr: { type: Type.STRING },
              confidence: { type: Type.STRING },
            },
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const result = JSON.parse(rawText);
      return res.json({ ok: true, result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحليل صورة الحوالة';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/support-chat', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        return res.status(503).json({
          ok: false,
          error: 'مفتاح Gemini API غير مهيأ — يمكنك التحويل للدردشة الحية مع فريق الدعم.',
        });
      }

      const {
        message,
        history,
        customerName,
        currency,
        settings,
        orders,
        focusedOrderNo,
        paymentAccounts,
        customFaqs,
      } = req.body as {
        message?: string;
        history?: Array<{ sender: string; senderName: string; text: string }>;
        customerName?: string;
        currency?: string;
        settings?: Record<string, unknown>;
        orders?: Array<Record<string, unknown>>;
        focusedOrderNo?: string | null;
        paymentAccounts?: Array<Record<string, unknown>>;
        customFaqs?: Array<{ questionAr: string; answerAr: string; stepsAr?: string[] }>;
      };

      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ ok: false, error: 'نص الرسالة مطلوب.' });
      }
      const safeMessage = message.trim().slice(0, 2000);
      const boundedFaqs = Array.isArray(customFaqs) ? customFaqs.slice(0, 30) : [];

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const customFaqsText =
        boundedFaqs.length > 0
          ? [
              '',
              '=== أسئلة وإجابات إضافية معتمدة من إدارة يمن سيلو ===',
              ...boundedFaqs.map(
                (f, i) =>
                  `${i + 1}) س: ${String(f?.questionAr ?? '').slice(0, 240)}\n   ج: ${String(f?.answerAr ?? '').slice(0, 800)}${
                    Array.isArray(f?.stepsAr) && f.stepsAr.length > 0
                      ? ` (${f.stepsAr.slice(0, 8).map((s) => String(s ?? '').slice(0, 160)).join(' | ')})`
                      : ''
                  }`,
              ),
            ]
          : [];

      const systemInstruction = [
        'أنت مساعد خدمة العملاء والدليل الإرشادي الذكي لمتجر «يمن سيلو» (Yemen Seloo) — الوسيط الموثوق للتسوق من SHEIN.',
        'أجب باللغة العربية بأسلوب ودود، منظم، ومباشر (واستخدم خطوات مرقمة قصيرة عند شرح طريقة الاستخدام).',
        '',
        '=== الدليل الإرشادي لطبيعة العمل واستخدام التطبيق ===',
        '1) التسوق وإضافة المنتجات: يختار العميل من تبويب «المتجر» (يحدد اللون والمقاس والكمية) أو يلصق رابط منتج SHEIN أو رقمه (Goods ID) في خانة الاستيراد أو يضيفه يدوياً. سعر SHEIN هو سعر المصدر وقت الإضافة، والإضافة للسلة لا تعني حجز المنتج أو تثبيت سعره النهائي قبل الدفع.',
        '2) العملات والمناطق: يدعم التطبيق 3 خيارات: ريال سعودي (sar)، ريال يمني شمال (north)، وريال يمني جنوب (south). يتغير سعر الصرف وحسابات الدفع ورسوم التوصيل المحلي تلقائياً حسب العملة المختارة من أيقونة العملة بالأعلى.',
        '3) حساب التكلفة: قيمة المنتجات + رسوم الخدمة + الشحن (يصبح مجانياً إذا بلغت قيمة المنتجات حد الشحن المجاني في الإعدادات) + التوصيل المحلي حسب المنطقة - خصم الكوبون إن وجد.',
        '4) الطلب الآجل (50%): إذا كان مفعلاً في الإعدادات وبلغت قيمة المنتجات (subtotal) حد الآجل (150 ر.س افتراضياً)، يستطيع العميل في «ملخص الطلب» اختيار «طلب آجل 50%» لدفع نصف الإجمالي مقدماً وتأجيل النصف الآخر للسداد لاحقاً عبر إيصالات أو عند الاستلام.',
        '5) الدفع والتحويل: يعرض التطبيق الحسابات المناسبة لعملة الطلب (بنك الكريمي، القطيبي، شلن، جيب). يحوّل العميل ثم يدخل اسم المرسل ورقم العملية والمبلغ ويرفق صورة الإشعار (ويمكنه فحص مطابقة الصورة آلياً قبل الإرسال)، أو يحفظ الطلب «غير مدفوع» ويدفع لاحقاً من «طلباتي».',
        '6) نظام «إيصال» المزدوج: كل دفعة معتمدة يصدر لها إيصال مرقم (RCP-xxxx) يُخصم من المتبقي ويصل العميل إشعار به مع إمكانية تنزيل إيصال PDF رسمي بختم يمن سيلو. يمكن للعميل رفع إيصال سداد للدفعة المتبقية من داخل تفاصيل الطلب لتراجعه المحاسبة.',
        '7) رحلة الطلب (6 مراحل): غير مدفوع ← قيد التحقق (مراجعة الحوالة) ← قيد التجهيز ← تم الشحن (يظهر رقم التتبع) ← جاري التوصيل ← تم التسليم. المدة المتوقعة للوصول وفق الإعدادات (عادة 15–20 يوماً). يوجد زر «طلب تسريع الشحن» داخل تفاصيل الطلب.',
        '8) سياسة التلف والاختلاف: في حال وصول منتج تالف أو مختلف، يتواصل العميل عبر الدردشة الحية مع إرفاق صورة للمراجعة.',
        ...customFaqsText,
        '',
        '=== قواعد الرد الدقيقة ===',
        '- استند فقط إلى هذا الدليل وإلى بيانات الطلبات والإعدادات وحسابات الدفع المرفقة في السياق. لا تخترع أرقام تتبع أو مبالغ أو حالات غير موجودة.',
        '- إذا سأل العميل عن طلبه، اذكر: رقم الطلب، الحالة الحالية بالعربية، المدفوع المؤكد، المبلغ المتبقي إن وجد، ورقم التتبع إن وجد.',
        '- إذا طلب العميل التحدث مع موظف بشري / خدمة العملاء، أو أبلغ عن تلف منتج أو اختلاف مقاس/لون أو مشكلة حوالة أو طلب تعديل/إلغاء يدوي، اجعل needsHuman = true واكتب ملخصاً موجزاً للموظف في handoffSummaryAr.',
        '- أنت للاستعلام والإرشاد فقط؛ لا تدّعي أنك اعتمدت إيصالاً أو غيّرت حالة طلب بنفسك.',
      ].join('\n');

      const boundedHistory = Array.isArray(history)
        ? history.slice(-10).map((m) => ({
            sender: String(m?.sender ?? '').slice(0, 30),
            senderName: String(m?.senderName ?? '').slice(0, 80),
            text: String(m?.text ?? '').slice(0, 1000),
          }))
        : [];

      const contextPayload = {
        customerName: String(customerName || 'عميل يمن سيلو').slice(0, 120),
        activeCurrency: String(currency || 'north').slice(0, 20),
        focusedOrderNo: focusedOrderNo ? String(focusedOrderNo).slice(0, 64) : null,
        storeSettings: settings && typeof settings === 'object' ? settings : {},
        paymentAccounts: Array.isArray(paymentAccounts) ? paymentAccounts.slice(0, 12) : [],
        customerOrders: Array.isArray(orders) ? orders.slice(0, 20) : [],
        recentMessages: boundedHistory,
        latestCustomerMessage: safeMessage,
      };

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify(contextPayload),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              replyAr: {
                type: Type.STRING,
                description: 'الرد العربي المباشر والواضح للعميل.',
              },
              needsHuman: {
                type: Type.BOOLEAN,
                description: 'true إذا طلب العميل موظفاً أو احتاج تدخل دعم بشري.',
              },
              suggestedOrderNo: {
                type: Type.STRING,
                description: 'رقم الطلب المشار إليه في السؤال إن وجد، وإلا نص فارغ.',
              },
              handoffSummaryAr: {
                type: Type.STRING,
                description: 'ملخص موجز من جملة أو جملتين لفريق خدمة العملاء عند التحويل.',
              },
            },
            required: ['replyAr', 'needsHuman', 'suggestedOrderNo', 'handoffSummaryAr'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        replyAr?: string;
        needsHuman?: boolean;
        suggestedOrderNo?: string;
        handoffSummaryAr?: string;
      };

      return res.json({
        ok: true,
        replyAr: parsed.replyAr || 'مرحباً بك، كيف يمكنني مساعدتك اليوم؟',
        needsHuman: Boolean(parsed.needsHuman),
        suggestedOrderNo: parsed.suggestedOrderNo || '',
        handoffSummaryAr: parsed.handoffSummaryAr || '',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر الاتصال بمساعد الدعم الذكي';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  app.post('/api/analyze-support-faq', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        return res.status(503).json({
          ok: false,
          error: 'مفتاح Gemini API غير مهيأ — يرجى التحقق من Settings > Secrets.',
        });
      }

      const { customerQueries, existingQuestions, settings } = req.body as {
        customerQueries?: Array<{ text: string; source: string; createdAt?: string }>;
        existingQuestions?: string[];
        settings?: Record<string, unknown>;
      };

      if (!Array.isArray(customerQueries) || customerQueries.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'لا توجد أسئلة أو عمليات بحث مسجلة للتحليل بعد.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction = [
        'أنت محلل ذكي لتجربة العملاء في تطبيق «يمن سيلو» (الوسيط المعتمد للتسوق من SHEIN في اليمن).',
        'مهمتك: قراءة سجل أسئلة العملاء الفعلية وعبارات البحث داخل التطبيق، وتجميع الأسئلة المتشابهة والمتكررة، ثم اقتراح صياغات أسئلة واضحة وقابلة للبحث لتسهيل وصول العملاء للإجابة الفورية.',
        '',
        'قواعد العمل الفعلية في يمن سيلو التي يجب أن تستند إليها إجاباتك:',
        '- استيراد منتجات SHEIN بالرابط أو رمز Goods ID أو التصفح من المتجر الداخلي، وتحديد اللون والمقاس والكمية.',
        '- 3 عملات: ريال سعودي (sar)، ريال يمني شمال (north)، ريال يمني جنوب (south).',
        '- الطلب الآجل (50%): متاح عند بلوغ حد الآجل (وفق storeSettings.deferredThresholdSar)، يدفع العميل 50% مقدماً والباقي لاحقاً عبر إيصالات أو عند الاستلام.',
        '- طرق الدفع: الكريمي، القطيبي، شلن، جيب، مع مطابقة صورة الإشعار أو حفظ الطلب «غير مدفوع» للدفع لاحقاً.',
        '- نظام «إيصال» المزدوج: إيصالات مرقمة RCP-xxxx تُخصم من المتبقي وتُصدر بصيغة PDF مختومة مع إشعار فوري.',
        '- مراحل الطلب الست: غير مدفوع ← قيد التحقق ← قيد التجهيز ← تم الشحن ← جاري التوصيل ← تم التسليم (المدة المعتادة 15–20 يوماً مع زر تسريع الشحن).',
        '- في حال التلف أو اختلاف المنتج أو تعديل عنوان/حذف منتج بعد التحقق: يُحوّل العميل للدردشة الحية مع الدعم.',
        '',
        'تعليمات المخرجات:',
        '- استخرج من 3 إلى 6 مجموعات (clusters) تمثل أكثر الأسئلة تكراراً أو احتياجاً في السجل المرفق.',
        '- تجنب تكرار الأسئلة الموجودة نصياً في existingQuestions، أو اقترح صياغة أوضح تعالج زاوية جديدة سأل عنها العملاء فعلياً (مثل استلام الشحنة لشخص آخر، تعديل المقاس بعد الدفع، تأخر الحوالة، إلخ).',
        '- اذكر في frequency عدد الأسئلة/البحوث التي تندرج تحت كل مجموعة من البيانات الفعلية.',
        '- اذكر samplePhrases من عبارات العملاء الحقيقية (حتى 3 أمثلة).',
        '- اختر stage من القيم الحرفية فقط: shopping | pricing | checkout | receipts | tracking.',
      ].join('\n');

      const boundedExisting = Array.isArray(existingQuestions)
        ? existingQuestions.slice(0, 100).map((q) => String(q ?? '').slice(0, 200))
        : [];
      const boundedQueries = customerQueries.slice(-80).map((q) => ({
        text: String(q?.text ?? '').slice(0, 300),
        source: String(q?.source ?? '').slice(0, 40),
        createdAt: String(q?.createdAt ?? '').slice(0, 40),
      }));

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: JSON.stringify({
          storeSettings: settings && typeof settings === 'object' ? settings : {},
          existingQuestions: boundedExisting,
          customerQueries: boundedQueries,
        }),
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallTrendAr: {
                type: Type.STRING,
                description: 'ملخص موجز في جملتين لأبرز ما يبحث ويسأل عنه العملاء حالياً.',
              },
              clusters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionAr: {
                      type: Type.STRING,
                      description: 'سؤال مقترح بصياغة عربية واضحة ومختصرة تناسب شريط البحث والمقترحات.',
                    },
                    answerAr: {
                      type: Type.STRING,
                      description: 'إجابة مباشرة ودقيقة متوافقة مع سياسة يمن سيلو.',
                    },
                    stepsAr: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'خطوات عملية مرقمة (من خطوتين إلى 4 خطوات).',
                    },
                    stage: {
                      type: Type.STRING,
                      description: 'أحد القيم: shopping, pricing, checkout, receipts, tracking',
                    },
                    frequency: {
                      type: Type.INTEGER,
                      description: 'عدد مرات تكرار هذا السؤال أو البحث في السجل.',
                    },
                    samplePhrases: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                      description: 'أمثلة حقيقية من عبارات العملاء المجمعة.',
                    },
                    rationaleAr: {
                      type: Type.STRING,
                      description: 'سبب اقتراح هذا السؤال لتسهيل البحث على العملاء.',
                    },
                  },
                  required: [
                    'questionAr',
                    'answerAr',
                    'stepsAr',
                    'stage',
                    'frequency',
                    'samplePhrases',
                    'rationaleAr',
                  ],
                },
              },
            },
            required: ['overallTrendAr', 'clusters'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        overallTrendAr?: string;
        clusters?: Array<{
          questionAr?: string;
          answerAr?: string;
          stepsAr?: string[];
          stage?: string;
          frequency?: number;
          samplePhrases?: string[];
          rationaleAr?: string;
        }>;
      };

      const validStages = new Set(['shopping', 'pricing', 'checkout', 'receipts', 'tracking']);
      const clusters = (parsed.clusters || []).map((c, idx) => ({
        id: `ai_faq_${Date.now().toString(36)}_${idx}`,
        questionAr: (c.questionAr || '').trim(),
        answerAr: (c.answerAr || '').trim(),
        stepsAr: Array.isArray(c.stepsAr) ? c.stepsAr.filter(Boolean) : [],
        stage: validStages.has(c.stage || '') ? (c.stage as string) : 'checkout',
        frequency: Math.max(1, Number(c.frequency) || 1),
        samplePhrases: Array.isArray(c.samplePhrases) ? c.samplePhrases.slice(0, 3) : [],
        rationaleAr: (c.rationaleAr || '').trim(),
      })).filter((c) => c.questionAr && c.answerAr);

      return res.json({
        ok: true,
        overallTrendAr: parsed.overallTrendAr || '',
        clusters,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحليل الأسئلة المتكررة';
      return res.status(500).json({ ok: false, error: msg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Yemen Seloo server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
