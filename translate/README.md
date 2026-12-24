# 翻译

多引擎翻译插件，支持关键词翻译、选区翻译和独立窗口翻译。

只接入免费、免登录、速度快的网页翻译：通用翻译、交互翻译、短句翻译。不提供按量付费的 AI 翻译。实际请求的服务地址见 `adapters/`。

## 使用

- 输入 `fy hello`、`翻译 hello`、`tr hello` 或 `trans hello` 获取翻译结果。
- 搜索命令可打开翻译窗口；全局热键可把选中文本送入独立窗口。
- 超级面板选中文本时会出现翻译动作。
- 可在插件中心配置目标语言、副语言、首选引擎、各引擎开关和划词热键。

## 能力

- 命令：`commands.open`
- Web 视图：`views.main`
- 动作：`actions.translate`、`actions.open-selection`
- 搜索来源：`providers.query`
- 选区动作：`selectionActions.selection`
- 权限：剪贴板、全局热键、呼出面板
