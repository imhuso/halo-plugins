# 开发工具（dev-tools）

常用开发者工具合集，**纯前端、零依赖、离线可用**的 Web 视图插件。关键词 `dev` / `gj` / `tools` 唤起。

## 工具一览

| 工具 | 能力 |
| --- | --- |
| 🧠 自动识别 | 按内容自动判别（JSON / JWT / Base64 / 时间戳 / 颜色 / URL / 进制）并路由 |
| {} JSON | 美化 / 压缩 / 排序键 / 校验（报错带行列），语法高亮 |
| 🔑 JWT | 解码 Header 与 Payload，`exp/iat/nbf` 转人类时间 + 过期状态（不验签） |
| ⇄ Base64 | 文本 ↔ Base64，UTF-8 安全 + URL 安全变体，自动尝试两向 |
| % URL | encode / decode + 查询参数拆表 |
| ⏱ 时间戳 | Unix 秒/毫秒 ↔ ISO / 本地 / UTC + 相对时间，「用现在」 |
| # 哈希 | MD5 / SHA-1 / SHA-256 / SHA-512（纯 JS 实现，已对标准向量校验） |
| ⚄ UUID | UUID v4（单/批）+ 随机 Hex + 强密码 |
| 01 进制 | 十 / 十六 / 二 / 八 进制 + 字符（BigInt，支持大数） |
| 🎨 颜色 | hex ↔ rgb ↔ hsl 互转 + 实时色块预览 |
| Aa 命名 | camelCase / PascalCase / snake_case / kebab / CONSTANT / Title… |
| \u 转义 | Unicode / JSON 字符串 / HTML 实体 转义与反转义 |
| 📅 Cron | 5 段表达式 → 中文人话 + 逐字段说明 |

## 输入方式

面板模式下键盘焦点恒在原生搜索框，所以：

- **在 Halo 搜索框输入/粘贴** → 网页经 `halo.searchBar.onChange` 实时收到并联动。
- **点「粘贴」按钮** → 读剪贴板（多行内容兜底，如整段 JSON）。
- 所有输出**点击即复制**。

## 结构

```
dev-tools/
├── plugin.json   # mode:"view"，keywords，clipboard 权限
├── index.html    # 入口（无构建步骤）
├── style.css     # 跟随宿主 --halo-* 主题
├── app.js        # 工具注册表 + 各渲染逻辑 + 搜索框联动
└── hash.js       # 纯 JS MD5/SHA 实现
```

纯手写静态资源，无 `node_modules`、无打包。改完 `make dev` 即生效。
