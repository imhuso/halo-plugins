// 引入 Web SDK 的全局声明（window.halo / window.haloEdgeBar）。
// 后端 `import halo from "halo"` 走 tsconfig paths 指向进程 SDK（app/sdk/node/halo）。
import type {} from "../../.halo/app/sdk/web/halo";
