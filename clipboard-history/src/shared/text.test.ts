import { describe, expect, it } from "vitest";
import type { ClipboardItem } from "./types";
import {
  cleanPreview,
  collapse,
  colorValue,
  groupColor,
  hostFor,
  isColorText,
  kindLabel,
  relativeTime,
  textKind,
  titleFor,
} from "./text";

function item(partial: Partial<ClipboardItem>): ClipboardItem {
  return partial as ClipboardItem;
}

describe("textKind", () => {
  it("识别颜色值", () => {
    expect(textKind("#ff8800")).toBe("color");
    expect(textKind("#fa0")).toBe("color");
    expect(textKind("rgb(10, 20, 30)")).toBe("color");
    expect(textKind("hsla(200, 50%, 40%, .5)")).toBe("color");
  });
  it("识别链接", () => {
    expect(textKind("https://example.com/docs/halo")).toBe("link");
    expect(textKind("http://example.com")).toBe("link");
  });
  it("识别 JSON", () => {
    expect(textKind('{"a":1,"b":[2,3]}')).toBe("json");
    expect(textKind("[1, 2, 3]")).toBe("json");
  });
  it("非法 JSON 不误判", () => {
    expect(textKind("{not json}")).toBe("text");
  });
  it("识别邮箱", () => {
    expect(textKind("user@example.com")).toBe("email");
  });
  it("识别代码（多行 + 关键字）", () => {
    expect(textKind("function foo() {\n  return 1;\n}")).toBe("code");
  });
  it("识别单行代码（声明/调用/箭头/SQL）", () => {
    expect(textKind("const value = compute(a, b)")).toBe("code");
    expect(textKind("const add = (a, b) => a + b")).toBe("code");
    expect(textKind("foo();")).toBe("code");
    expect(textKind("SELECT id, name FROM users WHERE age > 18")).toBe("code");
  });
  it("识别多语言代码", () => {
    expect(textKind("def main():\n    print('hi')")).toBe("code");        // Python
    expect(textKind("fn main() {\n    println!(\"hi\");\n}")).toBe("code"); // Rust
    expect(textKind("from os.path import join")).toBe("code");            // Python import
    expect(textKind('import React from "react"')).toBe("code");          // JS import
    expect(textKind("<div class=\"box\">hi</div>")).toBe("code");        // HTML
    expect(textKind(".btn {\n  color: red;\n}")).toBe("code");           // CSS
  });
  it("带代码标点的缩进多行判为代码；纯缩进列表不误判", () => {
    expect(textKind("config:\n  port = 8080\n  host = localhost")).toBe("code");
    expect(textKind("清单:\n  一号\n  二号")).toBe("multiline");
  });
  it("含 import/from/return 等词的普通句子不误判", () => {
    expect(textKind("I will return with the import documents from work")).toBe("text");
    expect(textKind("Please print the page and bring it to the meeting")).toBe("text");
  });
  it("普通多行归类 multiline", () => {
    expect(textKind("第一行\n第二行")).toBe("multiline");
  });
  it("默认 text", () => {
    expect(textKind("hello world")).toBe("text");
  });
});

describe("isColorText", () => {
  it("命中 hex 与函数式颜色", () => {
    expect(isColorText("#abcdef")).toBe(true);
    expect(isColorText("rgb(1,2,3)")).toBe(true);
    expect(isColorText("nope")).toBe(false);
  });
});

describe("collapse / titleFor", () => {
  it("多行折叠成单行去空白", () => {
    expect(collapse("  a \n\n  b  \n c ")).toBe("a b c");
  });
  it("超长截断加省略号", () => {
    expect(collapse("abcdef", 4)).toBe("abc…");
  });
  it("titleFor 空白回退占位", () => {
    expect(titleFor("   \n  ")).toBe("空白文本");
  });
});

describe("colorValue", () => {
  it("颜色文本返回原值，非颜色返回 null", () => {
    expect(colorValue(item({ text: "#112233" }))).toBe("#112233");
    expect(colorValue(item({ text: "hello" }))).toBeNull();
  });
});

describe("hostFor", () => {
  it("取 host 并去掉 www", () => {
    expect(hostFor(item({ text: "https://www.example.com/a/b" }))).toBe("example.com");
  });
  it("非链接返回空串", () => {
    expect(hostFor(item({ text: "not a url" }))).toBe("");
  });
});

describe("cleanPreview", () => {
  it("代码保留原文（仅 trim），普通文本折行", () => {
    expect(cleanPreview(item({ kind: "code", text: "a\n  b" }), 100)).toBe("a\n  b");
    expect(cleanPreview(item({ kind: "text", text: "a\n  b" }), 100)).toBe("a b");
  });
  it("超长截断", () => {
    expect(cleanPreview(item({ kind: "text", text: "abcdef" }), 4)).toBe("abc…");
  });
});

describe("relativeTime", () => {
  it("非法/未来时间回退『刚刚』", () => {
    expect(relativeTime("not-a-date")).toBe("刚刚");
    expect(relativeTime(new Date(Date.now() + 10000).toISOString())).toBe("刚刚");
  });
  it("分钟/小时前", () => {
    expect(relativeTime(new Date(Date.now() - 5 * 60_000).toISOString())).toBe("5 分钟前");
    expect(relativeTime(new Date(Date.now() - 3 * 3600_000).toISOString())).toBe("3 小时前");
  });
});

describe("kindLabel", () => {
  it("已知类型映射，未知回退文本", () => {
    expect(kindLabel("image")).toBe("图片");
    expect(kindLabel("unknown")).toBe("文本");
  });
});

describe("groupColor", () => {
  it("同 id 稳定取色、落在调色板内", () => {
    const palette = ["#a", "#b", "#c"] as const;
    expect(groupColor("board-1", palette)).toBe(groupColor("board-1", palette));
    expect(palette).toContain(groupColor("board-1", palette));
  });
});
