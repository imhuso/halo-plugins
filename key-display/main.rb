#!/usr/bin/env ruby
# encoding: UTF-8
# Halo 按键显示插件：在屏幕角落短暂显示当前输入的键。
#
# 协议样板（帧/id 配对/读循环/方向分流）全交给内置 SDK：require "halo" 即得，详见 docs/plugin-sdk.md。
# 出站用 halo.keystroke.* / halo.keyDisplay.* / halo.status.set（同步返回宿主结果）；
# 入站用 on_configure / on_query / command / on_keystroke 钩子。
# 边界：宿主只提供中性能力（订阅按键、显示浮层、上报状态栏），显示格式/词表/默认配置都在插件侧。
require "halo"

DEFAULT_CONFIG = {
  "autoStart" => true,
  "position" => "bottom-left",
  "screen" => "main",
  "margin" => 28,
  "duration" => 1.35,
  "fontSize" => 28,
  "maxWidth" => 560,
  "showModifierOnly" => false,
  "showRepeats" => false,
  "textColor" => "#FFFFFF",
  "backgroundColor" => "#111111CC"
}.freeze

POSITION_LABELS = {
  "bottom-left" => "左下角",
  "bottom-right" => "右下角",
  "top-left" => "左上角",
  "top-right" => "右上角",
  "bottom-center" => "底部居中",
  "top-center" => "顶部居中"
}.freeze

MODIFIER_SYMBOLS = {
  "control" => "⌃",
  "option" => "⌥",
  "shift" => "⇧",
  "command" => "⌘",
  "fn" => "fn"
}.freeze

SIDE_MODIFIER_SYMBOLS = {
  "left_control" => "⌃",
  "right_control" => "⌃",
  "left_option" => "⌥",
  "right_option" => "⌥",
  "left_shift" => "⇧",
  "right_shift" => "⇧",
  "left_command" => "⌘",
  "right_command" => "⌘",
  "caps_lock" => "Caps",
  "fn" => "fn"
}.freeze

KEY_LABELS = {
  "spacebar" => "Space",
  "return_or_enter" => "Return",
  "delete_or_backspace" => "Delete",
  "delete_forward" => "Forward Delete",
  "escape" => "Esc",
  "tab" => "Tab",
  "left_arrow" => "←",
  "right_arrow" => "→",
  "up_arrow" => "↑",
  "down_arrow" => "↓",
  "hyphen" => "-",
  "equal_sign" => "=",
  "open_bracket" => "[",
  "close_bracket" => "]",
  "backslash" => "\\",
  "semicolon" => ";",
  "quote" => "'",
  "comma" => ",",
  "period" => ".",
  "slash" => "/",
  "grave_accent_and_tilde" => "`",
  "page_up" => "Page Up",
  "page_down" => "Page Down"
}.freeze

MAX_DISPLAY_CHARS = 120 # 连续输入累积串的上限，超出从头截断，避免长会话内存/显示无限增长

def deep_merge(base, override)
  base.merge(override || {}) do |_key, old_value, new_value|
    old_value.is_a?(Hash) && new_value.is_a?(Hash) ? deep_merge(old_value, new_value) : new_value
  end
end

def clamp_number(value, min, max)
  n = value.to_f
  [[n, min].max, max].min
end

