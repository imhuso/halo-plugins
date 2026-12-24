import { defineConfig } from "vitest/config";

// 前端纯逻辑/组件测试：jsdom 提供 document（titleColor 依赖 scheme class）。
// 后端(src/backend)依赖宿主注入的 halo 模块，不在此跑——其纯函数若要测，应抽到 src/shared 再覆盖。
export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
