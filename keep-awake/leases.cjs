// 每个调用方/规则独立持有可续期请求；进程或规则消失后自动到期，不反向修改手动开关。
class WakeLeases {
  constructor(clock = () => performance.now()) { this.clock = clock; this.values = new Map(); }
  update({ __callerPlugin: owner, token, enabled, ttlSeconds }) {
    if (typeof owner !== "string" || !owner || typeof token !== "string" || !/^[a-z0-9._-]{1,80}$/.test(token)
        || typeof enabled !== "boolean") throw new Error("防休眠租约需要宿主调用方、token 与 enabled");
    const key = owner + ":" + token;
    if (!enabled) { this.values.delete(key); return; }
    if (!Number.isFinite(ttlSeconds) || ttlSeconds < 15 || ttlSeconds > 120) throw new Error("租约有效期须为 15–120 秒");
    if (!this.values.has(key) && this.values.size >= 128) throw new Error("防休眠租约数量已达上限");
    this.values.set(key, { owner, token, expiresAt: this.clock() + ttlSeconds * 1000 });
  }
  active() {
    for (const [key, value] of this.values) if (value.expiresAt <= this.clock()) this.values.delete(key);
    return this.values.size > 0;
  }
}
module.exports = { WakeLeases };
