import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

export function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error(`未找到 Chrome，可通过 CHROME_BIN 指定路径。尝试过：${candidates.join(', ')}`);
  return found;
}

/** 托管 web/admin 构建产物，并把 /api 代理到 api 服务（与 scripts/smoke-web.mjs 同一套规则）。 */
export function createSiteServer(apiPort, root) {
  const webDist = path.join(root, 'apps/web/dist');
  const adminDist = path.join(root, 'apps/admin/dist');
  for (const dist of [webDist, adminDist]) {
    if (!fs.existsSync(path.join(dist, 'index.html'))) {
      throw new Error(`缺少构建产物：${dist}/index.html，请先运行 npm run build`);
    }
  }
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      const proxy = http.request(
        { host: '127.0.0.1', port: apiPort, path: url.pathname + url.search, method: req.method, headers: req.headers },
        (upstream) => {
          res.writeHead(upstream.statusCode ?? 502, upstream.headers);
          upstream.pipe(res);
        },
      );
      proxy.on('error', () => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'api unavailable' }));
      });
      req.pipe(proxy);
      return;
    }

    const isAdmin = url.pathname === '/admin' || url.pathname.startsWith('/admin/');
    const baseDir = isAdmin ? adminDist : webDist;
    const relative = isAdmin ? url.pathname.replace(/^\/admin\/?/, '') : url.pathname.replace(/^\//, '');
    let filePath = path.join(baseDir, relative || 'index.html');
    if (!filePath.startsWith(baseDir)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(baseDir, 'index.html');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 启动无头 Chrome 并打开调试端口，返回浏览器级 WebSocket 地址。 */
export async function launchChrome({ chromePath = findChrome(), userDataDir, port }) {
  const child = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-dev-shm-usage',
      ...(process.env.CI ? ['--no-sandbox'] : []),
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${port}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Chrome 提前退出：\n${output.slice(-2000)}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) {
        const body = await response.json();
        return {
          child,
          wsUrl: body.webSocketDebuggerUrl,
          output: () => output,
          stop() {
            if (child.exitCode !== null) return;
            try {
              child.kill('SIGTERM');
            } catch {
              // 已退出
            }
          },
        };
      }
    } catch {
      // 调试端口尚未就绪
    }
    await delay(120);
  }
  child.kill('SIGKILL');
  throw new Error(`Chrome 调试端口 ${port} 未就绪：\n${output.slice(-2000)}`);
}

/** Chrome DevTools Protocol 连接。 */
export class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (process.env.VIET_BROWSER_DEBUG && message.method === 'Runtime.exceptionThrown') {
        const exception = message.params.exceptionDetails.exception;
        process.stderr.write(`BROWSER EXCEPTION ${JSON.stringify({ description: exception?.description, text: message.params.exceptionDetails.text })}\n`);
      }
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(`CDP 错误 ${message.error.code}：${message.error.message}`));
        else resolve(message.result);
      }
    });
  }

  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error(`无法连接 Chrome 调试端口：${wsUrl}`)), { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`CDP 调用超时：${method}`));
      }, 30_000);
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // 已关闭
    }
  }
}

/** 一个浏览器标签页，支持导航、脚本求值、输入与点击。 */
export class Page {
  constructor(cdp, targetId, sessionId) {
    this.cdp = cdp;
    this.targetId = targetId;
    this.sessionId = sessionId;
  }

  static async create(cdp) {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const page = new Page(cdp, targetId, sessionId);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Network.enable');
    return page;
  }

  send(method, params) {
    return this.cdp.send(method, params, this.sessionId);
  }

  async navigate(url) {
    await this.send('Page.navigate', { url });
    await this.waitFor('document.readyState === "complete"', { timeoutMs: 30_000, label: `加载 ${url}` });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? '未知错误';
      throw new Error(`页面脚本执行失败：${detail}`);
    }
    return result.result.value;
  }

  /** 轮询到表达式为真或超时（不用固定 sleep）。 */
  async waitFor(expression, { timeoutMs = 15_000, label = expression } = {}) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await this.evaluate(`(() => { try { return Boolean(${expression}); } catch (err) { return false; } })()`);
      if (value) return value;
      await delay(50);
    }
    const state = await this.evaluate(`JSON.stringify({ url: location.href, focus: document.activeElement?.outerHTML?.slice(0,500), text: document.body.innerText.slice(-1200), error: document.querySelector('.admin-banner-err')?.textContent ?? '' })`);
    throw new Error(`等待超时（${label}）：${expression}\n页面状态：${state}`);
  }

  async text() {
    return this.evaluate('document.body.innerText');
  }

  async count(selector) {
    return this.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  }

  async setCookie(name, value, url) {
    const result = await this.send('Network.setCookie', { name, value, url });
    if (result && result.success === false) throw new Error(`设置 Cookie 失败：${name}`);
  }

  /** 用原生 setter 写值并派发 input 事件，React 才能感知。 */
  async typeInto(selector, value) {
    const ok = await this.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`找不到输入框：${selector}`);
  }

  async clickText(text, { selector = 'button' } = {}) {
    const ok = await this.evaluate(`(() => {
      const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((node) => (node.textContent || '').includes(${JSON.stringify(text)}));
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`找不到可点击元素：${selector} 含「${text}」`);
  }

  async close() {
    try {
      await this.cdp.send('Target.closeTarget', { targetId: this.targetId });
    } catch {
      // 目标可能已关闭
    }
  }
}
