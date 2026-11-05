import crypto from 'node:crypto';

const TOKEN_TTL_MS = 7 * 24 * 3600 * 1000;
// 登录防爆破：同一用户名连续失败达到阈值后锁定，锁定时长指数递增（上限 30 分钟）
const MAX_ATTEMPTS = 5;
const BASE_LOCK_MS = 60 * 1000;
const MAX_LOCK_MS = 30 * 60 * 1000;

export class Auth {
  constructor(store) {
    this.store = store;
    this.tokens = new Map();
    this.failures = new Map(); // username(小写) -> { count, lockedUntil }
  }

  /**
   * 尝试登录。
   * 返回 { ok: true, token } 或 { ok: false, error, remaining?, lockedForMs? }
   */
  login(username, password) {
    const key = String(username || '').trim().toLowerCase();
    const now = Date.now();
    const st = this.failures.get(key) || { count: 0, lockedUntil: 0 };
    if (st.lockedUntil > now) {
      return { ok: false, error: '尝试次数过多，账号已临时锁定', lockedForMs: st.lockedUntil - now };
    }
    if (st.lockedUntil) {
      // 锁定已过期，重置计数
      st.count = 0;
      st.lockedUntil = 0;
    }
    if (!this.store.verifyLogin(String(username || ''), String(password || ''))) {
      st.count += 1;
      if (st.count >= MAX_ATTEMPTS) {
        const lockMs = Math.min(BASE_LOCK_MS * Math.pow(2, st.count - MAX_ATTEMPTS), MAX_LOCK_MS);
        st.lockedUntil = now + lockMs;
        this.failures.set(key, st);
        return { ok: false, error: '尝试次数过多，账号已临时锁定', lockedForMs: lockMs };
      }
      this.failures.set(key, st);
      return { ok: false, error: '用户名或密码错误', remaining: MAX_ATTEMPTS - st.count };
    }
    // 登录成功：清除失败记录
    this.failures.delete(key);
    const token = crypto.randomBytes(24).toString('hex');
    this.tokens.set(token, Date.now() + TOKEN_TTL_MS);
    this._gc();
    return { ok: true, token };
  }

  verify(token) {
    const exp = this.tokens.get(String(token || ''));
    if (!exp) return false;
    if (Date.now() > exp) {
      this.tokens.delete(token);
      return false;
    }
    return true;
  }

  logout(token) {
    this.tokens.delete(String(token || ''));
  }

  _gc() {
    const now = Date.now();
    for (const [token, exp] of this.tokens) {
      if (now > exp) this.tokens.delete(token);
    }
    for (const [key, st] of this.failures) {
      if (st.lockedUntil && st.lockedUntil < now && st.count === 0) this.failures.delete(key);
      if (!st.lockedUntil && st.count === 0) this.failures.delete(key);
    }
  }
}

export function bearerToken(req) {
  const header = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(header);
  return m ? m[1] : '';
}
