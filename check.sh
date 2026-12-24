#!/bin/bash
# 运行各插件已有的检查脚本；全部跑完再汇总失败项。
set -uo pipefail
cd "$(dirname "$0")"
[ -d .halo/app/sdk ] || { echo "缺少 .halo，请先运行 make setup" >&2; exit 1; }
failures=()

run() {
  local label=$1
  shift
  echo "==> $label"
  "$@" || failures+=("$label")
}

for manifest in */package.json; do
  plugin=$(dirname "$manifest")
  if [ -f "$plugin/package-lock.json" ]; then
    run "$plugin: npm ci" npm --prefix "$plugin" ci --no-audit --no-fund
  fi
  for script in typecheck lint check test build; do
    if node -e 'process.exit(require(process.argv[1]).scripts?.[process.argv[2]] ? 0 : 1)' "$PWD/$manifest" "$script"; then
      run "$plugin: $script" npm --prefix "$plugin" run "$script"
    fi
  done
done

run "协议测试" node --test */tests/*.test.cjs

if [ ${#failures[@]} -gt 0 ]; then
  printf '失败：%s\n' "${failures[@]}" >&2
  exit 1
fi
echo "插件检查全部通过"
