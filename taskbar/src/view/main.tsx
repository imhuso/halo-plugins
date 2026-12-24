import { createRoot } from "react-dom/client";
import { App } from "./App";
// 构建标识：入口文件名带内容哈希，启动即记一行，部署后据此核对运行的确实是最新构建（不是旧的安装版或缓存）。
if (typeof window.halo?.log === "function") window.halo.log(`[taskbar.build] asset=${import.meta.url.split("/").pop()}`, "info");
createRoot(document.getElementById("app")!).render(<App />);
