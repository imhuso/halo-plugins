"use strict";

// 三个来源统一折成同一份宿主无关模型。默认查询严格串行降级：正常情况只把 IP
// 发给第一个成功的来源；只有用户执行“交叉核对”时才主动请求另一家。
// 保留网段在入口就被挡下，不会外发。
const { classify, clean } = require("./address");

const REQUEST_TIMEOUT_MS = 3_500;
// 降级链的总预算：宁可早点告诉用户查不到，也不让搜索框空转到十几秒。
const TOTAL_BUDGET_MS = 8_000;
const MIN_ATTEMPT_MS = 800;
const PUBLIC_CACHE_MS = 30_000;
const LOOKUP_CACHE_MS = 10 * 60_000;
const MAX_CACHE_ENTRIES = 96;

// 单个 LRU 承载两类键：`<源>:<ip>` 是某来源的原始结论（交叉核对可复用），
// `ip:<ip>` 是默认查询的最终结论（命中就跳过整条降级链）。
const cache = new Map();
const inFlight = new Map();

class LookupError extends Error {
  constructor(message, code = "lookup") {
    super(message);
    this.code = code;
  }
}

function number(value) {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const result = typeof value === "number" ? value : Number(value);
  return Number.isFinite(result) ? result : null;
}

function normalizeASN(value) {
  const raw = clean(value == null ? "" : String(value)).toUpperCase();
  if (!raw || raw === "AS0") return "";
  return raw.startsWith("AS") ? raw : `AS${raw}`;
}

// Intl.DisplayNames 构造不便宜，热路径上按语言复用同一个实例。
let countryNames = null;
function localizedCountry(code, fallback) {
  const normalized = clean(code).toUpperCase();
  if (!normalized) return clean(fallback);
  try {
    if (!countryNames) countryNames = new Intl.DisplayNames(["zh-CN"], { type: "region" });
    return countryNames.of(normalized) || clean(fallback) || normalized;
  } catch (_error) {
    return clean(fallback) || normalized;
  }
}

function ipType(ip) {
  return classify(ip).version === 6 ? "IPv6" : "IPv4";
}

function networkFlags(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function cacheGet(key) {
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  if (cached) cache.delete(key);
  return null;
}

function cachePut(key, data, ttl) {
  cache.delete(key);
  cache.set(key, { data, expiresAt: Date.now() + ttl });
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
}

async function fetchJSON(url, timeoutMS) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMS);
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (response.status === 429) throw new LookupError("查询服务请求过于频繁", "rate-limit");
    if (!response.ok) throw new LookupError(`查询服务返回 HTTP ${response.status}`, "http");
    try {
      return await response.json();
    } catch (_error) {
      throw new LookupError("查询服务返回了无法识别的数据", "response");
    }
  } catch (error) {
    if (error instanceof LookupError) throw error;
    if (error && error.name === "AbortError") throw new LookupError("查询超时", "timeout");
    throw new LookupError("无法连接查询服务", "network");
  } finally {
    clearTimeout(timeout);
  }
}

function primaryURL(ip) {
  return ip
    ? `https://ipinfo.io/${encodeURIComponent(ip)}/json`
    : "https://ipinfo.io/json";
}

function normalizePrimary(data) {
  if (data && data.bogon === true) throw new LookupError("私有或保留地址没有公网归属信息", "reserved");
  if (!data || data.error || !clean(data.ip)) {
    const message = clean(data && (data.error && (data.error.message || data.error.title)));
    throw new LookupError(message || "数据源 A 没有返回有效结果", "response");
  }
  const orgMatch = clean(data.org).match(/^(AS\d+)\s+(.+)$/i);
  const coordinates = clean(data.loc).split(",");
  return {
    ip: clean(data.ip),
    type: ipType(data.ip),
    country: localizedCountry(data.country, data.country),
    countryCode: clean(data.country).toUpperCase(),
    region: clean(data.region),
    city: clean(data.city),
    postal: clean(data.postal),
    latitude: number(coordinates[0]),
    longitude: number(coordinates[1]),
    asn: orgMatch ? normalizeASN(orgMatch[1]) : "",
    org: orgMatch ? clean(orgMatch[2]) : clean(data.org),
    isp: "",
    hostname: clean(data.hostname),
    domain: "",
    network: "",
    timezone: clean(data.timezone),
    networkFlags: networkFlags([data.anycast ? "Anycast" : ""]),
    source: { id: "source-a", label: "数据源 A" },
  };
}

function secondaryURL(ip) {
  const path = ip ? encodeURIComponent(ip) : "";
  return `https://ipwhois.app/json/${path}`;
}

