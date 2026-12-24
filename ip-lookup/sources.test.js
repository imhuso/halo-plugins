import { describe, expect, it } from "vitest";
import { _normalize } from "./sources.js";

// 样本取自各服务对 8.8.8.8 的真实响应（已裁剪到用得上的字段）。
describe("字段归一化", () => {
  it("数据源 A：从 org 里拆出 ASN，保留 hostname 与 anycast", () => {
    expect(_normalize.primary({
      ip: "8.8.8.8",
      hostname: "dns.example.com",
      city: "Mountain View",
      region: "California",
      country: "US",
      loc: "37.4056,-122.0775",
      org: "AS15169 Example Networks",
      postal: "94043",
      timezone: "America/Los_Angeles",
      anycast: true,
    })).toMatchObject({
      ip: "8.8.8.8",
      type: "IPv4",
      country: "美国",
      countryCode: "US",
      city: "Mountain View",
      latitude: 37.4056,
      longitude: -122.0775,
      asn: "AS15169",
      org: "Example Networks",
      hostname: "dns.example.com",
      networkFlags: ["Anycast"],
      source: { id: "source-a", label: "数据源 A" },
    });
  });

  it("数据源 A：bogon 响应折成 reserved 错误", () => {
    expect(() => _normalize.primary({ ip: "192.168.1.1", bogon: true }))
      .toThrowError(expect.objectContaining({ code: "reserved" }));
  });

  it("数据源 B：success=false 带私有地址提示时也是 reserved", () => {
    expect(() => _normalize.secondary({ success: false, message: "reserved range" }))
      .toThrowError(expect.objectContaining({ code: "reserved" }));
    expect(() => _normalize.secondary({ success: false, message: "invalid key" }))
      .toThrowError(expect.objectContaining({ code: "response" }));
  });

  it("数据源 B：国家按 country_code 本地化", () => {
    expect(_normalize.secondary({
      ip: "8.8.8.8",
      success: true,
      type: "IPv4",
      country: "United States",
      country_code: "US",
      region: "California",
      city: "San Jose",
      latitude: 37.3361663,
      longitude: -121.8905913,
      asn: "AS15169",
      org: "Example Networks",
      isp: "Example Networks",
      timezone: "America/Los_Angeles",
    })).toMatchObject({
      country: "美国",
      city: "San Jose",
      asn: "AS15169",
      isp: "Example Networks",
      source: { id: "source-b", label: "数据源 B" },
    });
  });

  it("数据源 C：嵌套结构折平，风险位翻成网络标记", () => {
    expect(_normalize.tertiary({
      ip: "8.8.8.8",
      isp: { asn: "AS15169", org: "Example Networks", isp: "Example Networks" },
      location: {
        country: "United States",
        country_code: "US",
        city: "Mountain View",
        state: "California",
        zipcode: "94043",
        latitude: 37.443,
        longitude: -122.094,
        timezone: "America/Los_Angeles",
      },
      risk: { is_vpn: false, is_proxy: true, is_tor: false, is_datacenter: true, is_mobile: false },
    })).toMatchObject({
      ip: "8.8.8.8",
      country: "美国",
      region: "California",
      city: "Mountain View",
      postal: "94043",
      asn: "AS15169",
      timezone: "America/Los_Angeles",
      networkFlags: ["代理或 VPN", "数据中心"],
      source: { id: "source-c", label: "数据源 C" },
    });
  });

  it("数据源 C：空壳响应（保留地址）被拒绝，AS0 不当作 ASN", () => {
    expect(() => _normalize.tertiary({})).toThrowError(expect.objectContaining({ code: "response" }));
    expect(_normalize.tertiary({ ip: "192.168.1.1", isp: { asn: "AS0" }, location: {}, risk: {} }))
      .toMatchObject({ asn: "", country: "", city: "" });
  });

  it("三家产出同一套字段名", () => {
    const shape = (data) => Object.keys(data).sort();
    const base = shape(_normalize.primary({ ip: "8.8.8.8", org: "AS15169 Example Networks", loc: "1,2" }));
    expect(shape(_normalize.secondary({ ip: "8.8.8.8", success: true }))).toEqual(base);
    expect(shape(_normalize.tertiary({ ip: "8.8.8.8" }))).toEqual(base);
  });
});
