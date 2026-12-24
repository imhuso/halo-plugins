#!/usr/bin/env python3
# 模拟器相册导入：粘贴图片或输入文件路径 → xcrun simctl addmedia booted。
import json
import os
import shutil
import subprocess
import sys
import tempfile

MEDIA_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".heic", ".heif", ".webp", ".bmp", ".tiff",
    ".mov", ".mp4", ".m4v", ".avi",
}


def respond(rid, result):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": rid, "result": result}) + "\n")
    sys.stdout.flush()


def hint(text):
    return {"title": text, "kind": "hint"}


def booted_udid():
    try:
        out = subprocess.run(
            ["xcrun", "simctl", "list", "devices", "-j"],
            capture_output=True, text=True, timeout=10,
        ).stdout
        for devices in json.loads(out).get("devices", {}).values():
            for d in devices:
                if d.get("state") == "Booted":
                    return d.get("name", "Booted")
    except Exception:
        pass
    return None


def addmedia(path):
    r = subprocess.run(
        ["xcrun", "simctl", "addmedia", "booted", path],
        capture_output=True, text=True, timeout=30,
    )
    return r.returncode == 0, (r.stderr or r.stdout).strip()


def persist_snapshot(src):
    # 宿主给的 image.path 是临时快照，查询结束即清理；addmedia 是同步调用，
    # 但保险起见仍复制到插件私有目录再导入。
    dst_dir = os.path.expanduser("~/.halo/storage/com.imhuso.halo.sim-media/inbox")
    os.makedirs(dst_dir, exist_ok=True)
    fd, dst = tempfile.mkstemp(dir=dst_dir, suffix=os.path.splitext(src)[1] or ".png")
    os.close(fd)
    shutil.copyfile(src, dst)
    return dst


def do_import(path):
    name = os.path.basename(path)
    if not booted_udid():
        return {"toast": {"style": "error", "message": "没有已启动的模拟器，先在 Device Hub 里启动一台"}}
    ok, err = addmedia(path)
    if ok:
        return {"toast": {"style": "success", "message": f"已导入模拟器相册：{name}"}}
    return {"toast": {"style": "error", "message": f"导入失败：{err or '未知错误'}"}}


def query(rid, params):
    image = params.get("image")
    if image and image.get("path"):
        path = persist_snapshot(image["path"])
        respond(rid, {"items": [{
            "title": f"导入模拟器相册（{image.get('width', '?')}×{image.get('height', '?')}）",
            "subtitle": path,
            "action": {"type": "capability", "value": "actions.import", "params": {"path": path}},
        }]})
        return
    text = (params.get("text") or "").strip()
    if not text:
        dev = booted_udid()
        sub = f"当前模拟器：{dev}" if dev else "当前没有已启动的模拟器"
        respond(rid, {"items": [hint(f"粘贴图片，或输入图片/视频路径导入相册\n{sub}")]})
        return

    path = os.path.expanduser(text.strip("'\""))
    if not os.path.isfile(path):
        respond(rid, {"items": [hint(f"文件不存在：{path}")]})
        return
    if os.path.splitext(path)[1].lower() not in MEDIA_EXTS:
        respond(rid, {"items": [hint(f"不是可导入的媒体类型：{os.path.basename(path)}")]})
        return
    respond(rid, {"items": [{
        "title": f"导入模拟器相册：{os.path.basename(path)}",
        "subtitle": path,
        "action": {"type": "capability", "value": "actions.import", "params": {"path": path}},
    }]})


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        rid = req.get("id")
        method = req.get("method")
        params = req.get("params") or {}
        if rid is None or method is None:
            continue
        try:
            if method == "query":
                query(rid, params)
            elif method == "import":
                respond(rid, do_import(params.get("path") or ""))
            else:
                respond(rid, {"items": []})
        except Exception as e:  # noqa: BLE001
            respond(rid, {"toast": {"style": "error", "message": str(e)}})


if __name__ == "__main__":
    main()