function normalizeSecondary(data) {
  if (!data || data.success === false) {
    const message = clean(data && data.message);
    if (/reserved|private|range/i.test(message)) {
      throw new LookupError("私有或保留地址没有公网归属信息", "reserved");
    }
    throw new LookupError(message || "数据源 B 没有返回有效结果", "response");
  }
  if (!clean(data.ip)) throw new LookupError("数据源 B 没有返回 IP", "response");
  return {
    ip: clean(data.ip),
    type: clean(data.type) || ipType(data.ip),
    country: localizedCountry(data.country_code, data.country),
    countryCode: clean(data.country_code).toUpperCase(),
    region: clean(data.region),
    city: clean(data.city),
    postal: clean(data.postal),
    latitude: number(data.latitude),
    longitude: number(data.longitude),
    asn: normalizeASN(data.asn),
    org: clean(data.org),
    isp: clean(data.isp),
    hostname: "",
    domain: clean(data.domain),
    network: "",
    timezone: clean(data.timezone),
    networkFlags: [],
    source: { id: "source-b", label: "数据源 B" },
  };
}

function tertiaryURL(ip) {
  return ip
    ? `https://api.ipquery.io/${encodeURIComponent(ip)}`
    : "https://api.ipquery.io/?format=json";
}

function normalizeTertiary(data) {
  if (!data || !clean(data.ip)) throw new LookupError("数据源 C 没有返回有效结果", "response");
  const location = data.location || {};
  const isp = data.isp || {};
  const risk = data.risk || {};
  return {
    ip: clean(data.ip),
    type: ipType(data.ip),
    country: localizedCountry(location.country_code, location.country),
    countryCode: clean(location.country_code).toUpperCase(),
    region: clean(location.state),
    city: clean(location.city),
    postal: clean(location.zipcode),
    latitude: number(location.latitude),
    longitude: number(location.longitude),
    asn: normalizeASN(isp.asn),
    org: clean(isp.org),
    isp: clean(isp.isp),
    hostname: "",
    domain: "",
    network: "",
    timezone: clean(location.timezone),
    networkFlags: networkFlags([
      risk.is_vpn || risk.is_proxy ? "代理或 VPN" : "",
      risk.is_tor ? "Tor 出口" : "",
      risk.is_datacenter ? "数据中心" : "",
      risk.is_mobile ? "移动网络" : "",
    ]),
    source: { id: "source-c", label: "数据源 C" },
  };
}

const SOURCES = [
  { id: "source-a", label: "数据源 A", url: primaryURL, normalize: normalizePrimary },
  { id: "source-b", label: "数据源 B", url: secondaryURL, normalize: normalizeSecondary },
  { id: "source-c", label: "数据源 C", url: tertiaryURL, normalize: normalizeTertiary },
];

async function lookupFrom(source, ip, timeoutMS) {
  const key = `${source.id}:${ip || "__public__"}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  if (inFlight.has(key)) return inFlight.get(key);

  const request = (async () => {
    const data = source.normalize(await fetchJSON(source.url(ip), timeoutMS));
    cachePut(key, data, ip ? LOOKUP_CACHE_MS : PUBLIC_CACHE_MS);
    return data;
  })();
  inFlight.set(key, request);
  try {
    return await request;
  } finally {
    inFlight.delete(key);
  }
}

async function firstAvailable(ip, sources) {
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let lastError = null;

  for (const source of sources) {
    // 剩余预算不够一次像样的往返就收手，别把等待摊给用户。
    const budget = Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now());
    if (budget < MIN_ATTEMPT_MS) break;
    try {
      return await lookupFrom(source, ip, budget);
    } catch (error) {
      if (error && error.code === "reserved") throw error;
      lastError = error;
    }
  }

  throw new LookupError(
    (lastError && lastError.code === "rate-limit")
      ? "查询服务请求过于频繁，请稍后重试"
      : "所有 IP 查询服务暂时不可用",
    (lastError && lastError.code) || "network"
  );
}

/** 保留网段本地即可定性，拦在这里既省一次外发，也不把内网地址交给第三方。 */
function assertQueryable(ip) {
  if (!ip) return;
  const { reserved, label } = classify(ip);
  if (reserved) throw new LookupError(`${label}没有公网归属信息`, "reserved");
}

async function lookup(ip) {
  assertQueryable(ip);
  const key = `ip:${ip || "__public__"}`;
  const cached = cacheGet(key);
  if (cached) return cached;
  const data = await firstAvailable(ip, SOURCES);
  cachePut(key, data, ip ? LOOKUP_CACHE_MS : PUBLIC_CACHE_MS);
  return data;
}

async function lookupAlternative(ip, currentSource) {
  assertQueryable(ip);
  return firstAvailable(ip, SOURCES.filter((source) => source.id !== currentSource));
}

module.exports = {
  lookup,
  lookupAlternative,
  LookupError,
  // 仅供单测：字段归一化是纯函数，网络层不参与。
  _normalize: { primary: normalizePrimary, secondary: normalizeSecondary, tertiary: normalizeTertiary },
};
