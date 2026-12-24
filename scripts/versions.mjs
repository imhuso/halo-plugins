// 发布前核对版本号：插件内容变了但版本没提高时，已安装的用户收不到更新。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const versionPattern = /^\d+\.\d+\.\d+$/;
// 不影响插件运行的文件，改动它们不要求提高版本
const ignored = /(^|\/)(README\.md|\.gitignore|package-lock\.json|tests?|harness|__tests__)(\/|$)|\.test\.[cm]?[jt]sx?$|(^|\/)(vitest|eslint)\.config\.\w+$/;

/** 按已提交的源文件计算，避免重新编译产生的差异被误判为内容变化。 */
export function sourceHash(directory) {
  const files = execFileSync("git", ["-C", directory, "ls-files", "-s"], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line && !ignored.test(line.split("\t")[1]));
  return createHash("sha256").update(files.join("\n")).digest("hex");
}

export function compareVersions(a, b) {
  const [left, right] = [a, b].map((version) => version.split(".").map(Number));
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** 返回不能发布的原因；previous 为上次发布的目录项，首次发布时为空。 */
export function versionProblem(manifest, hash, previous) {
  if (!versionPattern.test(manifest.version ?? "")) return "version 必须是 x.y.z";
  if (manifest.minHaloVersion !== undefined && !versionPattern.test(manifest.minHaloVersion)) {
    return "minHaloVersion 必须是 x.y.z";
  }
  if (!previous) return null;
  const order = compareVersions(manifest.version, previous.version);
  if (order < 0) return `版本 ${manifest.version} 低于已发布的 ${previous.version}`;
  if (order === 0 && previous.sourceHash && previous.sourceHash !== hash) {
    return `内容已改动，但版本仍是 ${manifest.version}，请提高 plugin.json 的 version`;
  }
  return null;
}
