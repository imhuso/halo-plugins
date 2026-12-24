import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "src/view",
  base: "./",
  plugins: [react()],
  build: {
    outDir: "../../dist",
    // 关键：不清空 dist。dist/backend.cjs 由 esbuild(build:backend) 产出，
    // 若 vite 清空 dist 会把后端删掉 → 插件进程 MODULE_NOT_FOUND 崩溃。
    // 完整 build 走 `npm run clean` 先清再构建，保证 dist 干净；单跑 build:view 也不会误删后端。
    emptyOutDir: false,
    rollupOptions: {
      output: {
        // 入口也带内容 hash：WKWebView 按 URL 缓存子资源，固定名 main.js 会被永久缓存导致
        // 改了 JS 也加载旧版（index.html 每次新读、引用新 hash 才能真正刷新）。
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
