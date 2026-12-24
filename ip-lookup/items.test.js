import { describe, expect, it } from "vitest";
import {
  fullLookupItems,
  localItems,
  lookupFailureItems,
  reservedItems,
} from "./items.js";

const sample = {
  ip: "8.8.8.8",
  type: "IPv4",
  country: "美国",
  region: "California",
  city: "Mountain View",
  postal: "94043",
  latitude: 37.4056,
  longitude: -122.0775,
  asn: "AS15169",
  org: "Example Networks",
  isp: "",
  hostname: "dns.example.com",
  domain: "",
  network: "",
  timezone: "America/Los_Angeles",
  networkFlags: ["Anycast"],
  source: { id: "source-a", label: "数据源 A" },
};

describe("fullLookupItems", () => {
  it("首条是可复制的地址本身，随后是位置/归属/时区/地图", () => {
    const items = fullLookupItems(sample);
    expect(items[0]).toMatchObject({ title: "8.8.8.8", kind: "copy", action: { type: "copy", value: "8.8.8.8" } });
    expect(items.map((item) => item.kind)).toEqual(["copy", "copy", "copy", "copy", "navigation", "action"]);
    expect(items.at(-2).action.value).toContain("google.com/maps");
  });

  it("交叉核对条目引用已声明的能力并带上当前数据源", () => {
    const compare = fullLookupItems(sample).at(-1);
    expect(compare.action).toEqual({
      type: "capability",
      value: "actions.compare-source",
      params: { ip: "8.8.8.8", currentSource: "source-a" },
    });
  });

  it("核对完成后不再给二次核对入口，只留只读来源说明", () => {
    const items = fullLookupItems(sample, { allowCompare: false, compared: true });
    expect(items.some((item) => item.action && item.action.type === "capability")).toBe(false);
    expect(items.at(-1)).toMatchObject({ title: "交叉核对结果", kind: "info" });
  });

  it("划词场景首条标成 preview，自身 IP 标出当前公网", () => {
    expect(fullLookupItems(sample, { preview: true })[0].kind).toBe("preview");
    expect(fullLookupItems(sample, { own: true })[0].subtitle).toContain("当前公网 IPv4");
  });

  it("字段缺失时不产出空条目", () => {
    const items = fullLookupItems({ ip: "8.8.8.8", source: { id: "source-a", label: "数据源 A" } });
    expect(items.map((item) => item.kind)).toEqual(["copy", "action"]);
    expect(items.every((item) => item.title)).toBe(true);
  });

  it("坐标不完整就不给地图入口", () => {
    const items = fullLookupItems({ ...sample, latitude: null });
    expect(items.some((item) => item.kind === "navigation")).toBe(false);
  });

  it("重复的归属字段只出现一次", () => {
    const items = fullLookupItems({ ...sample, isp: "Example Networks" });
    expect(items[2].subtitle).toBe("AS15169 · Example Networks · dns.example.com · Anycast");
  });
});

describe("保留网段", () => {
  it("给出确定结论而不是故障文案", () => {
    const items = reservedItems("192.168.1.1");
    expect(items[0]).toMatchObject({ title: "192.168.1.1", subtitle: "私有地址 · IPv4", kind: "copy" });
    expect(items[1].kind).toBe("info");
    expect(items[1].subtitle).toContain("未向查询服务发送");
  });

  it("失败渲染遇到 reserved 走同一条路径", () => {
    const error = Object.assign(new Error("私有地址没有公网归属信息"), { code: "reserved" });
    expect(lookupFailureItems(error, "10.0.0.1")).toEqual(reservedItems("10.0.0.1"));
  });
});

describe("失败与空态", () => {
  it("服务不可用时保留地址本身可复制，并给出提示", () => {
    const items = lookupFailureItems(new Error("查询超时"), "8.8.8.8");
    expect(items[0]).toMatchObject({ title: "8.8.8.8", kind: "copy" });
    expect(items[1]).toMatchObject({ title: "查询超时", kind: "hint" });
  });

  it("没有局域网地址时给引导而不是空列表", () => {
    expect(localItems([])).toEqual([expect.objectContaining({ kind: "hint" })]);
  });

  it("局域网条目标出协议版本与接口名", () => {
    expect(localItems([{ address: "192.168.1.20", version: 4, name: "en0" }])[0])
      .toMatchObject({ title: "192.168.1.20", subtitle: "局域网 IPv4 · en0", kind: "copy" });
  });
});
