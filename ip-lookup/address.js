"use strict";

// IP 文本解析与网段分类：纯计算、零 IO，后端与单测共用同一份判定。
// 保留网段在本地就能给出结论，绝不把这类地址外发给第三方数据源。
const net = require("node:net");

// [网络地址, 前缀长度, 展示语]。顺序即优先级：先命中先返回。
const RESERVED_IPV4 = [
  ["0.0.0.0", 8, "未指定地址"],
  ["10.0.0.0", 8, "私有地址"],
  ["100.64.0.0", 10, "运营商级 NAT"],
  ["127.0.0.0", 8, "本机回环地址"],
  ["169.254.0.0", 16, "链路本地地址"],
  ["172.16.0.0", 12, "私有地址"],
  ["192.0.0.0", 24, "协议专用地址"],
  ["192.0.2.0", 24, "文档示例地址"],
  ["192.168.0.0", 16, "私有地址"],
  ["198.18.0.0", 15, "网络测试地址"],
  ["198.51.100.0", 24, "文档示例地址"],
  ["203.0.113.0", 24, "文档示例地址"],
  ["224.0.0.0", 4, "组播地址"],
  ["240.0.0.0", 4, "保留地址"],
];

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function ipv4ToInt(ip) {
  // 位运算在 >>> 边界上会翻负，这里一律用乘加，值域停在 2^32 内。
  return ip.split(".").reduce((total, part) => total * 256 + Number(part), 0);
}

/** 点分十进制展开成 8 组 16 位；非法或非 IPv6 返回 null。 */
function ipv6Groups(ip) {
  if (net.isIP(ip) !== 6) return null;

  let text = ip;
  const embedded = text.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (embedded) {
    // 内嵌 IPv4（如 ::ffff:192.168.1.1）折成两组 16 位，后续判定统一走分组。
    const value = ipv4ToInt(embedded[1]);
    text = `${text.slice(0, -embedded[1].length)}${(value >>> 16).toString(16)}:${(value & 0xffff).toString(16)}`;
  }

  const [head, tail = null] = text.split("::");
  const parse = (part) => (part ? part.split(":").filter(Boolean).map((g) => parseInt(g, 16)) : []);
  const left = parse(head);
  if (tail === null) return left.length === 8 ? left : null;

  const right = parse(tail);
  const gap = 8 - left.length - right.length;
  return gap < 0 ? null : [...left, ...Array(gap).fill(0), ...right];
}

/**
 * 判定地址归属。`reserved` 为真表示不必也不该发给公网数据源。
 * @returns {{ reserved: boolean, label: string, version: number }}
 */
function classify(rawIP) {
  const ip = clean(rawIP);
  const version = net.isIP(ip);
  if (!version) return { reserved: false, label: "", version: 0 };

  if (version === 4) {
    const value = ipv4ToInt(ip);
    if (value === 0xffffffff) return { reserved: true, label: "广播地址", version };
    for (const [network, bits, label] of RESERVED_IPV4) {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      if ((value & mask) >>> 0 === ipv4ToInt(network)) return { reserved: true, label, version };
    }
    return { reserved: false, label: "", version };
  }

  const groups = ipv6Groups(ip);
  if (!groups) return { reserved: false, label: "", version };

  // ::ffff:0:0/96 是 IPv4 映射段，按承载的 IPv4 判定，避免两套结论。
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (mapped) {
    const ipv4 = `${groups[6] >>> 8}.${groups[6] & 0xff}.${groups[7] >>> 8}.${groups[7] & 0xff}`;
    return { ...classify(ipv4), version };
  }

  const empty = groups.every((g) => g === 0);
  if (empty) return { reserved: true, label: "未指定地址", version };
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) {
    return { reserved: true, label: "本机回环地址", version };
  }
  if ((groups[0] & 0xfe00) === 0xfc00) return { reserved: true, label: "唯一本地地址", version };
  if ((groups[0] & 0xffc0) === 0xfe80) return { reserved: true, label: "链路本地地址", version };
  if ((groups[0] & 0xff00) === 0xff00) return { reserved: true, label: "组播地址", version };
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) {
    return { reserved: true, label: "文档示例地址", version };
  }
  return { reserved: false, label: "", version };
}

/**
 * 容忍复制来的「IPv4:端口」与「[IPv6]:端口」，其余一律交给 net.isIP 严格裁决。
 * @returns {string} 规范化后的地址，无法识别时为空串
 */
function normalizeIP(raw) {
  const text = clean(raw);
  if (!text) return "";

  const bracketed = text.match(/^\[([^\]]+)\](?::\d{1,5})?$/);
  if (bracketed) return net.isIP(bracketed[1]) === 6 ? bracketed[1] : "";

  const ipv4WithPort = text.match(/^((?:\d{1,3}\.){3}\d{1,3}):\d{1,5}$/);
  if (ipv4WithPort) return net.isIP(ipv4WithPort[1]) === 4 ? ipv4WithPort[1] : "";

  return net.isIP(text) ? text : "";
}

function isNoisyInterface(name) {
  return /^(?:lo|awdl|llw|anpi|gif|stf)/i.test(name);
}

/**
 * 从 os.networkInterfaces() 的结果里挑出值得展示的本机地址。
 * 入参保持外部传入，好让排序规则可单测。
 */
function localAddresses(interfaces, limit = 3) {
  const found = [];
  const seen = new Set();

  for (const [name, addresses] of Object.entries(interfaces || {})) {
    if (isNoisyInterface(name)) continue;
    for (const entry of addresses || []) {
      const address = clean(entry && entry.address);
      const version = net.isIP(address);
      if (!version || entry.internal || seen.has(address)) continue;
      // 链路本地地址（169.254./fe80::）不具备可达性，列出来只会干扰。
      if (classify(address).label === "链路本地地址") continue;
      seen.add(address);
      found.push({ address, version, name });
    }
  }

  // en*（Wi-Fi/以太网）优先，其次保留 VPN 等真实接口；IPv4 在同接口内优先。
  return found.sort((lhs, rhs) => {
    const lhsInterface = /^en\d+$/i.test(lhs.name) ? 0 : 1;
    const rhsInterface = /^en\d+$/i.test(rhs.name) ? 0 : 1;
    return lhsInterface - rhsInterface
      || lhs.name.localeCompare(rhs.name)
      || lhs.version - rhs.version
      || lhs.address.localeCompare(rhs.address);
  }).slice(0, limit);
}

module.exports = { classify, normalizeIP, localAddresses, clean };
