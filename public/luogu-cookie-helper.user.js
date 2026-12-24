// ==UserScript==
// @name         OJ Insight · 洛谷 Cookie 提取助手
// @namespace    https://github.com/sam5440/OJ_Insight_Manager
// @version      1.0.0
// @description  在洛谷页面一键提取包含 __client_id / _uid（HttpOnly）在内的完整 Cookie，复制后粘贴到 OJ Insight 管理后台。纯本地运行，不上传任何数据。
// @author       OJ Insight Manager
// @match        https://www.luogu.com.cn/*
// @match        https://luogu.com.cn/*
// @grant        GM_cookie
// @grant        GM.cookie
// @grant        GM_setClipboard
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const HOST_ID = 'oj-insight-lg-cookie-host';
  if (document.getElementById(HOST_ID)) return;

  const PRIORITY_KEYS = ['__client_id', '_uid', 'C3VK'];
  const AUTH_KEYS = ['__client_id', '_uid'];

  /** 合并多个来源的 Cookie 为 Map<name, value> */
  function mergeCookieMap(base, list) {
    for (const item of list || []) {
      const name = String(item?.name || '').trim();
      if (!name) continue;
      base.set(name, String(item?.value ?? ''));
    }
    return base;
  }

  function parseDocumentCookie() {
    const map = new Map();
    const raw = String(document.cookie || '');
    if (!raw) return map;
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) map.set(k, v);
    }
    return map;
  }

  /** 通过标准 GM_cookie / GM.cookie API 读取（含 HttpOnly），不可用时自动回退 document.cookie */
  async function readLuoguCookies() {
    const map = parseDocumentCookie();
    let apiUsed = 'document.cookie';
    let gmError = '';

    const gmListCb = typeof GM_cookie !== 'undefined' && typeof GM_cookie.list === 'function'
      ? GM_cookie.list.bind(GM_cookie)
      : null;
    const gmListPromise = typeof GM !== 'undefined' && GM.cookie && typeof GM.cookie.list === 'function'
      ? GM.cookie.list.bind(GM.cookie)
      : null;

    if (gmListCb || gmListPromise) {
      const urls = ['https://www.luogu.com.cn/', 'https://luogu.com.cn/'];
      for (const url of urls) {
        try {
          const cookies = await new Promise((resolve, reject) => {
            if (gmListCb) {
              let settled = false;
              const maybePromise = gmListCb({ url }, (list, err) => {
                if (settled) return;
                settled = true;
                if (err) reject(err);
                else resolve(Array.isArray(list) ? list : []);
              });
              if (maybePromise && typeof maybePromise.then === 'function') {
                maybePromise.then(
                  (list) => { if (!settled) { settled = true; resolve(Array.isArray(list) ? list : []); } },
                  (err) => { if (!settled) { settled = true; reject(err); } },
                );
              }
              setTimeout(() => {
                if (!settled) { settled = true; resolve([]); }
              }, 2500);
            } else {
              gmListPromise({ url }).then(
                (list) => resolve(Array.isArray(list) ? list : []),
                reject,
              );
            }
          });
          if (cookies.length > 0) {
            mergeCookieMap(map, cookies);
            apiUsed = 'GM_cookie';
          }
        } catch (err) {
          gmError = String(err?.message || err || 'GM_cookie 调用失败');
        }
      }
    }

    const orderedEntries = [...map.entries()].sort(([a], [b]) => {
      const ia = PRIORITY_KEYS.indexOf(a);
      const ib = PRIORITY_KEYS.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });

    const fullText = orderedEntries.map(([k, v]) => `${k}=${v}`).join('; ');
    const authEntries = orderedEntries.filter(([k]) => AUTH_KEYS.includes(k) || k === 'C3VK');
    const authText = authEntries.map(([k, v]) => `${k}=${v}`).join('; ');
    const hasClientId = map.has('__client_id') && !!map.get('__client_id');
    const hasUid = map.has('_uid') && !!map.get('_uid');

    return {
      fullText,
      authText,
      count: orderedEntries.length,
      hasClientId,
      hasUid,
      hasAuthPair: hasClientId && hasUid,
      apiUsed,
      gmError,
      keys: orderedEntries.map(([k]) => k),
    };
  }

  async function copyText(text, textareaEl) {
    if (!text) return false;
    try {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(text, 'text');
        return true;
      }
    } catch { /* fallback */ }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fallback */ }
    if (textareaEl) {
      try {
        textareaEl.focus();
        textareaEl.select();
        return document.execCommand('copy');
      } catch { /* ignore */ }
    }
    return false;
  }

  function createShadowUI() {
    const host = document.createElement('div');
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        color-scheme: light dark;
      }
      * { box-sizing: border-box; }
      .fab {
        position: fixed;
        right: 16px;
        bottom: 16px;
        z-index: 2147483640;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 36px;
        padding: 0 14px;
        border-radius: 9999px;
        border: 1px solid rgba(15, 23, 42, 0.14);
        background: rgba(255, 255, 255, 0.94);
        color: #0f172a;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: 0.01em;
        box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
        backdrop-filter: blur(10px);
        cursor: pointer;
        transition: transform 140ms ease, box-shadow 140ms ease, background 140ms ease;
      }
      .fab:hover {
        transform: translateY(-1px);
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18);
      }
      .fab:active { transform: translateY(0); }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 9999px;
        background: #0284c7;
        flex: none;
      }
      .backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147483645;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(15, 23, 42, 0.45);
        backdrop-filter: blur(4px);
      }
      .backdrop.open { display: flex; }
      .modal {
        width: min(560px, 100%);
        max-height: calc(100vh - 32px);
        overflow: auto;
        border-radius: 16px;
        border: 1px solid rgba(15, 23, 42, 0.12);
        background: #ffffff;
        color: #0f172a;
        padding: 20px;
        box-shadow: 0 24px 64px rgba(15, 23, 42, 0.24);
      }
      .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 12px;
      }
      .eyebrow {
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.08em;
        color: #64748b;
        margin-bottom: 2px;
      }
      .title {
        font-size: 16px;
        font-weight: 700;
        margin: 0;
      }
      .close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid rgba(15, 23, 42, 0.12);
        background: transparent;
        color: #475569;
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
      }
      .close:hover { background: rgba(15, 23, 42, 0.06); color: #0f172a; }
      .status {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 10px;
        font-size: 12px;
        line-height: 1.5;
        margin-bottom: 12px;
      }
      .status.ok {
        background: rgba(16, 185, 129, 0.10);
        border: 1px solid rgba(16, 185, 129, 0.28);
        color: #065f46;
      }
      .status.warn {
        background: rgba(245, 158, 11, 0.10);
        border: 1px solid rgba(245, 158, 11, 0.32);
        color: #92400e;
      }
      .tabs {
        display: inline-flex;
        padding: 3px;
        border-radius: 10px;
        background: #f1f5f9;
        gap: 4px;
        margin-bottom: 10px;
      }
      .tab {
        border: 0;
        background: transparent;
        color: #475569;
        font-size: 12px;
        font-weight: 600;
        padding: 6px 10px;
        border-radius: 7px;
        cursor: pointer;
      }
      .tab.active {
        background: #ffffff;
        color: #0f172a;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.10);
      }
      textarea {
        width: 100%;
        min-height: 112px;
        resize: vertical;
        border-radius: 10px;
        border: 1px solid rgba(15, 23, 42, 0.16);
        background: #f8fafc;
        color: #0f172a;
        padding: 10px 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 12px;
        line-height: 1.55;
        word-break: break-all;
        outline: none;
      }
      textarea:focus {
        border-color: #0284c7;
        box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.16);
      }
      .meta {
        margin-top: 8px;
        font-size: 11px;
        color: #64748b;
        line-height: 1.5;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 14px;
      }
      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 34px;
        padding: 0 14px;
        border-radius: 9px;
        border: 1px solid rgba(15, 23, 42, 0.14);
        background: #ffffff;
        color: #0f172a;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        transition: background 120ms ease, opacity 120ms ease;
      }
      .btn:hover { background: #f1f5f9; }
      .btn.primary {
        background: #0f172a;
        border-color: #0f172a;
        color: #ffffff;
      }
      .btn.primary:hover { opacity: 0.92; }
      .feedback {
        font-size: 12px;
        font-weight: 600;
        color: #059669;
        margin-left: 4px;
      }
      .tip {
        margin-top: 12px;
        padding: 10px 12px;
        border-radius: 10px;
        background: #f8fafc;
        border: 1px dashed rgba(15, 23, 42, 0.16);
        font-size: 12px;
        color: #475569;
        line-height: 1.55;
      }
      @media (prefers-color-scheme: dark) {
        .fab {
          background: rgba(24, 24, 27, 0.92);
          border-color: rgba(255, 255, 255, 0.14);
          color: #f4f4f5;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
        }
        .modal {
          background: #18181b;
          border-color: rgba(255, 255, 255, 0.12);
          color: #f4f4f5;
        }
        .eyebrow, .meta { color: #a1a1aa; }
        .close {
          border-color: rgba(255, 255, 255, 0.14);
          color: #a1a1aa;
        }
        .close:hover { background: rgba(255, 255, 255, 0.08); color: #f4f4f5; }
        .status.ok {
          background: rgba(16, 185, 129, 0.14);
          border-color: rgba(16, 185, 129, 0.34);
          color: #6ee7b7;
        }
        .status.warn {
          background: rgba(245, 158, 11, 0.14);
          border-color: rgba(245, 158, 11, 0.38);
          color: #fcd34d;
        }
        .tabs { background: #27272a; }
        .tab { color: #a1a1aa; }
        .tab.active { background: #3f3f46; color: #f4f4f5; }
        textarea {
          background: #09090b;
          border-color: rgba(255, 255, 255, 0.14);
          color: #f4f4f5;
        }
        .btn {
          background: #27272a;
          border-color: rgba(255, 255, 255, 0.14);
          color: #f4f4f5;
        }
        .btn:hover { background: #3f3f46; }
        .btn.primary {
          background: #f4f4f5;
          border-color: #f4f4f5;
          color: #09090b;
        }
        .feedback { color: #34d399; }
        .tip {
          background: #09090b;
          border-color: rgba(255, 255, 255, 0.14);
          color: #a1a1aa;
        }
      }
    `;

    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'fab';
    fab.title = '提取当前洛谷登录 Cookie（用于 OJ Insight）';
    fab.innerHTML = '<span class="dot"></span><span>OJ Cookie</span>';

    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="洛谷 Cookie 提取">
        <div class="head">
          <div>
            <div class="eyebrow">OJ INSIGHT · LUOGU COOKIE</div>
            <h2 class="title">洛谷登录 Cookie 提取</h2>
          </div>
          <button type="button" class="close" aria-label="关闭">×</button>
        </div>
        <div class="status ok" data-el="status"></div>
        <div class="tabs" role="tablist">
          <button type="button" class="tab active" data-mode="auth">仅鉴权字段（推荐）</button>
          <button type="button" class="tab" data-mode="full">完整 Cookie</button>
        </div>
        <textarea readonly data-el="output" spellcheck="false"></textarea>
        <div class="meta" data-el="meta"></div>
        <div class="actions">
          <button type="button" class="btn primary" data-el="copy">复制 Cookie</button>
          <button type="button" class="btn" data-el="refresh">重新读取</button>
          <button type="button" class="btn" data-el="select">全选</button>
          <span class="feedback" data-el="feedback"></span>
        </div>
        <div class="tip" data-el="tip"></div>
      </div>
    `;

    shadow.appendChild(style);
    shadow.appendChild(fab);
    shadow.appendChild(backdrop);
    document.body.appendChild(host);

    const statusEl = backdrop.querySelector('[data-el="status"]');
    const outputEl = backdrop.querySelector('[data-el="output"]');
    const metaEl = backdrop.querySelector('[data-el="meta"]');
    const tipEl = backdrop.querySelector('[data-el="tip"]');
    const feedbackEl = backdrop.querySelector('[data-el="feedback"]');
    const copyBtn = backdrop.querySelector('[data-el="copy"]');
    const refreshBtn = backdrop.querySelector('[data-el="refresh"]');
    const selectBtn = backdrop.querySelector('[data-el="select"]');
    const closeBtn = backdrop.querySelector('.close');
    const tabBtns = [...backdrop.querySelectorAll('.tab')];

    let mode = 'auth';
    let lastData = null;

    function render() {
      if (!lastData) return;
      const text = mode === 'auth' ? (lastData.authText || lastData.fullText) : lastData.fullText;
      outputEl.value = text || '';
      if (lastData.hasAuthPair) {
        statusEl.className = 'status ok';
        statusEl.textContent = '✓ 已成功提取 __client_id 与 _uid，可以直接复制到 OJ Insight 管理后台「同步与代理 → 洛谷 Cookie」保存。';
        tipEl.textContent = '提示：此脚本纯本地运行，不会向任何地址发送 Cookie。粘贴到 OJ Insight 后，它会保存在被 Git 忽略的 server/data-root/ 中。';
      } else {
        statusEl.className = 'status warn';
        const missing = [
          lastData.hasClientId ? null : '__client_id',
          lastData.hasUid ? null : '_uid',
        ].filter(Boolean).join('、');
        statusEl.textContent = `⚠ 尚未读到 ${missing || '鉴权字段'}（来源：${lastData.apiUsed}）。${lastData.gmError ? ' 原因：' + lastData.gmError : ''}`;
        tipEl.textContent = '排查建议：1）确认你已在当前标签页登录洛谷；2）确保使用的是支持 GM_cookie（读取 HttpOnly）的管理器（如 Tampermonkey v5+/Beta 或 ScriptCat），并在扩展设置里允许访问 Cookie；3）若仍无法读取，可按 F12 → Network → 任一 luogu.com.cn 请求 → 复制 Request Headers 中的 Cookie。';
      }
      metaEl.textContent = `来源：${lastData.apiUsed} · 共 ${lastData.count} 个字段：${lastData.keys.join(', ') || '（空）'}`;
      tabBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === mode));
    }

    async function load() {
      feedbackEl.textContent = '';
      outputEl.value = '正在读取 Cookie…';
      lastData = await readLuoguCookies();
      render();
    }

    function open() {
      backdrop.classList.add('open');
      void load();
    }

    function close() {
      backdrop.classList.remove('open');
    }

    fab.addEventListener('click', open);
    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.classList.contains('open')) close();
    });
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.mode || 'auth';
        feedbackEl.textContent = '';
        render();
      });
    });
    refreshBtn.addEventListener('click', () => void load());
    selectBtn.addEventListener('click', () => {
      outputEl.focus();
      outputEl.select();
    });
    copyBtn.addEventListener('click', async () => {
      const ok = await copyText(outputEl.value, outputEl);
      feedbackEl.textContent = ok ? '已复制！' : '复制失败，请点“全选”后手动 Ctrl/⌘+C';
      if (ok) setTimeout(() => { feedbackEl.textContent = ''; }, 2400);
    });

    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('提取洛谷 Cookie（OJ Insight）', open);
    }
  }

  createShadowUI();
})();
