# halo-plugins

[![CI](https://github.com/imhuso/halo-plugins/actions/workflows/ci.yml/badge.svg)](https://github.com/imhuso/halo-plugins/actions/workflows/ci.yml)

[Halo](https://github.com/imhuso/halo) 的官方插件集合，每个子目录一个插件。Halo 主仓库另有几个模板插件和宿主能力的配套插件。

| 插件 | 目录 | 用途 | 运行环境 |
|---|---|---|---|
| 剪贴板 | `clipboard-history` | 剪贴板历史：搜索、收藏、回车粘贴 | Node.js |
| 任务栏 | `taskbar` | 窗口分组、固定应用、文件夹堆栈与中转站 | Node.js |
| 截图工作台 | `screen-studio` | 截图、录屏、标注、贴图与网页长截图 | Node.js |
| 翻译 | `translate` | 多引擎翻译，支持全局热键与独立窗口 | Node.js |
| 二维码 | `qr-code` | 离线生成二维码，识别图片中的二维码 | 无（打包时需要 Swift 工具链） |
| 开发工具 | `dev-tools` | JSON、JWT、Base64、时间戳、哈希等，离线可用 | 无 |
| IP 查询 | `ip-lookup` | 查询 IP 的位置、ASN 与网络归属 | Node.js |
| 模拟器相册 | `sim-media` | 把图片、视频导入已启动的 iOS 模拟器 | Python 3 |
| 保持唤醒 | `keep-awake` | 快速切换防休眠 | Node.js |
| 护眼提示 | `eye-care` | 定时提醒休息，全屏倒计时 | Ruby |
| 专注调暗 | `focus-dimmer` | 调暗背景窗口，突出当前窗口 | Node.js |
| 按键显示 | `key-display` | 在屏幕上显示按键 | Ruby |

剪贴板的翻译功能需要另外安装翻译插件。

## 安装

在 Halo 中搜索「插件」打开插件中心，在「浏览」页点「安装」。

<img src="docs/images/plugin-browse.png" width="720" alt="插件中心的「浏览」页">

也可以从 [Releases](https://github.com/imhuso/halo-plugins/releases/latest) 下载 `.halo` 文件拖进搜索面板，或从源码打包：

```sh
cd clipboard-history && npm ci && cd -   # 没有 package-lock.json 的插件跳过这一步
/Applications/Halo.app/Contents/MacOS/Halo plugin pack clipboard-history -o clipboard-history.halo
```

## 开发

类型声明、协议测试和部分检查使用 Halo 仓库里的 SDK。把两个仓库克隆到同一目录：

```sh
git clone https://github.com/imhuso/halo.git
git clone https://github.com/imhuso/halo-plugins.git
cd halo-plugins
make setup   # 把 ../halo 链接为 .halo；其它位置用 make setup HALO_DIR=<路径>
make check   # 需要 Node.js 22 与 Swift 工具链
```

在 Halo 的开发者中心添加单个插件目录即可直接加载源码。`clipboard-history` 与 `taskbar` 的 `dist/` 需要入库，修改源码后请一并提交构建结果。

发布：改动过的插件先提高 `plugin.json` 的 `version`，内容变了但版本没变时 CI 会拒绝发布；用到新版 Halo 的能力时，同时声明 `minHaloVersion`。再推送 `vX.Y.Z` 标签，CI 会打包两个仓库的官方插件并更新「浏览」页的目录。

插件协议与 SDK 见 [Halo 文档](https://github.com/imhuso/halo/tree/main/docs)，提交规范见 [贡献指南](https://github.com/imhuso/halo/blob/main/CONTRIBUTING.md)。

## 许可证

[MIT](LICENSE)
