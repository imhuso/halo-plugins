#!/usr/bin/env ruby
# encoding: UTF-8
# Halo 护眼提示插件。
#
# 后台插件模式：plugin.json 声明 capabilities.background，Halo 会常驻本进程。
# 本插件只负责计时与业务状态；通知、状态栏、热键、顶部提示条、全屏休息覆盖层
# 都通过 halo.* 宿主能力由 Halo 代办。
#
# 协议样板全交给内置 SDK：require "halo" 即得（详见 docs/plugin-sdk.md）。出站走 halo.call(...)
# （同步返回宿主结果，如 halo.system.idleTime）；入站经 on_configure / on_query / command 钩子。
require "halo"

DEFAULT_CONFIG = {
  "workMinutes" => 20,
  "restSeconds" => 20,
  "preRestSeconds" => 60,
  "idlePauseSeconds" => 120,
  "activeResumeSeconds" => 5,
  "autoStart" => true,
  "togglePauseHotkey" => "option+command+e",
  "restNowHotkey" => "option+command+r",
  "skipHotkey" => "option+command+s"
}.freeze

TIPS = [
  "闭上双眼，让泪液重新分布覆盖眼球",
  "慢慢眨眼 10 次，缓解眼部干涩",
  "远眺窗外 6 米以外的物体",
  "用掌心温敷双眼，感受温度的舒缓",
  "头部保持不动，眼球顺时针转动 5 圈",
  "头部保持不动，眼球逆时针转动 5 圈",
  "看看远处再看看近处，让睫状肌放松",
  "站起来活动一下脖子和肩膀",
  "喝一口水，保持身体水分充足",
  "伸个懒腰，舒展僵硬的脊椎",
  "将视线投向绿色植物，让眼睛放松",
  "深呼吸 3 次，让大脑补充氧气",
  "轻轻按摩太阳穴，缓解头部疲劳",
  "让目光在房间里自由游走",
  "抬头看看天花板，让颈椎得到休息",
  "屏幕距离眼睛应保持在一臂之外",
  "确保屏幕顶端与视线齐平或略低",
  "充足的睡眠是对眼睛最好的保护"
].freeze

def deep_merge(base, override)
  base.merge(override) do |_key, old_value, new_value|
    if old_value.is_a?(Hash) && new_value.is_a?(Hash)
      deep_merge(old_value, new_value)
    else
      new_value
    end
  end
end

def clamp_int(value, min, max)
  n = value.to_i
  [[n, min].max, max].min
end

