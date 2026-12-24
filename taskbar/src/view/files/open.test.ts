import { describe, expect, it, vi } from "vitest";
import type { HaloWeb } from "../../../../.halo/app/sdk/web/halo";
import { openFileLocation } from "./open";

function setup() {
  const open = vi.fn(async () => ({ok:true}));
  const reveal = vi.fn(async () => ({ok:true}));
  return {open, reveal, halo:{open, fs:{reveal}} as unknown as HaloWeb};
}
describe("文件管理器配置", () => {
  it("留空时目录使用默认应用", async () => {
    const h=setup(); await openFileLocation(h.halo,"/tmp/folder",true);
    expect(h.open).toHaveBeenCalledWith({target:"/tmp/folder"});
  });
  it("目录传入配置的应用", async () => {
    const h=setup(); await openFileLocation(h.halo,"/tmp/folder",true,"com.example.FileManager");
    expect(h.open).toHaveBeenCalledWith({target:"/tmp/folder",app:"com.example.FileManager"});
  });
  it("普通文件保持默认应用", async () => {
    const h=setup(); await openFileLocation(h.halo,"/tmp/file.txt",false,"com.example.FileManager");
    expect(h.open).toHaveBeenCalledWith({target:"/tmp/file.txt"});
  });
  it("默认 reveal 保留 Finder 选中行为", async () => {
    const h=setup(); await openFileLocation(h.halo,"/tmp/file.txt",false,"",true);
    expect(h.reveal).toHaveBeenCalledWith({path:"/tmp/file.txt"}); expect(h.open).not.toHaveBeenCalled();
  });
  it("自定义 reveal 打开父目录，根路径仍有效", async () => {
    const h=setup(); await openFileLocation(h.halo,"/tmp/folder/",true,"custom.app",true);
    expect(h.open).toHaveBeenLastCalledWith({target:"/tmp",app:"custom.app"});
    await openFileLocation(h.halo,"/",true,"custom.app",true);
    expect(h.open).toHaveBeenLastCalledWith({target:"/",app:"custom.app"});
  });
});
