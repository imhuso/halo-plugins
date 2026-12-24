import { describe, expect, it } from "vitest";
import { classify, localAddresses, normalizeIP } from "./address.js";

describe("normalizeIP", () => {
  it("接受裸地址并去掉首尾空白", () => {
    expect(normalizeIP(" 8.8.8.8 ")).toBe("8.8.8.8");
    expect(normalizeIP("2001:4860:4860::8888")).toBe("2001:4860:4860::8888");
    expect(normalizeIP("::1")).toBe("::1");
  });

  it("容忍复制来的端口后缀", () => {
    expect(normalizeIP("8.8.8.8:53")).toBe("8.8.8.8");
    expect(normalizeIP("[2001:db8::1]:443")).toBe("2001:db8::1");
    expect(normalizeIP("[2001:db8::1]")).toBe("2001:db8::1");
    // 端口只是被丢弃的后缀，取值范围不参与地址判断
    expect(normalizeIP("8.8.8.8:99999")).toBe("8.8.8.8");
  });

  it("方括号只用于 IPv6", () => {
    expect(normalizeIP("[8.8.8.8]")).toBe("");
  });

  it("拒绝非地址文本", () => {
    for (const input of ["", null, undefined, "1.2.3", "999.999.999.999", "8.8.8.8.8",
      "12:30", "10:00:00", "00:1A:2B:3C:4D:5E", "not-an-ip"]) {
      expect(normalizeIP(input)).toBe("");
    }
  });
});

describe("classify", () => {
  it("公网地址不带保留标记", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "172.32.0.1", "2001:4860:4860::8888"]) {
      expect(classify(ip)).toMatchObject({ reserved: false, label: "" });
    }
  });

  it("识别 IPv4 保留网段", () => {
    const cases = {
      "0.0.0.0": "未指定地址",
      "10.0.0.1": "私有地址",
      "172.16.0.1": "私有地址",
      "172.31.255.254": "私有地址",
      "192.168.1.1": "私有地址",
      "100.64.0.1": "运营商级 NAT",
      "127.0.0.1": "本机回环地址",
      "169.254.1.1": "链路本地地址",
      "198.18.3.72": "网络测试地址",
      "192.0.2.1": "文档示例地址",
      "224.0.0.1": "组播地址",
      "255.255.255.255": "广播地址",
    };
    for (const [ip, label] of Object.entries(cases)) {
      expect(classify(ip), ip).toMatchObject({ reserved: true, label });
    }
  });

  it("识别 IPv6 保留网段", () => {
    const cases = {
      "::": "未指定地址",
      "::1": "本机回环地址",
      "fc00::1": "唯一本地地址",
      "fd12:3456::1": "唯一本地地址",
      "fe80::1": "链路本地地址",
      "ff02::1": "组播地址",
      "2001:db8::1": "文档示例地址",
    };
    for (const [ip, label] of Object.entries(cases)) {
      expect(classify(ip), ip).toMatchObject({ reserved: true, label });
    }
  });

  it("IPv4 映射地址按承载的 IPv4 定性", () => {
    expect(classify("::ffff:192.168.1.1")).toMatchObject({ reserved: true, label: "私有地址", version: 6 });
    expect(classify("::ffff:8.8.8.8")).toMatchObject({ reserved: false, version: 6 });
  });

  it("非地址返回零版本", () => {
    expect(classify("hello")).toEqual({ reserved: false, label: "", version: 0 });
  });
});

describe("localAddresses", () => {
  const interfaces = {
    lo0: [{ address: "127.0.0.1", internal: true }],
    awdl0: [{ address: "fe80::1c9d:2ff:fe4f:1", internal: false }],
    en0: [
      { address: "192.168.1.20", internal: false },
      { address: "fd00::abcd", internal: false },
      { address: "169.254.10.1", internal: false },
    ],
    utun3: [{ address: "10.8.0.2", internal: false }],
  };

  it("剔除回环、噪声接口与链路本地地址", () => {
    const found = localAddresses(interfaces).map((entry) => entry.address);
    expect(found).not.toContain("127.0.0.1");
    expect(found).not.toContain("169.254.10.1");
    expect(found.some((address) => address.startsWith("fe80"))).toBe(false);
  });

  it("en* 优先，同接口内 IPv4 在前", () => {
    expect(localAddresses(interfaces).map((entry) => entry.address))
      .toEqual(["192.168.1.20", "fd00::abcd", "10.8.0.2"]);
  });

  it("按 limit 截断并去重", () => {
    expect(localAddresses(interfaces, 1)).toHaveLength(1);
    expect(localAddresses({ en0: [{ address: "192.168.1.20" }, { address: "192.168.1.20" }] }))
      .toHaveLength(1);
  });

  it("空输入不抛错", () => {
    expect(localAddresses(undefined)).toEqual([]);
    expect(localAddresses({})).toEqual([]);
  });
});
