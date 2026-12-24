# 模拟器相册

把图片或视频导入当前已启动的 iOS 模拟器相册，等价于 `xcrun simctl addmedia booted`。

## 使用

- 输入 `sim`、`simimg` 或 `模拟器`，再粘贴图片，或输入图片、视频的文件路径。
- 回车执行导入。没有已启动的模拟器时会提示先启动一台。

支持 PNG、JPEG、GIF、HEIC、WebP、BMP、TIFF 图片和 MOV、MP4、M4V、AVI 视频。

需要 Python 3 和带 iOS 模拟器的 Apple 开发工具。粘贴的图片会复制到 `~/.halo/storage/com.imhuso.halo.sim-media/inbox/`，插件不会自动清理。
