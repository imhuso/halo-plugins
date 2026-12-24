import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

// 首帧前定好主题类与卡片尺寸估算，避免渲染后再切主题/跳尺寸造成"打开时闪烁"。
(() => {
  const root = document.documentElement;
  const light = getComputedStyle(root).getPropertyValue("--halo-scheme").trim() === "light";
  root.classList.toggle("scheme-light", light);
  // 估算正方形边长 = 视口高 - 表头(48) - 上下内边距(16*2)；effect 里再按实测精修
  const side = Math.max(140, Math.min(480, window.innerHeight - 48 - 32));
  root.style.setProperty("--card-size", `${side}px`);
})();

createRoot(document.getElementById("app") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

