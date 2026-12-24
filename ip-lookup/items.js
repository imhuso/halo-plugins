"use strict";

// 结果条目的渲染语义：插件只给 title/subtitle/action，怎么显示由框架决定。
// 这一层不碰网络也不碰 halo，便于单测。
const { classify, clean } = require("./address");

function unique(values) {
  return Array.from(new Set(values.map(clean).filter(Boolean)));
}

function localItems(addresses) {
  if (!addresses.length) {
    return [{
      title: "没有找到可用的局域网地址",
      subtitle: "请检查 Wi-Fi、以太网或 VPN 连接",
      kind: "hint",
    }];
  }

  return addresses.map(({ address, version, name }) => ({
    title: address,
    subtitle: `局域网 IPv${version} · ${name}`,
    action: { type: "copy", value: address },
    kind: "copy",
  }));
}

function locationText(data) {
  return unique([data.country, data.region, data.city]).join(" · ");
}

function networkText(data) {
  return unique([
    data.asn,
    data.org,
    data.isp,
    data.hostname,
    data.domain,
    data.network,
    ...(data.networkFlags || []),
  ]).join(" · ");
}

function coordinateText(data) {
  if (!Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return "";
  return `${data.latitude},${data.longitude}`;
}

function fullLookupItems(data, {
  own = false,
  preview = false,
  allowCompare = true,
  compared = false,
} = {}) {
  const ip = clean(data.ip);
  const location = locationText(data);
  const network = networkText(data);
  const coordinates = coordinateText(data);
  const type = clean(data.type) || (classify(ip).version === 6 ? "IPv6" : "IPv4");
  const items = [{
    title: ip,
    subtitle: unique([
      own ? `当前公网 ${type}` : type,
      location,
      data.source && `${data.source.label} 估算`,
    ]).join(" · "),
    action: { type: "copy", value: ip },
    kind: preview ? "preview" : "copy",
  }];

  if (location) {
    const postal = clean(data.postal);
    const copyValue = unique([location, postal ? `邮编 ${postal}` : "", coordinates]).join(" · ");
    items.push({
      title: location,
      subtitle: unique([postal ? `邮编 ${postal}` : "", coordinates, "IP 数据库估算位置"]).join(" · "),
      action: { type: "copy", value: copyValue },
      kind: "copy",
    });
  }

  if (network) {
    items.push({
      title: clean(data.org) || clean(data.isp) || clean(data.asn) || "网络归属",
      subtitle: network,
      action: { type: "copy", value: network },
      kind: "copy",
    });
  }

  if (clean(data.timezone)) {
    items.push({
      title: data.timezone,
      subtitle: "所在区域时区",
      action: { type: "copy", value: data.timezone },
      kind: "copy",
    });
  }

  if (coordinates) {
    items.push({
      title: "在网页地图查看估算位置",
      subtitle: `${coordinates} · 并非设备实时定位或街道地址`,
      action: {
        type: "open",
        value: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`,
      },
      kind: "navigation",
    });
  }

  if (allowCompare && data.source) {
    items.push({
      title: "用另一数据源交叉核对",
      subtitle: `当前地理数据库：${data.source.label} · 仅执行时才请求另一服务`,
      action: {
        type: "capability",
        value: "actions.compare-source",
        params: { ip, currentSource: data.source.id },
      },
      kind: "action",
    });
  } else if (data.source) {
    items.push({
      title: compared ? "交叉核对结果" : "数据来源",
      subtitle: `${data.source.label} · IP 定位仅代表城市或区域级估算`,
      kind: "info",
    });
  }

  return items;
}

function invalidHint() {
  return {
    title: "请输入有效的 IPv4 或 IPv6 地址",
    subtitle: "例如 8.8.8.8 或 2001:4860:4860::8888",
    kind: "hint",
  };
}

/** 保留网段是确定的结论而非故障，单独成型：不提"稍后重试"，也不查公网。 */
function reservedItems(ip, { preview = false } = {}) {
  const { label, version } = classify(ip);
  return [
    {
      title: ip,
      subtitle: `${label} · IPv${version}`,
      action: { type: "copy", value: ip },
      kind: preview ? "preview" : "copy",
    },
    {
      title: "该网段不对应公网归属",
      subtitle: "由 RFC 保留给内网、回环或测试使用，已在本地判定，未向查询服务发送",
      kind: "info",
    },
  ];
}

/** `includeLocal` 只影响文案；局域网条目由调用方拼接（读网卡是 IO，不属于这一层）。 */
function lookupFailureItems(error, ip, { includeLocal = false, preview = false } = {}) {
  if (ip && error && error.code === "reserved") return reservedItems(ip, { preview });

  const items = [];
  if (ip) {
    items.push({
      title: ip,
      subtitle: `已识别为 IPv${classify(ip).version} · 公网信息暂不可用`,
      action: { type: "copy", value: ip },
      kind: preview ? "preview" : "copy",
    });
  }
  items.push({
    title: error && error.message ? error.message : "IP 查询服务暂时不可用",
    subtitle: includeLocal ? "局域网地址仍可正常使用" : "请稍后重试",
    kind: "hint",
  });
  return items;
}

module.exports = { localItems, fullLookupItems, invalidHint, reservedItems, lookupFailureItems };
