// lib/standalone-ui.mjs —— 本地独立 Web UI 服务器（`codex2dsh ui`）
//
// 零外部依赖：在 127.0.0.1 启动轻量 HTTP 服务，直接挂载 lib/panel.mjs 的同一套路由，
// 并以极简离线 React-compat 运行时加载同一份 client/index.js，提供与 DSH 桌面端一致的
// 视觉体验（含 --dsw-alias-* 亮/暗双主题实时切换与中英双语切换）。

import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { registerPanelRoutes } from './panel.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const clientJsPath = join(here, '..', 'client', 'index.js')

/**
 * 构建独立预览页面 HTML：
 * - 注入与 @deepseek-ai/dsh-client-ui-theme 对齐的 --dsw-alias-* 亮/暗色 CSS 令牌；
 * - 提供轻量零依赖 React-compat 渲染引擎（支持 Hooks、受控表单保焦、keyed 更新）；
 * - 直接运行 /codex2dsh/client.js 中导出的 MigrateTab。
 */
export function renderStandaloneHtml({ codexHome, dshHome } = {}) {
  const initMeta = JSON.stringify({ codexHome: codexHome || '', dshHome: dshHome || '' })
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>codex2dsh — Codex → DeepSeek Harness 迁移工作台</title>
<style>
  :root, body {
    --dsw-font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Helvetica Neue', Helvetica, Arial, sans-serif;
    --dsw-alias-bg-base: #f5f6f7;
    --dsw-alias-bg-layer-1: #ffffff;
    --dsw-alias-bg-layer-2: #f1f3f5;
    --dsw-alias-bg-layer-3: #e9ecf2;
    --dsw-alias-bg-overlay: rgba(15, 17, 21, 0.42);
    --dsw-alias-label-primary: #0f1115;
    --dsw-alias-label-secondary: #61666b;
    --dsw-alias-label-tertiary: #979da6;
    --dsw-alias-label-primary-foreground: #ffffff;
    --dsw-alias-border-l1: rgba(0, 0, 0, 0.06);
    --dsw-alias-border-l2: rgba(0, 0, 0, 0.11);
    --dsw-alias-border-l3: rgba(0, 0, 0, 0.18);
    --dsw-alias-interactive-bg-hover: rgba(0, 0, 0, 0.04);
    --dsw-alias-brand-primary: #0f1115;
    --dsw-alias-button-primary-fill: #0f1115;
    --dsw-alias-link: #4176e6;
    --dsw-alias-state-business-primary: #4176e6;
    --dsw-alias-state-success-primary: #15803d;
    --dsw-alias-state-warn-primary: #b45309;
    --dsw-alias-state-error-primary: #dc2626;
    --dsw-radius-sm: 6px;
    --dsw-radius-md: 8px;
    --dsw-radius-lg: 12px;
    --dsw-radius-xl: 16px;
    --dsw-shadow-lv1: 0 1px 2px rgba(15, 17, 21, 0.05), 0 0 0 0.5px rgba(0, 0, 0, 0.04);
    --dsw-elevation-prominent: 0 8px 24px rgba(15, 17, 21, 0.12);
    color-scheme: light;
  }
  body[data-ds-dark-theme] {
    --dsw-alias-bg-base: #151517;
    --dsw-alias-bg-layer-1: #1b1b1c;
    --dsw-alias-bg-layer-2: #242528;
    --dsw-alias-bg-layer-3: #2f3136;
    --dsw-alias-bg-overlay: rgba(0, 0, 0, 0.6);
    --dsw-alias-label-primary: #f9fafb;
    --dsw-alias-label-secondary: #adb2b8;
    --dsw-alias-label-tertiary: #7c828c;
    --dsw-alias-label-primary-foreground: #0f1115;
    --dsw-alias-border-l1: rgba(255, 255, 255, 0.07);
    --dsw-alias-border-l2: rgba(255, 255, 255, 0.12);
    --dsw-alias-border-l3: rgba(255, 255, 255, 0.20);
    --dsw-alias-interactive-bg-hover: rgba(255, 255, 255, 0.06);
    --dsw-alias-brand-primary: #f9fafb;
    --dsw-alias-button-primary-fill: #f9fafb;
    --dsw-alias-link: #7aaaff;
    --dsw-alias-state-business-primary: #5686fe;
    --dsw-alias-state-success-primary: #4ade80;
    --dsw-alias-state-warn-primary: #fbbf24;
    --dsw-alias-state-error-primary: #f87171;
    --dsw-shadow-lv1: 0 1px 3px rgba(0, 0, 0, 0.35), 0 0 0 0.5px rgba(255, 255, 255, 0.06);
    color-scheme: dark;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    min-height: 100vh;
    background: var(--dsw-alias-bg-base);
    color: var(--dsw-alias-label-primary);
    font-family: var(--dsw-font-family);
    -webkit-font-smoothing: antialiased;
  }
  .dsh-shell-bar {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 24px;
    background: var(--dsw-alias-bg-layer-1);
    border-bottom: 1px solid var(--dsw-alias-border-l1);
    backdrop-filter: blur(10px);
  }
  .dsh-shell-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .dsh-shell-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--dsw-alias-state-business-primary);
    box-shadow: 0 0 0 3px rgba(65, 118, 230, 0.18);
  }
  .dsh-shell-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .dsh-shell-btn {
    padding: 5px 11px;
    border-radius: var(--dsw-radius-sm);
    border: 1px solid var(--dsw-alias-border-l2);
    background: var(--dsw-alias-bg-layer-2);
    color: var(--dsw-alias-label-primary);
    font-size: 12px;
    cursor: pointer;
    font-family: inherit;
  }
  .dsh-shell-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-shell-main {
    max-width: 1080px;
    margin: 0 auto;
    padding: 20px 24px 56px;
  }
