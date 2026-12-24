// 打包本仓库与 halo 仓库的官方插件，并生成插件中心「浏览」页读取的 catalog.json。
// 用法：node scripts/package.mjs <版本标签> <Halo 可执行文件> <输出目录>
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sourceHash, versionProblem } from "./versions.mjs";

const [tag, haloBinary, outputArg] = process.argv.slice(2);
if (!tag || !haloBinary || !outputArg) {
  console.error("用法：node scripts/package.mjs <版本标签> <Halo 可执行文件> <输出目录>");
  process.exit(2);
}

const root = resolve(import.meta.dirname, "..");
const output = resolve(outputArg);
const releaseURL = `https://github.com/imhuso/halo-plugins/releases/download/${tag}`;
const sources = [
  { directory: root, homepage: "https://github.com/imhuso/halo-plugins/tree/main" },
  {
    directory: join(root, ".halo/plugins/official"),
    homepage: "https://github.com/imhuso/halo/tree/main/plugins/official",
  },
];
// 仅供插件开发者参考，不面向普通用户
const examples = new Set(["web-hello"]);

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

const candidates = sources.flatMap((source) =>
  readdirSync(source.directory).sort().flatMap((folder) => {
    const directory = join(source.directory, folder);
    if (examples.has(folder) || !existsSync(join(directory, "plugin.json"))) return [];
    return [{
      folder,
      directory,
      homepage: `${source.homepage}/${folder}`,
      manifest: JSON.parse(readFileSync(join(directory, "plugin.json"), "utf8")),
      hash: sourceHash(directory),
    }];
  }),
);

// 打包前先核对全部插件，一次列出所有问题
const published = new Map((await publishedPlugins()).map((plugin) => [plugin.name, plugin]));
const problems = candidates.flatMap(({ folder, manifest, hash }) => {
  const problem = versionProblem(manifest, hash, published.get(manifest.name));
  return problem ? [`${folder}: ${problem}`] : [];
});
if (problems.length > 0) {
  console.error(`不能发布：\n${problems.join("\n")}`);
  process.exit(1);
}

const plugins = [];
for (const { directory, homepage, manifest, hash } of candidates) {
  if (existsSync(join(directory, "package-lock.json"))) {
    execFileSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: directory, stdio: "inherit" });
  }
  const file = `${manifest.name}-${manifest.version}.halo`;
  execFileSync(resolve(haloBinary), ["plugin", "pack", directory, "-o", join(output, file)], { stdio: "inherit" });

  const data = readFileSync(join(output, file));
  plugins.push({
    name: manifest.name,
    displayName: manifest.displayName ?? manifest.name,
    version: manifest.version,
    description: manifest.description ?? "",
    command: manifest.command,
    permissions: manifest.permissions ?? [],
    homepage,
    minHaloVersion: manifest.minHaloVersion,
    sourceHash: hash,
    package: {
      url: `${releaseURL}/${file}`,
      size: data.length,
      sha256: createHash("sha256").update(data).digest("hex"),
    },
  });
}

writeFileSync(join(output, "catalog.json"), `${JSON.stringify({ formatVersion: 1, plugins }, null, 2)}\n`);
console.log(`已打包 ${plugins.length} 个插件：${output}`);

async function publishedPlugins() {
  const response = await fetch("https://github.com/imhuso/halo-plugins/releases/latest/download/catalog.json");
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`读取已发布的插件目录失败：HTTP ${response.status}`);
  return (await response.json()).plugins;
}
