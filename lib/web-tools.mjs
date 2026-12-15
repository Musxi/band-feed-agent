/**
 * AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.
 * Built automatically from upstream TypeScript source: src/agent-core/providers/index.ts
 * Regenerate: npm run build:agent (or npm run build:starter)
 * Source-SHA256: 698a31bb35202bc2a5c0b72e7c99c2b2b0a0dd937643130eadb3a3b8417c8872
 * Runtime: Pure Web Standard ESM (zero node:* dependencies, Workers & Node 22+ compatible)
 */
// src/crypto/ssrf.ts
var BLOCKED_HOST_SUFFIXES = [
  ".local",
  ".internal",
  ".localhost",
  ".arpa",
  ".lan",
  ".home",
  ".corp",
  ".intranet"
];
function isBlockedIpv4Tuple(a, b, c, d) {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}
function parseIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const nums = [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
    Number(m[4])
  ];
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}
function parseIpv6Hextets(rawHost) {
  let host = rawHost.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) {
    host = host.slice(1, -1);
  }
  const zoneIdx = host.indexOf("%");
  if (zoneIdx !== -1) {
    host = host.slice(0, zoneIdx);
  }
  if (!host.includes(":")) return null;
  const lastColon = host.lastIndexOf(":");
  const tail = host.slice(lastColon + 1);
  if (tail.includes(".")) {
    const ipv4 = parseIpv4(tail);
    if (!ipv4) return null;
    const hi = (ipv4[0] << 8 | ipv4[1]).toString(16);
    const lo = (ipv4[2] << 8 | ipv4[3]).toString(16);
    host = `${host.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const parts = host.split("::");
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(":").filter(Boolean) : [];
  const right = parts[1] ? parts[1].split(":").filter(Boolean) : [];
  if (parts.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (parts.length === 2 && missing < 1) return null;
  const hexList = parts.length === 2 ? [...left, ...Array(missing).fill("0"), ...right] : left;
  if (hexList.length !== 8) return null;
  const hextets = [];
  for (const h of hexList) {
    if (!/^[0-9a-f]{1,4}$/i.test(h)) return null;
    hextets.push(Number.parseInt(h, 16));
  }
  return hextets;
}
function isBlockedIpv6(hextets) {
  const isAllZeroPrefix = hextets[0] === 0 && hextets[1] === 0 && hextets[2] === 0 && hextets[3] === 0 && hextets[4] === 0;
  if (isAllZeroPrefix && hextets[5] === 0 && hextets[6] === 0 && (hextets[7] === 0 || hextets[7] === 1)) {
    return true;
  }
  if (isAllZeroPrefix && (hextets[5] === 65535 || hextets[5] === 0)) {
    const h6 = hextets[6];
    const h7 = hextets[7];
    return isBlockedIpv4Tuple(h6 >> 8 & 255, h6 & 255, h7 >> 8 & 255, h7 & 255);
  }
  const first = hextets[0];
  if ((first & 65024) === 64512) return true;
  if ((first & 65472) === 65152) return true;
  if ((first & 65472) === 65216) return true;
  if ((first & 65280) === 65280) return true;
  if (first === 8193 && hextets[1] === 3512) return true;
  return false;
}
function validateSafePublicUrl(rawUrl, opts = {}) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { ok: false, error: "URL 不能为空。" };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: "URL 长度超出限制。" };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "URL 格式不合法。" };
  }
  if (opts.requireHttps) {
    if (parsed.protocol !== "https:") {
      return { ok: false, error: "仅允许使用 https:// 协议。" };
    }
  } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "仅支持 http:// 或 https:// 协议。" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "URL 中禁止包含认证凭据。" };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) {
    return { ok: false, error: "URL 缺少有效主机名。" };
  }
  if (host === "localhost" || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return { ok: false, error: "禁止配置本机或内网保留域名。" };
  }
  if (host.startsWith("[") || host.includes(":")) {
    const hextets = parseIpv6Hextets(host);
    if (!hextets || isBlockedIpv6(hextets)) {
      return { ok: false, error: "禁止配置非公网或回环 IPv6 地址。" };
    }
    return { ok: true, url: parsed.toString() };
  }
  const ipv4 = parseIpv4(host);
  if (ipv4) {
    if (isBlockedIpv4Tuple(ipv4[0], ipv4[1], ipv4[2], ipv4[3])) {
      return { ok: false, error: "禁止配置私有网段、回环或云元数据 IP 地址。" };
    }
    return { ok: true, url: parsed.toString() };
  }
  if (!host.includes(".")) {
    return { ok: false, error: "禁止配置无后缀的内部主机名。" };
  }
  return { ok: true, url: parsed.toString() };
}

// src/lib/errors.ts
var AppError = class extends Error {
  status;
  code;
  details;
  constructor(status, code, message, details) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
};

// src/lib/http.ts
var SENSITIVE_REDIRECT_HEADERS = /* @__PURE__ */ new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "x-api-key",
  "x-goog-api-key",
  "webhook-signature",
  "webhook-id",
  "webhook-timestamp"
]);
var defaultTransportFetch = null;
async function readTextWithLimit(res, maxBytes) {
  if (!res.body) {
    return { text: "", bytesRead: 0, truncated: false };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false });
  const chunks = [];
  let bytesRead = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const remaining = maxBytes - bytesRead;
      if (remaining <= 0) {
        truncated = true;
        await reader.cancel("maxBytes exceeded");
        break;
      }
      if (value.byteLength > remaining) {
        chunks.push(decoder.decode(value.subarray(0, remaining), { stream: true }));
        bytesRead += remaining;
        truncated = true;
        await reader.cancel("maxBytes exceeded");
        break;
      }
      chunks.push(decoder.decode(value, { stream: true }));
      bytesRead += value.byteLength;
    }
    chunks.push(decoder.decode());
  } finally {
    try {
      reader.releaseLock();
    } catch {
    }
  }
  return {
    text: chunks.join(""),
    bytesRead,
    truncated
  };
}
function stripSensitiveHeadersOnCrossOrigin(headers, fromUrl, toUrl) {
  if (!headers) return void 0;
  try {
    const fromOrigin = new URL(fromUrl).origin;
    const toOrigin = new URL(toUrl).origin;
    if (fromOrigin === toOrigin) return headers;
  } catch {
  }
  const filtered = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!SENSITIVE_REDIRECT_HEADERS.has(k.toLowerCase())) {
      filtered[k] = v;
    }
  }
  return filtered;
}
function attachTimerLifecycleToResponse(res, timer) {
  if (!res.body) {
    clearTimeout(timer);
    return res;
  }
  const sourceReader = res.body.getReader();
  let cleaned = false;
  const cleanup = () => {
    if (!cleaned) {
      cleaned = true;
      clearTimeout(timer);
    }
  };
  const wrappedBody = new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await sourceReader.read();
        if (done) {
          cleanup();
          controller.close();
          return;
        }
        if (value) {
          controller.enqueue(value);
        }
      } catch (err) {
        cleanup();
        controller.error(err);
      }
    },
    async cancel(reason) {
      cleanup();
      try {
        await sourceReader.cancel(reason);
      } catch {
      }
    }
  });
  return new Response(wrappedBody, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers
  });
}
async function safeFetch(rawUrl, options = {}) {
  const timeoutMs = options.timeoutMs ?? 8e3;
  const maxRedirects = options.maxRedirects ?? 3;
  const requireHttps = options.requireHttps ?? false;
  const fetchFn = options.fetchFn ?? defaultTransportFetch ?? fetch;
  let currentUrl = rawUrl;
  let currentMethod = (options.method ?? "GET").toUpperCase();
  let currentBody = options.body;
  let currentHeaders = options.headers ? { ...options.headers } : void 0;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Request timeout")), timeoutMs);
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const check = validateSafePublicUrl(currentUrl, { requireHttps });
      if (!check.ok) {
        throw new AppError(400, "UNSAFE_URL", check.error, { url: currentUrl });
      }
      currentUrl = check.url;
      const res = await fetchFn(currentUrl, {
        method: currentMethod,
        headers: currentHeaders,
        body: currentBody,
        redirect: "manual",
        signal: controller.signal
      });
      if (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308) {
        const location = res.headers.get("location");
        try {
          await res.body?.cancel();
        } catch {
        }
        if (!location) {
          throw new AppError(502, "REDIRECT_WITHOUT_LOCATION", "上游返回重定向但缺少 Location 头。");
        }
        if (hop === maxRedirects) {
          throw new AppError(502, "TOO_MANY_REDIRECTS", `重定向次数超过上限（${maxRedirects}）。`);
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentHeaders = stripSensitiveHeadersOnCrossOrigin(currentHeaders, currentUrl, nextUrl);
        if (res.status === 301 || res.status === 302 || res.status === 303) {
          if (currentMethod !== "GET" && currentMethod !== "HEAD") {
            currentMethod = "GET";
            currentBody = void 0;
            if (currentHeaders) {
              delete currentHeaders["content-type"];
              delete currentHeaders["Content-Type"];
              delete currentHeaders["content-length"];
              delete currentHeaders["Content-Length"];
            }
          }
        }
        currentUrl = nextUrl;
        continue;
      }
      const guardedResponse = attachTimerLifecycleToResponse(res, timer);
      return { response: guardedResponse, finalUrl: currentUrl };
    }
    clearTimeout(timer);
    throw new AppError(502, "TOO_MANY_REDIRECTS", `重定向次数超过上限（${maxRedirects}）。`);
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

// src/agent-core/mcp-client.ts
var MAX_MCP_RESPONSE_BYTES = 1024 * 1024;
function validateRuntimeEndpoint(rawUrl, runtime, allowPrivateNetwork = false) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { ok: false, error: "目标端点 URL 不能为空。" };
  }
  if (runtime === "local" && allowPrivateNetwork) {
    if (trimmed.length > 2048) {
      return { ok: false, error: "URL 长度超出限制。" };
    }
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, error: "URL 格式不合法。" };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "仅支持 http:// 或 https:// 协议。" };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, error: "URL 中禁止包含认证凭据。" };
    }
    return { ok: true, url: parsed.toString(), bypassPublicCheck: true };
  }
  const publicCheck = validateSafePublicUrl(trimmed, { requireHttps: false });
  if (!publicCheck.ok) {
    return {
      ok: false,
      error: runtime === "cloud" && allowPrivateNetwork ? `云端托管模式强制拦截私网地址（allowPrivateNetwork 仅在本地模式生效）：${publicCheck.error}` : publicCheck.error
    };
  }
  return { ok: true, url: publicCheck.url, bypassPublicCheck: false };
}

// src/agent-core/providers/html-markdown.ts
var MAX_INPUT_HTML_CHARS = 3e5;
var MAX_PRIMARY_HTML_CHARS = 15e4;
function decodeHtmlEntities(input) {
  if (!input) return "";
  return input.replace(/<!\[CDATA\[([\s\S]{0,100000}?)\]\]>/g, "$1").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&nbsp;/gi, " ").replace(/&#(\d{1,7});/g, (_m, dec) => {
    const code = Number.parseInt(dec, 10);
    return Number.isFinite(code) && code > 0 && code < 1114111 ? String.fromCodePoint(code) : "";
  }).replace(/&#x([0-9a-f]{1,6});/gi, (_m, hex) => {
    const code = Number.parseInt(hex, 16);
    return Number.isFinite(code) && code > 0 && code < 1114111 ? String.fromCodePoint(code) : "";
  });
}
function stripTags(html) {
  return decodeHtmlEntities(html.replace(/<[^>]{0,1000}>/g, " ")).replace(/[ \t\r\f\v]+/g, " ").replace(/\n\s+/g, "\n").trim();
}
function resolveMaybeRelativeUrl(href, baseUrl) {
  const clean = decodeHtmlEntities(href).trim();
  if (!clean || /^javascript:/i.test(clean) || clean.startsWith("#")) return "";
  if (/^https?:\/\//i.test(clean)) return clean;
  if (!baseUrl) return clean;
  try {
    return new URL(clean, baseUrl).toString();
  } catch {
    return clean;
  }
}
function extractFirstContainerInner(html, tagName) {
  const openRx = new RegExp(`<${tagName}\\b[^>]{0,500}>`, "i");
  const openMatch = openRx.exec(html);
  if (!openMatch) return void 0;
  const contentStart = openMatch.index + openMatch[0].length;
  const closeToken = `</${tagName}>`;
  const lowerTail = html.slice(contentStart).toLowerCase();
  const closeRel = lowerTail.indexOf(closeToken);
  if (closeRel < 0) return html.slice(contentStart);
  return html.slice(contentStart, contentStart + closeRel);
}
function extractMarkdownFromHtml(html, baseUrl) {
  const raw = String(html || "").slice(0, MAX_INPUT_HTML_CHARS);
  if (!raw.trim()) {
    return { title: "", markdown: "", textLength: 0, looksLikeJsShell: true };
  }
  const headSlice = raw.slice(0, 32e3);
  const ogTitleMatch = /<meta[^>]{0,500}(?:property|name)=["']og:title["'][^>]{0,500}content=["']([^"']{1,500})["'][^>]{0,500}>/i.exec(
    headSlice
  ) ?? /<meta[^>]{0,500}content=["']([^"']{1,500})["'][^>]{0,500}(?:property|name)=["']og:title["'][^>]{0,500}>/i.exec(
    headSlice
  );
  const titleTagMatch = /<title[^>]{0,200}>([\s\S]{0,500}?)<\/title>/i.exec(headSlice);
  const title = stripTags(ogTitleMatch?.[1] || titleTagMatch?.[1] || "").slice(0, 240);
  const hasJsShellMarker = /<noscript[^>]{0,200}>[\s\S]{0,2000}?(?:enable\s+javascript|需要启用\s*javascript)/i.test(raw) || /id=["'](?:__next|root|app)["'][^>]{0,200}>\s*<\/div>/i.test(raw) || raw.includes("__NEXT_DATA__");
  let cleaned = raw.replace(/<!--[\s\S]{0,50000}?-->/g, " ").replace(
    /<(script|style|noscript|svg|iframe|canvas|nav|footer|aside|form|button)\b[^>]{0,500}>[\s\S]{0,100000}?<\/\1>/gi,
    " "
  );
  const unclosedNoiseMatch = /<(?:script|style)\b/i.exec(cleaned);
  if (unclosedNoiseMatch) {
    cleaned = cleaned.slice(0, unclosedNoiseMatch.index);
  }
  const articleInner = extractFirstContainerInner(cleaned, "article");
  const mainInner = extractFirstContainerInner(cleaned, "main");
  const bodyInner = extractFirstContainerInner(cleaned, "body");
  const primaryBlock = ((articleInner && articleInner.length > 200 ? articleInner : void 0) ?? (mainInner && mainInner.length > 200 ? mainInner : void 0) ?? bodyInner ?? cleaned).slice(0, MAX_PRIMARY_HTML_CHARS);
  cleaned = primaryBlock;
  cleaned = cleaned.replace(/<h([1-6])\b[^>]{0,500}>([\s\S]{0,1000}?)<\/h\1>/gi, (_m, lvl, inner) => {
    const hashes = "#".repeat(Math.min(6, Math.max(1, Number(lvl))));
    return `

${hashes} ${stripTags(inner)}

`;
  });
  if (/<\/a>/i.test(cleaned)) {
    cleaned = cleaned.replace(
      /<a\b[^>]{0,500}href=["']([^"']{1,2000})["'][^>]{0,500}>([\s\S]{0,2000}?)<\/a>/gi,
      (_m, href, inner) => {
        const label = stripTags(inner);
        const url = resolveMaybeRelativeUrl(href, baseUrl);
        if (!label) return "";
        return url ? `[${label}](${url})` : label;
      }
    );
  }
  cleaned = cleaned.replace(/<li\b[^>]{0,500}>([\s\S]{0,2000}?)<\/li>/gi, (_m, inner) => `
- ${stripTags(inner)}`).replace(
    /<blockquote\b[^>]{0,500}>([\s\S]{0,5000}?)<\/blockquote>/gi,
    (_m, inner) => `
> ${stripTags(inner)}
`
  ).replace(
    /<pre\b[^>]{0,500}>([\s\S]{0,10000}?)<\/pre>/gi,
    (_m, inner) => `
\`\`\`
${decodeHtmlEntities(inner.replace(/<[^>]{0,500}>/g, ""))}
\`\`\`
`
  ).replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|section|tr|figure|figcaption)>/gi, "\n\n");
  const markdown = decodeHtmlEntities(cleaned.replace(/<[^>]{0,1000}>/g, "")).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const textLength = markdown.replace(/\s+/g, "").length;
  const looksLikeJsShell = textLength < 180 || hasJsShellMarker && textLength < 400;
  return {
    title,
    markdown,
    textLength,
    looksLikeJsShell
  };
}
function pickXmlTag(block, tag) {
  const rx = new RegExp(`<${tag}(?:\\s[^>]{0,300})?>([\\s\\S]{0,20000}?)<\\/${tag}>`, "i");
  const m = rx.exec(block);
  return m?.[1] ? decodeHtmlEntities(m[1]).trim() : "";
}
function parseRssSearchHits(xml, maxResults = 5) {
  const raw = String(xml || "").slice(0, MAX_INPUT_HTML_CHARS);
  const hits = [];
  const itemMatches = raw.match(/<item\b[^>]{0,300}>[\s\S]{0,50000}?<\/item>/gi) ?? [];
  for (const itemXml of itemMatches) {
    if (hits.length >= maxResults) break;
    const title = stripTags(pickXmlTag(itemXml, "title"));
    let link = pickXmlTag(itemXml, "link");
    if (link.includes("bing.com/news/apiclick.aspx") && link.includes("url=")) {
      try {
        const u = new URL(link);
        const real = u.searchParams.get("url");
        if (real && /^https?:\/\//i.test(real)) link = real;
      } catch {
      }
    }
    const description = stripTags(pickXmlTag(itemXml, "description")).slice(0, 420);
    const pubDate = pickXmlTag(itemXml, "pubDate") || void 0;
    const source = stripTags(pickXmlTag(itemXml, "source")) || stripTags(pickXmlTag(itemXml, "news:source")) || void 0;
    if (!title || !/^https?:\/\//i.test(link)) continue;
    hits.push({
      title,
      url: link,
      snippet: description || title,
      ...pubDate ? { publishedAt: pubDate } : {},
      ...source ? { source } : {}
    });
  }
  return hits;
}

// src/version.ts
var APP_VERSION = "1.0.0";

// src/agent-core/providers/types.ts
var DEFAULT_AGENT_USER_AGENT = `BandFeedAgent/${APP_VERSION}`;
var DEFAULT_CLOUD_PROVIDER_ALLOWLIST = [
  "bing_news_rss",
  "google_news_rss",
  "searxng",
  "static_http",
  "jina_reader"
];
var CLOUD_DISALLOWED_PROVIDER_REASON = "云端未开放，请在自有算力（本地 Docker / Cloudflare Workers）运行";
function readProviderSecret(envKey, ctx) {
  if (!envKey) return void 0;
  const fromSecrets = ctx.providerSecrets?.[envKey];
  if (typeof fromSecrets === "string" && fromSecrets.trim()) {
    return fromSecrets.trim();
  }
  if (ctx.runtime === "local") {
    const proc = globalThis.process;
    const fromProc = proc?.env?.[envKey];
    if (typeof fromProc === "string" && fromProc.trim()) {
      return fromProc.trim();
    }
  }
  return void 0;
}
function resolveProviderKey(fixedKey, skill, ctx) {
  if (ctx.runtime === "cloud") {
    return readProviderSecret(fixedKey, ctx);
  }
  return readProviderSecret(skill?.authTokenEnvKey, ctx) ?? readProviderSecret(fixedKey, ctx);
}
function resolveProviderUserAgent(ctx) {
  return readProviderSecret("AGENT_USER_AGENT", ctx) || DEFAULT_AGENT_USER_AGENT;
}
function buildSearchQueryFromSignal(signal, config) {
  const tpl = typeof config.queryTemplate === "string" ? config.queryTemplate.trim() : "";
  if (tpl) {
    return tpl.replace(/\{\{\s*title\s*\}\}/g, signal.title).replace(/\{\{\s*tags\s*\}\}/g, (signal.tags ?? []).slice(0, 4).join(" ")).replace(/\{\{\s*lang\s*\}\}/g, signal.lang || "").replace(/\s+/g, " ").trim().slice(0, 180);
  }
  return signal.title.replace(/\s+/g, " ").trim().slice(0, 120);
}

// src/agent-core/providers/reader-registry.ts
var MAX_READ_RESPONSE_BYTES = 512 * 1024;
var webReaderRegistry = /* @__PURE__ */ new Map();
function registerWebReader(provider) {
  webReaderRegistry.set(provider.meta.id, provider);
}
function getWebReader(id) {
  return webReaderRegistry.get(id);
}
function listWebReaders() {
  return Array.from(webReaderRegistry.values());
}
registerWebReader({
  meta: {
    id: "static_http",
    label: "L1 轻量静态深读（免费）",
    category: "read",
    tier: "free_no_key",
    tierLabel: "免费免Key",
    workersCompatible: true,
    requiresApiKey: false,
    defaultEnvVars: [],
    description: "零成本直接抓取静态 HTML 并抽取高信噪比 Markdown；遇到 JS 空壳自动降级 L2。"
  },
  async read(input, ctx) {
    const check = validateRuntimeEndpoint(input.url, ctx.runtime, input.skill?.allowPrivateNetwork ?? ctx.allowPrivateNetwork);
    if (!check.ok) {
      throw new Error(check.error);
    }
    let response;
    if (check.bypassPublicCheck) {
      const fetchFn = ctx.fetchFn ?? fetch;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error("Static read timeout")), input.timeoutMs);
      try {
        response = await fetchFn(check.url, {
          method: "GET",
          headers: {
            Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
            "User-Agent": resolveProviderUserAgent(ctx)
          },
          redirect: "error",
          signal: controller.signal
        });
      } finally {
        clearTimeout(timer);
      }
    } else {
      const fetched = await safeFetch(check.url, {
        method: "GET",
        headers: {
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
          "User-Agent": resolveProviderUserAgent(ctx)
        },
        timeoutMs: input.timeoutMs,
        maxRedirects: 2,
        requireHttps: false,
        fetchFn: ctx.fetchFn
      });
      response = fetched.response;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const { text } = await readTextWithLimit(response, MAX_READ_RESPONSE_BYTES);
    const contentType = response.headers.get("content-type") ?? "";
    if (/text\/plain|text\/markdown/i.test(contentType)) {
      const trimmed = text.trim().slice(0, input.maxChars);
      return {
        title: "",
        markdown: trimmed,
        looksLikeJsShell: trimmed.length < 120
      };
    }
    const parsed = extractMarkdownFromHtml(text, check.url);
    return {
      title: parsed.title,
      markdown: parsed.markdown.slice(0, input.maxChars),
      looksLikeJsShell: parsed.looksLikeJsShell
    };
  }
});
registerWebReader({
  meta: {
    id: "jina_reader",
    label: "Jina Reader（免费 L2 渲染）",
    category: "read",
    tier: "free_no_key",
    tierLabel: "免费免Key",
    workersCompatible: true,
    requiresApiKey: false,
    defaultEnvVars: ["JINA_API_KEY"],
    description: "通过 r.jina.ai 直接将动态网页转为干净 Markdown，无需配置密钥即可作为免费 L2 降级引擎。"
  },
  async read(input, ctx) {
    const apiKey = resolveProviderKey("JINA_API_KEY", input.skill, ctx);
    const headers = {
      Accept: "text/plain, text/markdown;q=0.9",
      "X-Return-Format": "markdown"
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    const readerUrl = `https://r.jina.ai/${input.url}`;
    const fetched = await safeFetch(readerUrl, {
      method: "GET",
      headers,
      timeoutMs: input.timeoutMs,
      maxRedirects: 1,
      requireHttps: true,
      fetchFn: ctx.fetchFn
    });
    if (!fetched.response.ok) {
      throw new Error(`Jina Reader 返回 HTTP ${fetched.response.status}`);
    }
    const { text } = await readTextWithLimit(fetched.response, MAX_READ_RESPONSE_BYTES);
    const markdown = text.trim().slice(0, input.maxChars);
    if (!markdown) {
      throw new Error("Jina Reader 返回空正文");
    }
    const titleMatch = /^Title:\s*(.+)$/m.exec(markdown);
    return {
      title: titleMatch?.[1]?.trim() ?? "",
      markdown,
      looksLikeJsShell: markdown.length < 80
    };
  }
});
registerWebReader({
  meta: {
    id: "cf_browser",
    label: "Cloudflare Browser Rendering",
    category: "read",
    tier: "free_tier",
    tierLabel: "CF免费额度(10分/日)",
    workersCompatible: true,
    requiresApiKey: true,
    defaultEnvVars: ["CF_ACCOUNT_ID", "CF_BROWSER_API_TOKEN"],
    description: "Cloudflare 边缘无头 Chrome 渲染（支持 /markdown REST API 与 Workers Binding），无缝契合 Cloudflare 生态。"
  },
  async read(input, ctx) {
    const accountId = readProviderSecret("CF_ACCOUNT_ID", ctx);
    const apiToken = resolveProviderKey("CF_BROWSER_API_TOKEN", input.skill, ctx);
    if (!accountId || !apiToken) {
      throw new Error("未配置 CF_ACCOUNT_ID 与 CF_BROWSER_API_TOKEN。");
    }
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/browser-rendering/markdown`;
    const fetched = await safeFetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiToken}`
      },
      body: JSON.stringify({ url: input.url }),
      timeoutMs: input.timeoutMs,
      maxRedirects: 0,
      requireHttps: true,
      fetchFn: ctx.fetchFn
    });
    if (!fetched.response.ok) {
      throw new Error(`Cloudflare Browser Rendering HTTP ${fetched.response.status}`);
    }
    const { text } = await readTextWithLimit(fetched.response, MAX_READ_RESPONSE_BYTES);
    let markdown = text.trim();
    if (markdown.startsWith("{")) {
      const json = JSON.parse(markdown);
      if (json.success === false) {
        throw new Error(json.errors?.[0]?.message || "CF Browser Rendering 返回失败");
      }
      if (typeof json.result === "string") {
        markdown = json.result.trim();
      } else if (json.result && typeof json.result === "object") {
        const obj = json.result;
        markdown = String(obj.markdown ?? obj.content ?? "").trim();
      }
    }
    if (!markdown) {
      throw new Error("CF Browser Rendering 未提取到有效正文");
    }
    return {
      title: "",
      markdown: markdown.slice(0, input.maxChars),
      looksLikeJsShell: false
    };
  }
});
registerWebReader({
  meta: {
    id: "firecrawl",
    label: "Firecrawl Scrape",
    category: "read",
    tier: "free_tier",
    tierLabel: "免费额度(500次)",
    workersCompatible: true,
    requiresApiKey: true,
    defaultEnvVars: ["FIRECRAWL_API_KEY"],
    description: "复杂 JS 网站深读与结构化提取，注册含 500 次免费试用额度。"
  },
  async read(input, ctx) {
    const apiKey = resolveProviderKey("FIRECRAWL_API_KEY", input.skill, ctx);
    if (!apiKey) {
      throw new Error("未配置 FIRECRAWL_API_KEY。");
    }
    const fetched = await safeFetch("https://api.firecrawl.dev/v1/scrape", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ url: input.url, formats: ["markdown"], onlyMainContent: true }),
      timeoutMs: input.timeoutMs,
      maxRedirects: 0,
      requireHttps: true,
      fetchFn: ctx.fetchFn
    });
    if (!fetched.response.ok) {
      throw new Error(`Firecrawl HTTP ${fetched.response.status}`);
    }
    const { text } = await readTextWithLimit(fetched.response, MAX_READ_RESPONSE_BYTES);
    const parsed = JSON.parse(text);
    const markdown = String(parsed.data?.markdown ?? "").trim().slice(0, input.maxChars);
    if (!markdown) {
      throw new Error("Firecrawl 未返回有效 Markdown");
    }
    return {
      title: String(parsed.data?.metadata?.title ?? "").trim(),
      markdown,
      looksLikeJsShell: false
    };
  }
});
function resolveConfiguredReadProviders(config, ctx) {
  const configured = Array.isArray(config.providers) ? config.providers.map((p) => String(p).trim()).filter(Boolean) : typeof config.provider === "string" && config.provider.trim() ? [config.provider.trim()] : [];
  if (configured.length > 0) return configured;
  const chain = ["static_http"];
  if (readProviderSecret("CF_ACCOUNT_ID", ctx) && readProviderSecret("CF_BROWSER_API_TOKEN", ctx)) {
    chain.push("cf_browser");
  }
  chain.push("jina_reader");
  if (readProviderSecret("FIRECRAWL_API_KEY", ctx)) {
    chain.push("firecrawl");
  }
  if (Array.isArray(ctx.allowedProviders)) {
    const allowedSet = new Set(ctx.allowedProviders);
    return chain.filter((id) => allowedSet.has(id));
  }
  return chain;
}
async function executeWebRead(params) {
  const { signal, config, skill, ctx } = params;
  const targetUrl = typeof config.url === "string" && config.url.trim() || signal.canonicalUrl || signal.citations?.[0]?.url || "";
  if (!targetUrl) {
    return {
      url: "",
      title: signal.title,
      markdown: "",
      fallbackUsed: false,
      evidences: [],
      attempts: [],
      error: "缺少可供深读的目标网页 URL。"
    };
  }
  const urlGuard = validateRuntimeEndpoint(
    targetUrl,
    ctx.runtime,
    skill?.allowPrivateNetwork ?? ctx.allowPrivateNetwork
  );
  if (!urlGuard.ok) {
    return {
      url: targetUrl,
      title: signal.title,
      markdown: "",
      fallbackUsed: false,
      evidences: [],
      attempts: [],
      error: urlGuard.error
    };
  }
  const maxChars = Math.max(400, Math.min(12e3, Number(config.maxChars ?? 4e3) || 4e3));
  const timeoutMs = Math.max(1e3, Math.min(25e3, skill?.timeoutMs ?? Number(config.timeoutMs ?? 1e4)));
  const chain = resolveConfiguredReadProviders(config, ctx);
  const allowedSet = Array.isArray(ctx.allowedProviders) ? new Set(ctx.allowedProviders) : null;
  const attempts = [];
  let bestPartial = null;
  let lastError;
  for (let i = 0; i < chain.length; i += 1) {
    const providerId = chain[i];
    if (allowedSet && !allowedSet.has(providerId)) {
      lastError = CLOUD_DISALLOWED_PROVIDER_REASON;
      attempts.push({
        provider: providerId,
        ok: false,
        reason: CLOUD_DISALLOWED_PROVIDER_REASON,
        chars: 0,
        durationMs: 0
      });
      continue;
    }
    const reader = getWebReader(providerId);
    if (!reader) {
      lastError = "未知网页阅读 Provider";
      attempts.push({ provider: providerId, ok: false, reason: "未知网页阅读 Provider", chars: 0, durationMs: 0 });
      continue;
    }
    const started = Date.now();
    try {
      const res = await reader.read(
        {
          url: urlGuard.url,
          maxChars,
          timeoutMs,
          includeScreenshot: config.includeScreenshot === true,
          skill,
          config
        },
        ctx
      );
      const cleanMd = res.markdown.trim();
      const chars = cleanMd.length;
      if (chars > 0 && (!bestPartial || chars > bestPartial.markdown.length)) {
        bestPartial = { provider: providerId, title: res.title || signal.title, markdown: cleanMd };
      }
      const hasMoreProviders = i + 1 < chain.length;
      if (res.looksLikeJsShell && hasMoreProviders) {
        attempts.push({
          provider: providerId,
          ok: false,
          reason: `正文仅 ${chars} 字或疑似 JS 空壳页面，已自动降级下一引擎`,
          chars,
          durationMs: Date.now() - started
        });
        continue;
      }
      if (chars === 0) {
        attempts.push({
          provider: providerId,
          ok: false,
          reason: "提取正文为空",
          chars: 0,
          durationMs: Date.now() - started
        });
        continue;
      }
      attempts.push({
        provider: providerId,
        ok: true,
        chars,
        durationMs: Date.now() - started
      });
      const title = res.title || signal.title;
      const evidence = {
        id: `ev_read_${providerId}`,
        kind: "webpage_markdown",
        provider: providerId,
        title,
        url: urlGuard.url,
        content: cleanMd,
        snippet: cleanMd.slice(0, 260),
        capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
        metadata: {
          chars,
          fallbackUsed: i > 0
        }
      };
      return {
        url: urlGuard.url,
        provider: providerId,
        title,
        markdown: cleanMd,
        fallbackUsed: i > 0,
        evidences: [evidence],
        attempts
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = msg;
      attempts.push({
        provider: providerId,
        ok: false,
        reason: msg,
        chars: 0,
        durationMs: Date.now() - started
      });
    }
  }
  if (bestPartial) {
    const evidence = {
      id: `ev_read_${bestPartial.provider}_partial`,
      kind: "webpage_markdown",
      provider: bestPartial.provider,
      title: bestPartial.title,
      url: urlGuard.url,
      content: bestPartial.markdown,
      snippet: bestPartial.markdown.slice(0, 260),
      capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
      metadata: { partialFallback: true }
    };
    return {
      url: urlGuard.url,
      provider: bestPartial.provider,
      title: bestPartial.title,
      markdown: bestPartial.markdown,
      fallbackUsed: false,
      evidences: [evidence],
      attempts
    };
  }
  return {
    url: urlGuard.url,
    title: signal.title,
    markdown: "",
    fallbackUsed: false,
    evidences: [],
    attempts,
    ...lastError ? { error: lastError } : {}
  };
}

// src/agent-core/providers/search-registry.ts
var MAX_SEARCH_RESPONSE_BYTES = 512 * 1024;
var searchProviderRegistry = /* @__PURE__ */ new Map();
function registerSearchProvider(provider) {
  searchProviderRegistry.set(provider.meta.id, provider);
}
function getSearchProvider(id) {
  return searchProviderRegistry.get(id);
}
function listSearchProviders() {
  return Array.from(searchProviderRegistry.values());
}
function resolveLangRegion(lang) {
  const lower = String(lang || "").toLowerCase();
  if (lower.startsWith("zh")) {
    return { hl: "zh-CN", gl: "CN", ceid: "CN:zh-Hans", mkt: "zh-CN" };
  }
  if (lower.startsWith("ja")) {
    return { hl: "ja", gl: "JP", ceid: "JP:ja", mkt: "ja-JP" };
  }
  if (lower.startsWith("ko")) {
    return { hl: "ko", gl: "KR", ceid: "KR:ko", mkt: "ko-KR" };
  }
  return { hl: "en-US", gl: "US", ceid: "US:en", mkt: "en-US" };
}
async function fetchWithRuntimePolicy(url, init, timeoutMs, ctx) {
  const check = validateRuntimeEndpoint(url, ctx.runtime, ctx.allowPrivateNetwork);
  if (!check.ok) {
    throw new Error(check.error);
  }
  if (check.bypassPublicCheck) {
    const fetchFn = ctx.fetchFn ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Search request timeout")), timeoutMs);
    try {
      return await fetchFn(check.url, {
        ...init,
        redirect: "error",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }
  const fetched = await safeFetch(check.url, {
    method: init.method ?? "GET",
    headers: init.headers,
    body: typeof init.body === "string" || init.body instanceof Uint8Array ? init.body : void 0,
    timeoutMs,
    maxRedirects: 2,
    requireHttps: false,
    fetchFn: ctx.fetchFn
  });
  return fetched.response;
}
registerSearchProvider({
  meta: {
    id: "bing_news_rss",
    label: "Bing News RSS",
    category: "search",
    tier: "free_no_key",
    tierLabel: "免费免Key",
    workersCompatible: true,
    requiresApiKey: false,
    defaultEnvVars: [],
    description: "零配置免费实时新闻检索，Cloudflare Workers 与本地开箱即用。"
  },
  async search(input, ctx) {
    const { mkt } = resolveLangRegion(input.lang);
    const qs = new URLSearchParams({ q: input.query, format: "rss", mkt });
    const res = await fetchWithRuntimePolicy(
      `https://www.bing.com/news/search?${qs.toString()}`,
      {
        method: "GET",
        headers: {
          Accept: "application/rss+xml, application/xml, text/xml;q=0.9",
          "User-Agent": resolveProviderUserAgent(ctx)
        }
      },
      input.timeoutMs,
      ctx
    );
    if (!res.ok) throw new Error(`Bing News RSS HTTP ${res.status}`);
    const { text } = await readTextWithLimit(res, MAX_SEARCH_RESPONSE_BYTES);
    return { hits: parseRssSearchHits(text, input.maxResults) };
  }
});
registerSearchProvider({
  meta: {
    id: "google_news_rss",
    label: "Google News RSS",
    category: "search",
    tier: "free_no_key",
    tierLabel: "免费免Key",
    workersCompatible: true,
    requiresApiKey: false,
    defaultEnvVars: [],
    description: "零配置免费多语言新闻检索，与 Bing News 互为免费主备。"
  },
  async search(input, ctx) {
    const { hl, gl, ceid } = resolveLangRegion(input.lang);
    const qs = new URLSearchParams({ q: input.query, hl, gl, ceid });
    const res = await fetchWithRuntimePolicy(
      `https://news.google.com/rss/search?${qs.toString()}`,
      {
        method: "GET",
        headers: {
          Accept: "application/rss+xml, application/xml, text/xml;q=0.9",
          "User-Agent": resolveProviderUserAgent(ctx)
        }
      },
      input.timeoutMs,
      ctx
    );
    if (!res.ok) throw new Error(`Google News RSS HTTP ${res.status}`);
    const { text } = await readTextWithLimit(res, MAX_SEARCH_RESPONSE_BYTES);
    return { hits: parseRssSearchHits(text, input.maxResults) };
  }
});
registerSearchProvider({
  meta: {
    id: "searxng",
    label: "SearXNG（自托管免费）",
    category: "search",
    tier: "self_hosted_free",
    tierLabel: "自托管免费",
    workersCompatible: true,
    requiresApiKey: false,
    defaultEnvVars: ["SEARXNG_BASE_URL"],
    description: "对接租户自有 SearXNG 实例（Docker --profile search 一键启动，零检索费用）。"
  },
  async search(input, ctx) {
    const endpoint = typeof input.config.endpoint === "string" && input.config.endpoint.trim() || input.skill?.endpoint?.trim() || readProviderSecret("SEARXNG_BASE_URL", ctx) || "";
    if (!endpoint) {
      throw new Error("未配置 SEARXNG_BASE_URL 或技能 endpoint。");
    }
    const base = endpoint.replace(/\/+$/, "");
    const qs = new URLSearchParams({ q: input.query, format: "json" });
    if (input.lang) qs.set("language", input.lang);
    const res = await fetchWithRuntimePolicy(
      `${base}/search?${qs.toString()}`,
      { method: "GET", headers: { Accept: "application/json" } },
      input.timeoutMs,
      { ...ctx, allowPrivateNetwork: input.skill?.allowPrivateNetwork ?? ctx.allowPrivateNetwork }
    );
    if (!res.ok) throw new Error(`SearXNG 返回 HTTP ${res.status}`);
    const { text } = await readTextWithLimit(res, MAX_SEARCH_RESPONSE_BYTES);
    const parsed = JSON.parse(text);
    const hits = (parsed.results ?? []).slice(0, input.maxResults).map((r) => ({
      title: String(r.title ?? "").trim(),
      url: String(r.url ?? "").trim(),
      snippet: String(r.content ?? r.snippet ?? r.title ?? "").trim().slice(0, 420),
      ...typeof r.publishedDate === "string" ? { publishedAt: r.publishedDate } : {},
      ...typeof r.engine === "string" ? { source: r.engine } : {}
    })).filter((h) => h.title && /^https?:\/\//i.test(h.url));
    return { hits };
  }
});
registerSearchProvider({
  meta: {
    id: "tavily",
    label: "Tavily Search",
    category: "search",
    tier: "free_tier",
    tierLabel: "免费额度(1k/月)",
    workersCompatible: true,
    requiresApiKey: true,
    defaultEnvVars: ["TAVILY_API_KEY"],
    description: "专为 AI Agent 优化的搜索 API，每月含 1000 次免费额度。"
  },
  async search(input, ctx) {
    const apiKey = resolveProviderKey("TAVILY_API_KEY", input.skill, ctx);
    if (!apiKey) {
      throw new Error("未配置 TAVILY_API_KEY。");
    }
    const res = await fetchWithRuntimePolicy(
      "https://api.tavily.com/search",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: apiKey,
          query: input.query,
          topic: "news",
          max_results: input.maxResults,
          include_answer: false
        })
      },
      input.timeoutMs,
      ctx
    );
    if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
    const { text } = await readTextWithLimit(res, MAX_SEARCH_RESPONSE_BYTES);
    const parsed = JSON.parse(text);
    const hits = (parsed.results ?? []).slice(0, input.maxResults).map((r) => ({
      title: String(r.title ?? "").trim(),
      url: String(r.url ?? "").trim(),
      snippet: String(r.content ?? r.snippet ?? "").trim().slice(0, 500),
      ...typeof r.published_date === "string" ? { publishedAt: r.published_date } : {},
      source: "tavily"
    })).filter((h) => h.title && /^https?:\/\//i.test(h.url));
    return { hits };
  }
});
registerSearchProvider({
  meta: {
    id: "brave",
    label: "Brave Search",
    category: "search",
    tier: "free_tier",
    tierLabel: "免费额度(2k/月)",
    workersCompatible: true,
    requiresApiKey: true,
    defaultEnvVars: ["BRAVE_SEARCH_API_KEY"],
    description: "独立网页/新闻索引引擎，免费档每月提供 2000 次查询。"
  },
  async search(input, ctx) {
    const apiKey = resolveProviderKey("BRAVE_SEARCH_API_KEY", input.skill, ctx);
    if (!apiKey) {
      throw new Error("未配置 BRAVE_SEARCH_API_KEY。");
    }
    const qs = new URLSearchParams({ q: input.query, count: String(input.maxResults) });
    const res = await fetchWithRuntimePolicy(
      `https://api.search.brave.com/res/v1/web/search?${qs.toString()}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "X-Subscription-Token": apiKey
        }
      },
      input.timeoutMs,
      ctx
    );
    if (!res.ok) throw new Error(`Brave Search HTTP ${res.status}`);
    const { text } = await readTextWithLimit(res, MAX_SEARCH_RESPONSE_BYTES);
    const parsed = JSON.parse(text);
    const hits = (parsed.web?.results ?? []).slice(0, input.maxResults).map((r) => ({
      title: String(r.title ?? "").trim(),
      url: String(r.url ?? "").trim(),
      snippet: String(r.description ?? "").trim().slice(0, 420),
      ...typeof r.age === "string" ? { publishedAt: r.age } : {},
      source: "brave"
    })).filter((h) => h.title && /^https?:\/\//i.test(h.url));
    return { hits };
  }
});
registerSearchProvider({
  meta: {
    id: "exa",
    label: "Exa Semantic Search",
    category: "search",
    tier: "free_tier",
    tierLabel: "免费额度(1k/月)",
    workersCompatible: true,
    requiresApiKey: true,
    defaultEnvVars: ["EXA_API_KEY"],
    description: "语义检索深链与一手报告，免费赠送初始检索额度。"
  },
  async search(input, ctx) {
    const apiKey = resolveProviderKey("EXA_API_KEY", input.skill, ctx);
    if (!apiKey) {
      throw new Error("未配置 EXA_API_KEY。");
    }
    const res = await fetchWithRuntimePolicy(
      "https://api.exa.ai/search",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey
        },
        body: JSON.stringify({
          query: input.query,
          numResults: input.maxResults,
          contents: { text: { maxCharacters: 400 } }
        })
      },
      input.timeoutMs,
      ctx
    );
    if (!res.ok) throw new Error(`Exa HTTP ${res.status}`);
    const { text } = await readTextWithLimit(res, MAX_SEARCH_RESPONSE_BYTES);
    const parsed = JSON.parse(text);
    const hits = (parsed.results ?? []).slice(0, input.maxResults).map((r) => ({
      title: String(r.title ?? "").trim(),
      url: String(r.url ?? "").trim(),
      snippet: String(r.text ?? r.snippet ?? "").trim().slice(0, 420),
      ...typeof r.publishedDate === "string" ? { publishedAt: r.publishedDate } : {},
      source: "exa"
    })).filter((h) => h.title && /^https?:\/\//i.test(h.url));
    return { hits };
  }
});
function resolveConfiguredSearchProviders(config, ctx, skill) {
  const configured = Array.isArray(config.providers) ? config.providers.map((p) => String(p).trim()).filter(Boolean) : typeof config.provider === "string" && config.provider.trim() ? [config.provider.trim()] : [];
  if (configured.length > 0) return configured;
  const auto = [];
  if (readProviderSecret("SEARXNG_BASE_URL", ctx) || skill?.endpoint) auto.push("searxng");
  if (readProviderSecret("TAVILY_API_KEY", ctx)) auto.push("tavily");
  if (readProviderSecret("BRAVE_SEARCH_API_KEY", ctx)) auto.push("brave");
  auto.push("bing_news_rss", "google_news_rss");
  const deduped = Array.from(new Set(auto));
  if (Array.isArray(ctx.allowedProviders)) {
    const allowedSet = new Set(ctx.allowedProviders);
    return deduped.filter((id) => allowedSet.has(id));
  }
  return deduped;
}
async function executeWebSearch(params) {
  const { signal, config, skill, ctx } = params;
  const trigger = String(config.trigger ?? "always");
  const query = buildSearchQueryFromSignal(signal, config);
  if (trigger === "on_conflict" && signal.conflict?.status !== "contested") {
    return {
      skipped: true,
      skipReason: "当前信号不存在多源冲突，按 trigger=on_conflict 跳过搜索以节省耗时与额度",
      query,
      hits: [],
      evidences: [],
      attempts: []
    };
  }
  if (trigger === "on_high_impact") {
    const threshold = Math.max(0, Math.min(100, Number(config.minImpactScore ?? 70)));
    if (signal.impactScore < threshold) {
      return {
        skipped: true,
        skipReason: `信号影响分 ${signal.impactScore} 低于触发门槛 ${threshold}`,
        query,
        hits: [],
        evidences: [],
        attempts: []
      };
    }
  }
  const maxResults = Math.max(1, Math.min(8, Number(config.maxResults ?? 4) || 4));
  const timeoutMs = Math.max(1e3, Math.min(25e3, skill?.timeoutMs ?? Number(config.timeoutMs ?? 8e3)));
  const providerChain = resolveConfiguredSearchProviders(config, ctx, skill);
  const allowedSet = Array.isArray(ctx.allowedProviders) ? new Set(ctx.allowedProviders) : null;
  const citeSearchResults = config.citeSearchResults === true;
  const attempts = [];
  let anyProviderSucceeded = false;
  let lastError;
  for (const providerId of providerChain) {
    if (allowedSet && !allowedSet.has(providerId)) {
      lastError = CLOUD_DISALLOWED_PROVIDER_REASON;
      attempts.push({
        provider: providerId,
        ok: false,
        hitCount: 0,
        durationMs: 0,
        error: CLOUD_DISALLOWED_PROVIDER_REASON
      });
      continue;
    }
    const provider = getSearchProvider(providerId);
    if (!provider) {
      lastError = "未知搜索 Provider";
      attempts.push({ provider: providerId, ok: false, hitCount: 0, durationMs: 0, error: "未知搜索 Provider" });
      continue;
    }
    const started = Date.now();
    try {
      const res = await provider.search(
        {
          query,
          lang: typeof config.lang === "string" && config.lang.trim() ? config.lang.trim() : signal.lang,
          maxResults,
          timeoutMs,
          skill,
          config
        },
        ctx
      );
      anyProviderSucceeded = true;
      attempts.push({
        provider: providerId,
        ok: true,
        hitCount: res.hits.length,
        durationMs: Date.now() - started
      });
      if (res.hits.length > 0) {
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const evidences = res.hits.map((hit, idx) => ({
          id: `ev_search_${providerId}_${idx + 1}`,
          kind: "search_result",
          provider: providerId,
          title: hit.title,
          url: hit.url,
          content: hit.snippet || hit.title,
          snippet: hit.snippet,
          capturedAt: now,
          metadata: {
            ...hit.publishedAt ? { publishedAt: hit.publishedAt } : {},
            ...hit.source ? { source: hit.source } : {},
            ...citeSearchResults ? { cite: true } : {}
          }
        }));
        return {
          skipped: false,
          query,
          provider: providerId,
          hits: res.hits,
          evidences,
          attempts
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = msg;
      attempts.push({
        provider: providerId,
        ok: false,
        hitCount: 0,
        durationMs: Date.now() - started,
        error: msg
      });
    }
  }
  return {
    skipped: false,
    query,
    hits: [],
    evidences: [],
    attempts,
    ...!anyProviderSucceeded && lastError ? { error: lastError } : {}
  };
}

// src/agent-core/providers/index.ts
var BUILTIN_SKILLS_META = [
  {
    action: "rule_filter",
    label: "确定性规则过滤",
    category: "filter",
    description: "按影响分、语种、包含/排除关键词或冲突拦截做 0 Token 筛选。"
  },
  {
    action: "web_read",
    label: "分层网页深读（Markdown/渲染）",
    category: "research",
    description: "L1 免费静态抓正文 → 空壳 SPA 自动降级 L2（Jina / Cloudflare Browser Rendering / Firecrawl）。",
    defaultProviders: ["static_http", "jina_reader"]
  },
  {
    action: "web_search",
    label: "实时网络核查搜索",
    category: "research",
    description: "支持免 Key 新闻检索（Bing/Google News RSS）、本地 SearXNG 与 Tavily/Brave/Exa 补充背景及事实验证。",
    defaultProviders: ["bing_news_rss", "google_news_rss"]
  },
  {
    action: "keyword_highlight",
    label: "关键词加粗高亮",
    category: "transform",
    description: "对命中热点关键词自动追加 Markdown 高亮与标签归集。"
  },
  {
    action: "summary_extract",
    label: "关键句摘要提炼",
    category: "transform",
    description: "零模型消耗抽取关键句并补齐 keyFacts。"
  }
];
function toCapabilityView(meta, providerSecrets, allowSet) {
  const missingEnvVars = meta.defaultEnvVars.filter((key) => {
    const val = providerSecrets[key];
    return typeof val !== "string" || !val.trim();
  });
  const cloudAllowed = allowSet.has(meta.id);
  const ready = cloudAllowed && (meta.tier === "free_no_key" || missingEnvVars.length === 0);
  return {
    ...meta,
    cloudAllowed,
    ready,
    missingEnvVars
  };
}
function getAgentCapabilitiesCatalog(providerSecrets = {}, options = {}) {
  const cloudAllowlist = options.cloudAllowlist ? Array.from(new Set(options.cloudAllowlist)) : [...DEFAULT_CLOUD_PROVIDER_ALLOWLIST];
  const allowSet = new Set(cloudAllowlist);
  const dryRunRatePerMin = typeof options.dryRunRatePerMin === "number" && Number.isFinite(options.dryRunRatePerMin) ? Math.max(0, Math.round(options.dryRunRatePerMin)) : 0;
  return {
    builtinSkills: BUILTIN_SKILLS_META,
    searchProviders: listSearchProviders().map(
      (p) => toCapabilityView(p.meta, providerSecrets, allowSet)
    ),
    readProviders: listWebReaders().map(
      (p) => toCapabilityView(p.meta, providerSecrets, allowSet)
    ),
    policy: {
      cloudAllowlist,
      dryRunRatePerMin
    }
  };
}
export {
  CLOUD_DISALLOWED_PROVIDER_REASON,
  DEFAULT_CLOUD_PROVIDER_ALLOWLIST,
  decodeHtmlEntities,
  executeWebRead,
  executeWebSearch,
  extractMarkdownFromHtml,
  getAgentCapabilitiesCatalog,
  getSearchProvider,
  getWebReader,
  listSearchProviders,
  listWebReaders,
  parseRssSearchHits,
  readProviderSecret,
  registerSearchProvider,
  registerWebReader,
  resolveConfiguredReadProviders,
  resolveConfiguredSearchProviders,
  resolveProviderKey
};
