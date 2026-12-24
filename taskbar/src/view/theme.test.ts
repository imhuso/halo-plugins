// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const host = readFileSync("../.halo/app/Sources/HaloCore/Plugin/Web/WebPluginHost.swift", "utf8");
const css = readFileSync("src/view/styles.css", "utf8");
const source = host.match(/return "(\(function\(\)\{var r=document.documentElement;.*)"/ )![1]!;
function inject(scheme: "dark" | "light", surface: string): void {
  const assignments = `s.setProperty('--halo-scheme','${scheme}');s.setProperty('--halo-bg','${surface}');`;
  const script = source.split("\\(assignments)").join(assignments).split("\\(scheme)").join(scheme);
  window.eval(script);
}
describe("host supplied theme contract", () => {
  it("honors explicit dark then light and refreshes palette without remount", () => {
    const root = document.documentElement;
    inject("dark", "#102030");
    expect(root.dataset.haloScheme).toBe("dark");
    expect(root.classList.contains("halo-dark")).toBe(true);
    expect(root.style.colorScheme).toBe("dark");
    inject("light", "#e1f2e3");
    expect(root.classList.contains("halo-dark")).toBe(false);
    expect(root.classList.contains("halo-light")).toBe(true);
    expect(root.style.colorScheme).toBe("light");
    expect(root.style.getPropertyValue("--halo-bg")).toBe("#e1f2e3");
    inject("light", "#ffeedd");
    expect(root.style.getPropertyValue("--halo-bg")).toBe("#ffeedd");
  });
  it("maps bar, popup and tip to host tokens with no local light palette", () => {
    for (const token of ["--label", "--menu-text", "--tip-text"]) expect(css).toContain(`${token}: var(--halo-text)`);
    expect(css).toContain("--divider: var(--halo-line)");
    expect(css).not.toContain("--menu-text: #");
    expect(css).toContain("--menu-hi: var(--halo-accent)");
    expect(css).not.toMatch(/#0a84ff|#0055b8/i);
    expect(host).toContain('dispatch(event: "theme.change", payload: HaloTheme.webVariables())');
  });
});