class KeyDisplay
  def initialize
    @mutex = Mutex.new
    @config = DEFAULT_CONFIG.dup
    @enabled = false
    @accessibility_trusted = nil
    @last_status_at = Time.at(0)
    @buffer = ""        # 当前累积的输入串（连续打字拼成一行）
    @last_key_at = 0.0  # 上次按键的单调时刻，间隔超过 duration 即另起一段
  end

  def configure(params)
    @mutex.synchronize do
      @config = normalized_config(deep_merge(DEFAULT_CONFIG, params || {}))
    end
    # 用户上次的开关持久化优先（halo.storage，跨重启）；首次无记录回退 autoStart。
    # 这样「暂停后重启又自动出现」不再发生——暂停状态被记住。
    desired = stored_enabled
    desired = config["autoStart"] if desired.nil?
    desired ? start : refresh_status(true)
  end

  def query_items(text, keyword)
    q = text.to_s.strip.downcase
    items = dashboard_items
    return items if q.empty?
    return [] unless keyword

    filtered = items.select do |item|
      value = item.dig("action", "value").to_s
      value.include?(q) || item["title"].downcase.include?(q) || item["subtitle"].to_s.downcase.include?(q)
    end
    filtered.empty? ? items : filtered
  end

  def invoke(value)
    case value
    when "start"
      start
    when "stop"
      stop
    when /^position:(.+)$/
      set_position(Regexp.last_match(1))
    when "test"
      show("⌘ ⇧ K")
    else
      return { "items" => dashboard_items }
    end
    { "items" => dashboard_items }
  end

  def handle_action(action)
    case action
    when "start" then start
    when "stop" then stop
    when "test" then show("⌘ ⇧ K")
    when /^position:(.+)$/ then set_position(Regexp.last_match(1))
    end
  end

  def handle_key(event)
    return unless @mutex.synchronize { @enabled }
    return if event["phase"] != "down"
    return if event["isRepeat"] && !config["showRepeats"]

    text = compose(event)
    return if text.nil? || text.empty?

    show(text)
  end

  private

  attr_reader :config

  # 开关持久化：每插件沙箱 KV（~/.halo/storage/<plugin>/），跨重启保留用户的暂停/开启选择。
  # get 返回 {"value"=>true/false/nil}；未设置过为 nil → 调用方回退 autoStart。
  def stored_enabled
    result = halo.storage.get(key: "enabled")
    value = result.is_a?(Hash) ? result["value"] : nil
    value.nil? ? nil : (value ? true : false)
  rescue StandardError
    nil
  end

  def persist_enabled(value)
    halo.storage.set(key: "enabled", value: value ? true : false)
  rescue StandardError
    # 持久化失败不影响运行（下次仍按 autoStart 兜底）
  end

  def normalized_config(raw)
    cfg = raw.dup
    cfg["autoStart"] = cfg["autoStart"] != false
    cfg["position"] = POSITION_LABELS.key?(cfg["position"]) ? cfg["position"] : DEFAULT_CONFIG["position"]
    cfg["screen"] = %w[main mouse].include?(cfg["screen"]) ? cfg["screen"] : "main"
    cfg["margin"] = clamp_number(cfg["margin"], 0, 160)
    cfg["duration"] = clamp_number(cfg["duration"], 0.2, 8)
    cfg["fontSize"] = clamp_number(cfg["fontSize"], 14, 72)
    cfg["maxWidth"] = clamp_number(cfg["maxWidth"], 180, 900)
    cfg["showModifierOnly"] = cfg["showModifierOnly"] == true
    cfg["showRepeats"] = cfg["showRepeats"] == true
    cfg
  end

  # 订阅同步返回 {"ok"=>, "accessibilityTrusted"=>}：未授权（订阅没真正起来）时回滚 enabled。
  def start
    @mutex.synchronize { @enabled = true }
    result = halo.keystroke.subscribe(includeKeyUp: false, prompt: true)
    trusted = result["accessibilityTrusted"]
    enabled_now = nil
    @mutex.synchronize do
      @accessibility_trusted = trusted unless trusted.nil?
      @enabled = false if result["ok"] == false || trusted == false
      enabled_now = @enabled
    end
    # 真正起来了才记「开启」；订阅被拒（无权限）不写真，避免每次启动重复弹权限
    persist_enabled(true) if enabled_now
    refresh_status(true)
  end

  def stop
    @mutex.synchronize { @enabled = false }
    halo.keystroke.unsubscribe
    halo.keyDisplay.hide
    persist_enabled(false) # 记住暂停，重启不再自动出现
    refresh_status(true)
  end

  def set_position(position)
    return unless POSITION_LABELS.key?(position)

    @mutex.synchronize { @config = config.merge("position" => position) }
    show("位置：#{POSITION_LABELS[position]}")
    refresh_status(true)
  end

  # 把一次按键并入"当前显示串"：可打印字符往后拼，连续打字一次性呈现。
  # 快捷键/功能键（含退格 Delete）作为独立一块并清空累积；停顿超过 duration 视为新一段。
  def compose(event)
    now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    fresh = (now - @last_key_at) > config["duration"]
    @last_key_at = now

    if event["isModifier"]
      return nil unless config["showModifierOnly"]
      # 单独修饰键只闪一下，不动累积缓冲——否则会打断正在累积的输入串（如打字时按 Shift）
      return SIDE_MODIFIER_SYMBOLS[event["modifier"].to_s] || event["label"].to_s
    end

    @buffer = "" if fresh
    modifiers = Array(event["modifiers"])
    shortcut = !(modifiers & %w[command control]).empty?

    char = printable_char(event)
    if char && !shortcut
      @buffer += char
      @buffer = @buffer[-MAX_DISPLAY_CHARS..-1].to_s if @buffer.length > MAX_DISPLAY_CHARS
      return @buffer
    end

    # 快捷键或功能键：独立显示，清空累积
    @buffer = ""
    combo(event, modifiers)
  end

  # 单字符且可打印才算"输入字符"（已含 Shift 大小写，由宿主按布局翻译）；否则交给 combo 当功能键
  def printable_char(event)
    chars = event["characters"].to_s
    return nil unless chars.length == 1 && chars =~ /[[:print:]]/
    chars
  end

  # 快捷键/功能键的独立块：修饰符紧凑相连 + 主键（字母数字大写、特殊键查表），如 "⌘C" / "⌥⌘A" / "⌃Space"
  def combo(event, modifiers)
    mods = modifiers.map { |m| MODIFIER_SYMBOLS[m] }.compact.join
    "#{mods}#{combo_key(event)}"
  end

  def combo_key(event)
    key = event["key"].to_s
    return KEY_LABELS[key] if KEY_LABELS.key?(key)
    return key.upcase if key.length == 1
    return key.upcase if key =~ /\Af\d+\z/

    event["label"].to_s
  end

  def show(text)
    halo.keyDisplay.show(
      "text" => text,
      "position" => config["position"],
      "screen" => config["screen"],
      "margin" => config["margin"],
      "duration" => config["duration"],
      "fontSize" => config["fontSize"],
      "maxWidth" => config["maxWidth"],
      "textColor" => config["textColor"],
      "backgroundColor" => config["backgroundColor"]
    )
  end

  def refresh_status(force = false)
    snap = snapshot
    now = Time.now
    return if !force && (now - @last_status_at) < 5

    @last_status_at = now
    halo.status.set(
      "title" => "按键显示",
      "value" => snap["enabled"] ? "开启" : "暂停",
      "subtitle" => status_subtitle(snap),
      "state" => snap["enabled"] ? "active" : "paused",
      "group" => "系统",
      "menu" => status_menu(snap)
    )
  end

  def status_subtitle(snap)
    if snap["accessibilityTrusted"] == false
      "需要辅助功能权限"
    else
      "位置：#{POSITION_LABELS[snap["position"]]}"
    end
  end

  def status_menu(snap)
    items = []
    items << if snap["enabled"]
               menu_action("暂停按键显示", "stop")
             else
               menu_action("开启按键显示", "start")
             end
    items << menu_action("测试显示", "test", !snap["enabled"])
    items << { "separator" => true }
    POSITION_LABELS.each do |position, label|
      title = position == snap["position"] ? "✓ #{label}" : label
      items << menu_action(title, "position:#{position}")
    end
    items
  end

  def menu_action(title, action, disabled = false)
    { "title" => title, "action" => "run", "params" => { "action" => action }, "disabled" => disabled }
  end

  # 仪表盘条目按动作语义标注 kind（见 docs/plugin-sdk.md）：
  # 状态与"当前位置"是 info（框架渲成不可选中的状态行），其余是 action（语义色 + 选中行 ↩ 键帽），
  # 副标题只放补充信息，不解释"按回车会怎样"——那是框架的呈现职责。
  def dashboard_items
    snap = snapshot
    items = [
      {
        "title" => snap["enabled"] ? "按键显示已开启" : "按键显示已暂停",
        "subtitle" => status_subtitle(snap),
        "kind" => "info"
      },
      action_item(snap["enabled"] ? "暂停按键显示" : "开启按键显示",
                  snap["enabled"] ? "停止监听按键并隐藏浮层" : "申请辅助功能权限并开始显示",
                  snap["enabled"] ? "stop" : "start"),
      action_item("测试显示", "在当前配置位置显示一次 ⌘ ⇧ K", "test")
    ]
    POSITION_LABELS.each do |position, label|
      items << if position == snap["position"]
                 { "title" => "位置：#{label}", "subtitle" => "当前位置", "kind" => "info" }
               else
                 action_item("位置：#{label}", nil, "position:#{position}")
               end
    end
    items
  end

  def action_item(title, subtitle, value)
    item = {
      "title" => title,
      "kind" => "action",
      "action" => {
        "type" => "capability",
        "value" => "actions.run",
        "params" => { "action" => value }
      }
    }
    item["subtitle"] = subtitle if subtitle
    item
  end

  def snapshot
    @mutex.synchronize do
      {
        "enabled" => @enabled,
        "position" => config["position"],
        "accessibilityTrusted" => @accessibility_trusted
      }
    end
  end
end

app = KeyDisplay.new

halo.on_configure { |params| app.configure(params) }
halo.on_query { |text, ctx| app.query_items(text, ctx["keyword"]) } # 返回数组，SDK 自动包成 {items}
halo.command("run") { |params| app.invoke(params["action"].to_s) }
halo.on_keystroke { |event| app.handle_key(event) }                 # 全局按键事件

halo.run
