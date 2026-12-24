import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeIP } from "./address.js";

const manifest = JSON.parse(readFileSync(new URL("./plugin.json", import.meta.url), "utf8"));
const patterns = [
  ["providers.query", manifest.capabilities.providers[0].match],
  ["selectionActions.selection", manifest.capabilities.selectionActions[0].match],
];

// match 是超级面板的预筛，命中即"认领"这类内容并抑制翻译等泛接文本的插件
// （PluginManager 的内容专属匹配独占）。过宽的正则会把别的插件挤掉，必须钉死。
describe.each(patterns)("%s 的 match", (_name, pattern) => {
  const regex = new RegExp(pattern);

  it("命中各种合法写法", () => {
    for (const text of [
      "8.8.8.8", " 8.8.8.8 ", "8.8.8.8:53", "192.168.1.1",
      "::1", "::", "2001:db8::1", "fe80::1",
      "2001:4860:4860:0:0:0:0:8888", "2001:4860:4860::8888",
      "[2001:db8::1]", "[2001:db8::1]:443", "::ffff:192.168.1.1",
    ]) {
      expect(regex.test(text), text).toBe(true);
    }
  });

  it("不认领时间戳、MAC 地址等常见文本", () => {
    for (const text of [
      "12:30", "10:00:00", "23:59:59", "00:1A:2B:3C:4D:5E", "ab:cd",
      "std::vector", "8.8.8.8.8", "hello", "1.2", "key: value",
    ]) {
      expect(regex.test(text), text).toBe(false);
    }
  });

  it("预筛放行的内容仍由 normalizeIP 严格裁决", () => {
    // 预筛宽松无妨，但凡放行的非法写法都必须在解析层被拒。
    for (const text of ["999.999.999.999", "::::", "1::2::3"]) {
      if (regex.test(text)) expect(normalizeIP(text), text).toBe("");
    }
  });
});

describe("capabilities 声明", () => {
  it("与 main.js 里注册的 handler 一一对应", () => {
    const source = readFileSync(new URL("./main.js", import.meta.url), "utf8");
    for (const action of manifest.capabilities.actions) {
      expect(source).toContain(`halo.command("${action.handler}"`);
    }
    expect(manifest.capabilities.providers[0].handler).toBe("query");
    expect(manifest.capabilities.selectionActions[0].handler).toBe("selection");
  });

  it("声明了网络权限", () => {
    expect(manifest.permissions).toContain("network");
  });
});
