"use strict";

// IP 查询插件的 I/O 层：钩子接线在这里，解析在 address.js，远端数据源在 sources.js，
// 条目语义在 items.js。局域网地址完全本机读取；公网查询按需发生，不常驻、不后台采样。
const os = require("node:os");
const halo = require("halo");
const { normalizeIP, localAddresses } = require("./address");
const { lookup, lookupAlternative } = require("./sources");
const {
  localItems,
  fullLookupItems,
  invalidHint,
  lookupFailureItems,
} = require("./items");

const LOCAL_KEYWORDS = new Set(["localip", "lanip", "内网ip", "局域网ip"]);

function currentLocalItems() {
  return localItems(localAddresses(os.networkInterfaces()));
}

async function queryItems(text, keyword) {
  const query = typeof text === "string" ? text.trim() : "";
  const route = (typeof keyword === "string" ? keyword.trim() : "").toLowerCase();

  if (!query && LOCAL_KEYWORDS.has(route)) return currentLocalItems();

  if (!query) {
    if (!route) return [];
    try {
      const data = await lookup("");
      return [...fullLookupItems(data, { own: true }), ...currentLocalItems()];
    } catch (error) {
      return [...lookupFailureItems(error, "", { includeLocal: true }), ...currentLocalItems()];
    }
  }

  const ip = normalizeIP(query);
  if (!ip) return route ? [invalidHint()] : [];

  try {
    // 完整 IP 是强内容命中，自动路径也直接给完整信息，不要求用户再进入插件。
    return fullLookupItems(await lookup(ip));
  } catch (error) {
    return lookupFailureItems(error, ip);
  }
}

halo.onQuery((text, { keyword } = {}) => queryItems(text, keyword));

halo.onSelection(async (text) => {
  const ip = normalizeIP(text);
  if (!ip) return [];
  try {
    return fullLookupItems(await lookup(ip), { preview: true });
  } catch (error) {
    return lookupFailureItems(error, ip, { preview: true });
  }
});

halo.command("compare-source", async ({ ip: rawIP, currentSource } = {}) => {
  const ip = normalizeIP(rawIP);
  if (!ip) return { items: [invalidHint()] };
  try {
    const data = await lookupAlternative(ip, typeof currentSource === "string" ? currentSource.trim() : "");
    return {
      items: fullLookupItems(data, { allowCompare: false, compared: true }),
      toast: { style: "success", message: `已使用 ${data.source.label} 交叉核对` },
    };
  } catch (error) {
    return {
      items: lookupFailureItems(error, ip),
      toast: { style: "error", message: "备用数据源暂时不可用" },
    };
  }
});

halo.run();
