import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 截图 harness 专用构建：把真实视图 + 假桥接打成自包含静态站点。
export default defineConfig({
  root: __dirname,
  base: "./",
  plugins: [react()],
  build: {
    outDir: `${__dirname}/build`,
    emptyOutDir: true,
  },
});