class EyeCare
  def initialize
    @mutex = Mutex.new
    @config = DEFAULT_CONFIG.dup
    @state = "idle"
    @work_remaining = 0
    @rest_remaining = 0
    @auto_paused = false
    @pre_rest_fired = false
    @resume_at = nil
    @idle_sample_at = Time.at(0)
    @cached_idle_seconds = 0
    @last_status_payload = nil
    @last_status_at = Time.at(0)
    @running = true
    @ticker = Thread.new { tick_loop }
    @ticker.abort_on_exception = false
  end

  def configure(params)
    @mutex.synchronize do
      @config = normalized_config(deep_merge(DEFAULT_CONFIG, params || {}))
    end
    register_hotkeys
    # 用户上次的开关持久化优先（halo.storage，跨重启）；首次无记录回退 autoStart
    desired = stored_enabled
    desired = config["autoStart"] if desired.nil?
    if desired
      start
    else
      refresh_status
    end
  end

  def query_items(text, keyword)
    text = text.to_s.strip.downcase
    items = dashboard_items
    return items if text.empty?
    return [] unless keyword

    # 关键词后跟命令文本（如 "eye rest"）时按命令前缀/标题过滤，匹配不到则回退完整面板
    filtered = items.select do |item|
      value = item.dig("action", "value").to_s
      value.start_with?(text) || item["title"].downcase.include?(text)
    end
    filtered.empty? ? items : filtered
  end

  def invoke(value)
    case value
    when "start"
      start
      toast("success", "护眼提示已启动")
    when "stop"
      stop
      toast("info", "护眼提示已停止")
    when "rest-now"
      rest_now
      toast("info", "开始休息")
    when "skip"
      skip
      toast("success", state == "resting" ? "已跳过当前休息" : "倒计时已重置")
    when "toggle-pause"
      state == "paused" ? resume : pause(nil)
      message = state == "paused" ? "已暂停" : "已恢复"
      host_call("halo.notify", "title" => "护眼提示", "body" => message, "sound" => false)
      toast("info", "护眼提示#{message}")
    when "resume"
      resume
      toast("success", "护眼提示已恢复")
    when "pause"
      pause(nil)
      toast("info", "护眼提示已暂停")
    when /^pause:(\d+)$/
      minutes = Regexp.last_match(1).to_i
      pause(minutes)
      toast("info", "已暂停 #{minutes} 分钟")
    else
      { "items" => dashboard_items }
    end
  end

  private

  attr_reader :config

  def normalized_config(raw)
    cfg = raw.dup
    cfg["workMinutes"] = clamp_int(cfg["workMinutes"], 1, 180)
    cfg["restSeconds"] = clamp_int(cfg["restSeconds"], 5, 600)
    cfg["preRestSeconds"] = clamp_int(cfg["preRestSeconds"], 5, cfg["workMinutes"] * 60)
    cfg["idlePauseSeconds"] = clamp_int(cfg["idlePauseSeconds"], 30, 3600)
    cfg["activeResumeSeconds"] = clamp_int(cfg["activeResumeSeconds"], 1, 60)
    cfg["autoStart"] = cfg["autoStart"] != false
    cfg
  end

  def parse_hotkey(token, fallback)
    text = token.to_s
    text = fallback.to_s if text.empty?
    return nil if text.empty?
    parts = text
      .gsub("⌘", "+command+")
      .gsub("⌥", "+option+")
      .gsub("⌃", "+control+")
      .gsub("⇧", "+shift+")
      .split(/[+,\s]+/)
      .map(&:strip)
      .reject(&:empty?)
    aliases = {
      "cmd" => "command", "command" => "command",
      "ctrl" => "control", "control" => "control",
      "opt" => "option", "alt" => "option", "option" => "option",
      "shift" => "shift"
    }
    key_aliases = { " " => "SPACE", "esc" => "ESCAPE", "return" => "RETURN", "enter" => "RETURN" }
    modifiers = []
    key = nil
    parts.each do |part|
      mod = aliases[part.downcase]
      if mod
        modifiers << mod unless modifiers.include?(mod)
      else
        key = key_aliases[part.downcase] || part.upcase
      end
    end
    key ? { "modifiers" => modifiers, "key" => key } : nil
  end

  def start
    @mutex.synchronize do
      @state = "working"
      @work_remaining = config["workMinutes"] * 60
      @rest_remaining = 0
      @auto_paused = false
      @pre_rest_fired = false
      @resume_at = nil
    end
    persist_enabled(true) # 记住「开启」，重启自动恢复
    host_call("halo.overlay.hide")
    host_call("halo.banner.hide")
    refresh_status(true)
  end

  def stop
    @mutex.synchronize do
      @state = "idle"
      @work_remaining = 0
      @rest_remaining = 0
      @auto_paused = false
      @pre_rest_fired = false
      @resume_at = nil
    end
    persist_enabled(false) # 记住「停止」，重启不再自动启动
    host_call("halo.overlay.hide")
    host_call("halo.banner.hide")
    refresh_status(true)
  end

  def pause(minutes)
    @mutex.synchronize do
      return if @state == "idle"
      @state = "paused"
      @auto_paused = false
      @resume_at = minutes && minutes > 0 ? Time.now + minutes * 60 : nil
    end
    host_call("halo.overlay.hide")
    refresh_status(true)
  end

  def resume
    @mutex.synchronize do
      return unless @state == "paused"
      @state = "working"
      @auto_paused = false
      @resume_at = nil
    end
    refresh_status(true)
  end

  def rest_now
    @mutex.synchronize do
      return if @state == "idle"
      @state = "resting"
      @rest_remaining = config["restSeconds"]
      @pre_rest_fired = false
    end
    show_rest_overlay
    refresh_status(true)
  end

  def skip
    @mutex.synchronize do
      if @state == "resting"
        # 必须同时重置工作倒计时：自然进入休息时 work_remaining 已是 0，
        # 不重置的话下一秒 tick 又会立刻触发休息（"跳过"按钮形同失效）
        @state = "working"
        @rest_remaining = 0
        @work_remaining = config["workMinutes"] * 60
      elsif @state == "working"
        @work_remaining = config["workMinutes"] * 60
      end
      @pre_rest_fired = false
    end
    host_call("halo.overlay.hide")
    host_call("halo.banner.hide")
    refresh_status
  end

  def tick_loop
    loop do
      # 倒计时活跃（working/resting）时 1s 精度；空闲/停止/无限期暂停时 5s 粗采样，降低 CPU 唤醒
      interval = @mutex.synchronize { %w[working resting].include?(@state) } ? 1 : 5
      sleep interval
      tick
    rescue StandardError => e
      warn "[eye-care] tick failed: #{e.class}: #{e.message}"
    end
  end

  def tick
    snapshot = nil
    @mutex.synchronize do
      now = Time.now
      if @state == "paused" && @resume_at && now >= @resume_at
        @state = "working"
        @resume_at = nil
      end
      snapshot = state_snapshot
    end

    if snapshot["state"] == "working"
      idle_seconds = sampled_idle_seconds
      if idle_seconds >= config["idlePauseSeconds"]
        @mutex.synchronize do
          if @state == "working"
            @state = "paused"
            @auto_paused = true
          end
        end
        refresh_status(true)
        return
      end
    elsif snapshot["state"] == "paused" && snapshot["autoPaused"]
      idle_seconds = sampled_idle_seconds
      if idle_seconds < config["activeResumeSeconds"]
        @mutex.synchronize do
          if @state == "paused" && @auto_paused
            @state = "working"
            @auto_paused = false
          end
        end
        refresh_status(true)
      end
      return
    end

    changed_to_rest = false
    changed_to_work = false
    pre_rest = nil
    @mutex.synchronize do
      case @state
      when "working"
        if !@pre_rest_fired && @work_remaining <= config["preRestSeconds"]
          @pre_rest_fired = true
          pre_rest = @work_remaining
        end
        @work_remaining -= 1
        if @work_remaining <= 0
          @state = "resting"
          @rest_remaining = config["restSeconds"]
          @pre_rest_fired = false
          changed_to_rest = true
        end
      when "resting"
        @rest_remaining -= 1
        if @rest_remaining <= 0
          @state = "working"
          @work_remaining = config["workMinutes"] * 60
          @rest_remaining = 0
          @pre_rest_fired = false
          changed_to_work = true
        end
      end
    end

    show_pre_rest_banner(pre_rest) if pre_rest && pre_rest > 0
    if changed_to_rest
      show_rest_overlay
      host_call("halo.notify", "title" => "护眼提示", "body" => "休息 #{config["restSeconds"]} 秒，看看远处", "sound" => false)
    elsif changed_to_work
      host_call("halo.overlay.hide")
    elsif state == "resting"
      update_rest_overlay
    end
    refresh_status(changed_to_rest || changed_to_work)
  end

  def request_idle_seconds
    # SDK 的 halo.call 是同步的，直接拿宿主返回的空闲秒数。
    halo.call("halo.system.idleTime")["seconds"].to_f
  rescue StandardError
    0
  end

  def sampled_idle_seconds
    now = Time.now
    return @cached_idle_seconds + (now - @idle_sample_at) if now - @idle_sample_at < 5

    @cached_idle_seconds = request_idle_seconds
    @idle_sample_at = now
    @cached_idle_seconds
  end

  def show_pre_rest_banner(remaining)
    host_call(
      "halo.banner.show",
      "title" => "眼睛休息提醒",
      "subtitle" => "#{remaining}s 后开始",
      "icon" => "eye",
      "duration" => 4
    )
  end

  def show_rest_overlay
    snap = state_snapshot
    host_call(
      "halo.overlay.show",
      "title" => "闭上眼睛，或远眺 20 英尺外",
      "message" => "让眼睛休息 #{config["restSeconds"]} 秒",
      "tip" => TIPS.sample,
      "remaining" => snap["restRemaining"],
      "total" => config["restSeconds"],
      "skipTitle" => "跳过",
      "action" => "run",
      "params" => { "action" => "skip" }
    )
  end

  def update_rest_overlay
    snap = state_snapshot
    host_call(
      "halo.overlay.update",
      "remaining" => snap["restRemaining"],
      "total" => config["restSeconds"]
    )
  end

  def refresh_status(force = false)
    snap = state_snapshot
    payload = {
      "title" => "护眼提示",
      "value" => status_value(snap),
      "subtitle" => detail(snap),
      "state" => snap["state"],
      "group" => "健康",
      "menu" => status_menu(snap)
    }
    now = Time.now
    min_interval = snap["state"] == "resting" ? 1 : 5
    state_changed = @last_status_payload && @last_status_payload["state"] != payload["state"]
    return if !force && !state_changed && (now - @last_status_at) < min_interval

    @last_status_payload = payload
    @last_status_at = now
    host_call("halo.status.set", payload)
  end

  def register_hotkeys
    [
      ["togglePause", config["togglePauseHotkey"], DEFAULT_CONFIG["togglePauseHotkey"], "toggle-pause"],
      ["restNow", config["restNowHotkey"], DEFAULT_CONFIG["restNowHotkey"], "rest-now"],
      ["skip", config["skipHotkey"], DEFAULT_CONFIG["skipHotkey"], "skip"]
    ].each do |token, configured, fallback, action|
      spec = parse_hotkey(configured, fallback)
      next unless spec
      host_call(
        "halo.hotkey.register",
        "token" => token,
        "modifiers" => spec["modifiers"] || [],
        "key" => spec["key"].to_s,
        "action" => "run",
        "params" => { "action" => action }
      )
    end
  end

  def handle_action(action)
    case action
    when "start" then start
    when "stop" then stop
    when "rest-now" then rest_now
    when "skip" then skip
    when "pause" then pause(nil)
    when /^pause:(\d+)$/ then pause(Regexp.last_match(1).to_i)
    when "resume" then resume
    end
  end

  def dashboard_items
    snap = state_snapshot
    items = [
      {
        "title" => headline(snap),
        "subtitle" => detail(snap),
        "action" => nil
      }
    ]
    if snap["state"] == "idle"
      items << action_item("启动护眼提示", "每 #{config["workMinutes"]} 分钟提醒休息 #{config["restSeconds"]} 秒", "start")
    else
      items << action_item("立即休息", "现在开始 #{config["restSeconds"]} 秒休息", "rest-now") unless snap["state"] == "resting"
      items << action_item(snap["state"] == "resting" ? "跳过当前休息" : "跳过下一次休息", "重置工作倒计时", "skip")
      if snap["state"] == "paused"
        items << action_item("恢复护眼提示", "继续当前工作周期", "resume")
      else
        items << action_item("暂停 30 分钟", "临时关闭提醒", "pause:30")
        items << action_item("暂停 1 小时", "临时关闭提醒", "pause:60")
        items << action_item("暂停 2 小时", "临时关闭提醒", "pause:120")
        items << action_item("暂停（不自动恢复）", "手动恢复前不再提醒", "pause")
      end
      items << action_item("停止护眼提示", "移除倒计时与提醒", "stop")
    end
    items
  end

  def action_item(title, subtitle, value)
    {
      "title" => title,
      "subtitle" => subtitle,
      "kind" => "action",
      "action" => {
        "type" => "capability",
        "value" => "actions.run",
        "params" => { "action" => value }
      }
    }
  end

  def status_menu(snap)
    header = case snap["state"]
             when "working" then "距离下次休息：#{format_time(snap["workRemaining"])}"
             when "resting" then "休息中：剩余 #{snap["restRemaining"]} 秒"
             when "paused" then snap["autoPaused"] ? "空闲中（已自动暂停）" : "已暂停"
             else "已停止"
             end
    items = [
      { "title" => header, "disabled" => true },
      { "separator" => true }
    ]
    if snap["state"] == "idle"
      items << menu_action("启动护眼提示", "start")
    else
      items << menu_action("立即休息", "rest-now", snap["state"] == "resting")
      items << menu_action(snap["state"] == "resting" ? "跳过当前休息" : "跳过下一次休息", "skip")
      items << { "separator" => true }
      if snap["state"] == "paused"
        items << menu_action("恢复护眼提示", "resume")
      else
        items << menu_action("暂停 30 分钟", "pause:30")
        items << menu_action("暂停 1 小时", "pause:60")
        items << menu_action("暂停 2 小时", "pause:120")
        items << menu_action("暂停（不自动恢复）", "pause")
      end
      items << { "separator" => true }
      items << menu_action("停止护眼提示", "stop")
    end
    items
  end

  def menu_action(title, action, disabled = false)
    { "title" => title, "action" => "run", "params" => { "action" => action }, "disabled" => disabled }
  end

  def state_snapshot
    {
      "state" => @state,
      "workRemaining" => @work_remaining,
      "restRemaining" => @rest_remaining,
      "autoPaused" => @auto_paused,
      "resumeAt" => @resume_at&.to_i
    }
  end

  def state
    @mutex.synchronize { @state }
  end

  def headline(snap)
    case snap["state"]
    when "working" then "护眼提示运行中"
    when "resting" then "休息中"
    when "paused" then snap["autoPaused"] ? "空闲自动暂停中" : "护眼提示已暂停"
    else "护眼提示未启动"
    end
  end

  def detail(snap)
    case snap["state"]
    when "working"
      "距离下次休息 #{format_time(snap["workRemaining"])} · 每 #{config["workMinutes"]} 分钟休息 #{config["restSeconds"]} 秒"
    when "resting"
      "剩余 #{snap["restRemaining"]} 秒 · 远眺或闭眼放松"
    when "paused"
      if snap["resumeAt"]
        "将在 #{Time.at(snap["resumeAt"]).strftime("%H:%M")} 自动恢复"
      elsif snap["autoPaused"]
        "检测到系统空闲，恢复操作后自动继续"
      else
        "手动恢复前不再提醒"
      end
    else
      "20-20-20 护眼节奏：工作一段时间后短休息"
    end
  end

  def status_value(snap)
    case snap["state"]
    when "working" then format_time(snap["workRemaining"])
    when "resting" then "休息 #{snap["restRemaining"]}s"
    when "paused" then snap["autoPaused"] ? "空闲暂停" : "已暂停"
    else "未启动"
    end
  end

  def format_time(sec)
    sec = [sec.to_i, 0].max
    format("%02d:%02d", sec / 60, sec % 60)
  end

  def host_call(method, params = {})
    halo.call(method, params)
  end

  # 开关持久化：每插件沙箱 KV（~/.halo/storage/<plugin>/），跨重启保留用户的启停选择。
  # get 返回 {"value"=>true/false/nil}；未设置过为 nil → 调用方回退 autoStart。
  def stored_enabled
    result = host_call("halo.storage.get", { "key" => "enabled" })
    value = result.is_a?(Hash) ? result["value"] : nil
    value.nil? ? nil : (value ? true : false)
  rescue StandardError
    nil
  end

  def persist_enabled(value)
    host_call("halo.storage.set", { "key" => "enabled", "value" => value ? true : false })
  rescue StandardError
    # 持久化失败不影响运行（下次仍按 autoStart 兜底）
  end

  def toast(style, message)
    { "items" => dashboard_items, "toast" => { "style" => style, "message" => message } }
  end
end

eye = EyeCare.new

halo.on_configure { |params| eye.configure(params) }
halo.on_query { |text, ctx| eye.query_items(text.to_s, ctx["keyword"]) } # 返回数组，SDK 自动包成 {items}
halo.command("run") { |params| eye.invoke(params["action"].to_s) }

halo.run