</style>
</head>
<body>
  <div class="dsh-shell-bar">
    <div class="dsh-shell-brand">
      <span class="dsh-shell-dot"></span>
      <span>DeepSeek Harness · codex2dsh 本地工作台</span>
    </div>
    <div class="dsh-shell-actions">
      <button id="toggle-lang" class="dsh-shell-btn" type="button">中 / EN</button>
      <button id="toggle-theme" class="dsh-shell-btn" type="button">切换暗色</button>
    </div>
  </div>
  <main class="dsh-shell-main">
    <div id="app">正在加载 codex2dsh 迁移面板…</div>
  </main>

<script>
(function () {
  window.__CODEX2DSH_INIT__ = ${initMeta};

  // ── 极简零依赖 React-compat 运行时（支持 Hooks + 原地 DOM 复用保焦） ────────
  const Fragment = Symbol('Fragment');
  function flatten(arr, out) {
    for (let i = 0; i < arr.length; i++) {
      const c = arr[i];
      if (Array.isArray(c)) flatten(c, out);
      else if (c !== null && c !== undefined && c !== false && c !== true) out.push(c);
    }
    return out;
  }
  function createElement(type, props) {
    const children = [];
    for (let i = 2; i < arguments.length; i++) {
      const arg = arguments[i];
      if (Array.isArray(arg)) flatten(arg, children);
      else if (arg !== null && arg !== undefined && arg !== false && arg !== true) children.push(arg);
    }
    return { type, props: props || {}, children };
  }

  // 组件实例表：按路径字符串存储 hooks 状态
  const hookStore = new Map();
  let currentPath = '';
  let hookIdx = 0;
  let pendingEffects = [];
  let rootRenderFn = null;
  let rootContainer = null;
  let scheduled = false;

  function scheduleRender() {
    if (scheduled) return;
    scheduled = true;
    Promise.resolve().then(() => {
      scheduled = false;
      renderRoot();
    });
  }

  function getHooks() {
    let rec = hookStore.get(currentPath);
    if (!rec) { rec = { hooks: [], cleanups: [] }; hookStore.set(currentPath, rec); }
    return rec;
  }

  function useState(init) {
    const rec = getHooks();
    const idx = hookIdx++;
    if (!(idx in rec.hooks)) {
      rec.hooks[idx] = typeof init === 'function' ? init() : init;
    }
    const setState = (next) => {
      const prev = rec.hooks[idx];
      const val = typeof next === 'function' ? next(prev) : next;
      if (!Object.is(prev, val)) {
        rec.hooks[idx] = val;
        scheduleRender();
      }
    };
    return [rec.hooks[idx], setState];
  }

  function depsChanged(prev, next) {
    if (!prev || !next || prev.length !== next.length) return true;
    for (let i = 0; i < prev.length; i++) if (!Object.is(prev[i], next[i])) return true;
    return false;
  }

  function useEffect(fn, deps) {
    const rec = getHooks();
    const idx = hookIdx++;
    const prev = rec.hooks[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      rec.hooks[idx] = { deps };
      pendingEffects.push({ rec, idx, fn });
    }
  }

  function useCallback(fn, deps) {
    const rec = getHooks();
    const idx = hookIdx++;
    const prev = rec.hooks[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      rec.hooks[idx] = { fn, deps };
    }
    return rec.hooks[idx].fn;
  }

  function useMemo(fn, deps) {
    const rec = getHooks();
    const idx = hookIdx++;
    const prev = rec.hooks[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      rec.hooks[idx] = { val: fn(), deps };
    }
    return rec.hooks[idx].val;
  }

  function useRef(init) {
    const rec = getHooks();
    const idx = hookIdx++;
    if (!(idx in rec.hooks)) rec.hooks[idx] = { current: init };
    return rec.hooks[idx];
  }

  const React = { createElement, Fragment, useState, useEffect, useCallback, useMemo, useRef };

  // 将 VNode 树展开为仅含原生标签/文本的规范化树
  function expand(vnode, path) {
    if (vnode === null || vnode === undefined || vnode === false || vnode === true) return [];
    if (typeof vnode === 'string' || typeof vnode === 'number') return [{ kind: 'text', text: String(vnode) }];
    if (Array.isArray(vnode)) {
      const out = [];
      vnode.forEach((c, i) => out.push(...expand(c, path + '.' + i)));
      return out;
    }
    if (vnode.type === Fragment) {
      const out = [];
      (vnode.children || []).forEach((c, i) => out.push(...expand(c, path + '.f' + i)));
      return out;
    }
    if (typeof vnode.type === 'function') {
      const prevPath = currentPath;
      const prevIdx = hookIdx;
      const keyPart = vnode.props && vnode.props.key != null ? String(vnode.props.key) : '0';
      currentPath = path + ':' + (vnode.type.name || 'C') + ':' + keyPart;
      hookIdx = 0;
      const rendered = vnode.type({ ...(vnode.props || {}), children: vnode.children });
      const res = expand(rendered, currentPath);
      currentPath = prevPath;
      hookIdx = prevIdx;
      return res;
    }
    const kids = [];
    (vnode.children || []).forEach((c, i) => {
      const k = c && typeof c === 'object' && c.props && c.props.key != null ? 'k_' + c.props.key : String(i);
      kids.push(...expand(c, path + '/' + vnode.type + '[' + k + ']'));
    });
    return [{ kind: 'el', tag: vnode.type, props: vnode.props || {}, children: kids }];
  }

  const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'defs', 'linearGradient', 'stop']);

  function setProp(el, key, val, prevVal, isSvg) {
    if (key === 'key' || key === 'children') return;
    if (key === 'ref') {
      if (typeof val === 'function') val(el);
      else if (val && typeof val === 'object') val.current = el;
      return;
    }
    if (key === 'style') {
      const prev = prevVal || {};
      const next = val || {};
      for (const k in prev) if (!(k in next)) el.style[k] = '';
      for (const k in next) {
        if (prev[k] !== next[k]) {
          const v = next[k];
          el.style[k] = typeof v === 'number' && !/^(opacity|zIndex|fontWeight|flex|flexGrow|flexShrink|lineHeight|order)$/.test(k) ? v + 'px' : (v == null ? '' : v);
        }
      }
      return;
    }
    if (key.startsWith('on') && typeof val === 'function') {
      const ev = key === 'onChange' && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.type !== 'checkbox' && el.type !== 'radio'
        ? 'input'
        : key.slice(2).toLowerCase();
      el.__handlers = el.__handlers || {};
      if (!el.__handlers[ev]) {
        el.addEventListener(ev, (e) => el.__handlers[ev] && el.__handlers[ev](e));
      }
      el.__handlers[ev] = val;
      return;
    }
    if (key.startsWith('on') && val == null) {
      const ev = key.slice(2).toLowerCase();
      if (el.__handlers) delete el.__handlers[ev];
      return;
    }
    if (key === 'className') {
      if (isSvg) el.setAttribute('class', val || '');
      else el.className = val || '';
      return;
    }
    if (key === 'value' && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
      const s = val == null ? '' : String(val);
      if (el.value !== s) el.value = s;
      return;
    }
    if (key === 'checked' && el.tagName === 'INPUT') {
      el.checked = Boolean(val);
      return;
    }
    if (key === 'disabled' || key === 'readOnly' || key === 'selected' || key === 'multiple') {
      el[key] = Boolean(val);
      return;
    }
    if (val === null || val === undefined || val === false) {
      el.removeAttribute(key);
    } else {
      el.setAttribute(key, val === true ? '' : String(val));
    }
  }

  function createDom(node, parentSvg) {
    if (node.kind === 'text') return document.createTextNode(node.text);
    const isSvg = parentSvg || SVG_TAGS.has(node.tag);
    const el = isSvg
      ? document.createElementNS('http://www.w3.org/2000/svg', node.tag)
      : document.createElement(node.tag);
    el.__vnode = node;
    for (const k in node.props) setProp(el, k, node.props[k], undefined, isSvg);
    for (const c of node.children) el.appendChild(createDom(c, isSvg));
    return el;
  }

  function patchChildren(parentEl, nextNodes, parentSvg) {
    const domChildren = Array.from(parentEl.childNodes);
    const maxLen = Math.max(domChildren.length, nextNodes.length);
    for (let i = 0; i < maxLen; i++) {
      const dom = domChildren[i];
      const next = nextNodes[i];
      if (!next) {
        if (dom) parentEl.removeChild(dom);
      } else if (!dom) {
        parentEl.appendChild(createDom(next, parentSvg));
      } else if (next.kind === 'text') {
        if (dom.nodeType === 3) {
          if (dom.nodeValue !== next.text) dom.nodeValue = next.text;
        } else {
          parentEl.replaceChild(createDom(next, parentSvg), dom);
        }
      } else {
        const prev = dom.__vnode;
        if (!prev || prev.kind !== 'el' || prev.tag !== next.tag) {
          parentEl.replaceChild(createDom(next, parentSvg), dom);
        } else {
          const isSvg = parentSvg || SVG_TAGS.has(next.tag);
          for (const k in prev.props) {
            if (!(k in next.props)) setProp(dom, k, undefined, prev.props[k], isSvg);
          }
          for (const k in next.props) {
            if (next.props[k] !== prev.props[k] || k === 'value' || k === 'checked' || k === 'style' || k.startsWith('on')) {
              setProp(dom, k, next.props[k], prev.props[k], isSvg);
            }
          }
          dom.__vnode = next;
          patchChildren(dom, next.children, isSvg);
        }
      }
    }
  }

  function renderRoot() {
    if (!rootRenderFn || !rootContainer) return;
    pendingEffects = [];
    const nodes = expand(rootRenderFn(), 'root');
    patchChildren(rootContainer, nodes, false);
    const effects = pendingEffects.slice();
    pendingEffects = [];
    for (const ef of effects) {
      if (typeof ef.rec.cleanups[ef.idx] === 'function') {
        try { ef.rec.cleanups[ef.idx](); } catch (_) {}
      }
      const cleanup = ef.fn();
      ef.rec.cleanups[ef.idx] = typeof cleanup === 'function' ? cleanup : null;
    }
  }

  // ── 模拟 DSH ModuleLoader 与 locale / slots 宿主 ─────────────────────────────
  let currentLang = 'zh';
  let loadedModule = null;
  let capturedRender = null;
  const localeDicts = {};

  window.__ModuleLoader__ = {
    load(entry) {
      loadedModule = entry.factory((name) => {
        if (name === 'react') return React;
        throw new Error('Unsupported module: ' + name);
      });
    },
  };

  // 加载同一份 client/index.js
  const script = document.createElement('script');
  script.src = '/codex2dsh/client.js';
  script.onload = () => {
    if (!loadedModule || typeof loadedModule.apply !== 'function') {
      document.getElementById('app').textContent = '加载 client/index.js 失败';
      return;
    }
    const ctx = {
      get(key) {
        if (key === 'locale') {
          return {
            register(ns, dicts) { localeDicts[ns] = dicts; return () => {}; },
            bind(ns) {
              return (k) => (localeDicts[ns] && localeDicts[ns][currentLang] && localeDicts[ns][currentLang][k]) || (localeDicts[ns] && localeDicts[ns].zh && localeDicts[ns].zh[k]) || k;
            },
          };
        }
        return undefined;
      },
      effect(fn) { return fn(); },
      slots: {
        inject(slot, cb) {
          if (slot === 'settings.section') cb();
        },
        register(meta, render) {
          if (meta && meta.name === 'settings.section') capturedRender = render;
          return () => {};
        },
      },
    };
    loadedModule.apply(ctx);
    rootContainer = document.getElementById('app');
    rootContainer.innerHTML = '';
    rootRenderFn = () => (capturedRender ? capturedRender({ close: () => {} }) : null);
    renderRoot();
  };
  document.head.appendChild(script);

  // 主题与语言切换
  const themeBtn = document.getElementById('toggle-theme');
  const langBtn = document.getElementById('toggle-lang');
  const syncThemeBtn = () => {
    const dark = document.body.hasAttribute('data-ds-dark-theme');
    themeBtn.textContent = dark ? '切换亮色' : '切换暗色';
  };
  if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    document.body.setAttribute('data-ds-dark-theme', 'true');
  }
  syncThemeBtn();
  themeBtn.addEventListener('click', () => {
    if (document.body.hasAttribute('data-ds-dark-theme')) document.body.removeAttribute('data-ds-dark-theme');
    else document.body.setAttribute('data-ds-dark-theme', 'true');
    syncThemeBtn();
  });
  langBtn.addEventListener('click', () => {
    currentLang = currentLang === 'zh' ? 'en' : 'zh';
    renderRoot();
  });
})();
</script>
</body>
</html>`
}

/**
 * 启动本地独立 Web UI 服务器（默认绑定 127.0.0.1，避免局域网暴露）。
 */
export function startStandaloneUiServer({ port = 3456, host = '127.0.0.1', codexHome, dshHome, ledgerDir } = {}) {
  const routes = new Map()
  const fakeWs = {
    register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }
  registerPanelRoutes(null, fakeWs, ledgerDir, {
    standalone: true,
    defaultCodexHome: codexHome,
    defaultDshHome: dshHome,
  })

  const server = createServer(async (req, res) => {
    const rawUrl = req.url || '/'
    const pathname = rawUrl.split('?')[0]

    if (pathname === '/' || pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(renderStandaloneHtml({ codexHome, dshHome }))
      return
    }
    if (pathname === '/codex2dsh/client.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' })
      res.end(readFileSync(clientJsPath, 'utf8'))
      return
    }
    const route = routes.get(pathname)
    if (route) {
      await route.handler(req, res)
      return
    }
    res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ ok: false, error: `Not Found: ${pathname}` }))
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const addr = server.address()
      const actualPort = typeof addr === 'object' && addr ? addr.port : port
      resolve({
        server,
        url: `http://${host}:${actualPort}`,
        port: actualPort,
        close: () => new Promise((r) => server.close(() => r())),
      })
    })
  })
}
