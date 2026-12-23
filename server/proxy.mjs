import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';

// 出站代理：默认「直连」，可选 HTTP/HTTPS 代理或 SOCKS5 代理。
// 只依赖 Node 内置模块：先与代理建立隧道（CONNECT / SOCKS5），
// 再把隧道 socket 交给 http/https 客户端，因此不需要第三方 dispatcher。

const MAX_REDIRECTS = 5;
const TUNNEL_TIMEOUT_MS = 15_000;

export const DEFAULT_PROXY = {
  mode: 'direct', // direct | http | https | socks5
  host: '',
  port: 0,
  username: '',
  password: '',
};

const protocols = ['direct', 'http', 'https', 'socks5'];

/** 把任意输入收敛成合法的代理配置（非法值回落到直连） */
export function normalizeProxy(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const mode = protocols.includes(String(raw.mode)) ? String(raw.mode) : 'direct';
  if (mode === 'direct') return { ...DEFAULT_PROXY };
  const host = String(raw.host || '').trim();
  const port = Math.trunc(Number(raw.port) || 0);
  if (!host || !(port > 0 && port <= 65535)) return { ...DEFAULT_PROXY };
  return {
    mode,
    host,
    port,
    username: String(raw.username || ''),
    password: String(raw.password || ''),
  };
}

/** 人类可读的出口描述，用于监控页展示「这次请求走了哪条线路」 */
export function describeProxy(proxy) {
  const p = normalizeProxy(proxy);
  if (p.mode === 'direct') return { mode: 'direct', label: '本机直连', host: '', port: 0 };
  const auth = p.username ? `${p.username}@` : '';
  return { mode: p.mode, label: `${p.mode}://${auth}${p.host}:${p.port}`, host: p.host, port: p.port };
}

function basicAuth(username, password) {
  return 'Basic ' + Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
}

/** 读满 HTTP 头（到 \r\n\r\n），返回剩余数据以便继续复用 socket */
function readUntil(socket, marker, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      cleanup();
      socket.destroy();
      reject(new Error('代理连接超时'));
    }, timeoutMs);
    const onData = (chunk) => {
      buffer += chunk.toString('latin1');
      const idx = buffer.indexOf(marker);
      if (idx < 0) {
        if (buffer.length > 64 * 1024) {
          cleanup();
          socket.destroy();
          reject(new Error('代理响应头过大'));
        }
        return;
      }
      cleanup();
      resolve({ head: buffer.slice(0, idx), rest: buffer.slice(idx + marker.length) });
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('代理连接被关闭'));
    };
    function cleanup() {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    }
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

async function connectSocket(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('代理连接超时'));
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.removeAllListeners('error');
      socket.on('error', () => {});
      resolve(socket);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/** HTTP/HTTPS 代理：用 CONNECT 建隧道，http 目标同样适用 */
async function httpTunnel(proxy, targetHost, targetPort, timeoutMs) {
  const socket = await connectSocket(proxy.host, proxy.port, timeoutMs);
  const lines = [
    `CONNECT ${targetHost}:${targetPort} HTTP/1.1`,
    `Host: ${targetHost}:${targetPort}`,
  ];
  if (proxy.username) lines.push(`Proxy-Authorization: ${basicAuth(proxy.username, proxy.password)}`);
  socket.write(lines.join('\r\n') + '\r\n\r\n');
  const { head } = await readUntil(socket, '\r\n\r\n', timeoutMs);
  const status = Number(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(head)?.[1]);
  if (status !== 200) {
    socket.destroy();
    throw new Error(`代理拒绝建隧道（HTTP ${status || '未知'}）`);
  }
  return socket;
}

/** SOCKS5：无认证或用户名/密码认证（RFC 1928 / 1929） */
async function socksTunnel(proxy, targetHost, targetPort, timeoutMs) {
  const socket = await connectSocket(proxy.host, proxy.port, timeoutMs);
  const withAuth = !!proxy.username;
  socket.write(Buffer.from(withAuth ? [0x05, 0x02, 0x00, 0x02] : [0x05, 0x01, 0x00]));
  const greeting = await readBytes(socket, 2, timeoutMs);
  if (greeting[0] !== 0x05) {
    socket.destroy();
    throw new Error('SOCKS5 代理握手失败');
  }
  if (greeting[1] === 0x02) {
    const user = Buffer.from(proxy.username, 'utf8');
    const pass = Buffer.from(proxy.password, 'utf8');
    const auth = Buffer.concat([Buffer.from([0x01, user.length]), user, Buffer.from([pass.length]), pass]);
    socket.write(auth);
    const reply = await readBytes(socket, 2, timeoutMs);
    if (reply[1] !== 0x00) {
      socket.destroy();
      throw new Error('SOCKS5 代理认证失败');
    }
  } else if (greeting[1] !== 0x00) {
    socket.destroy();
    throw new Error('SOCKS5 代理不接受当前认证方式');
  }
  const hostBuf = Buffer.from(targetHost, 'utf8');
  const request = Buffer.concat([
    Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]),
    hostBuf,
    Buffer.from([(targetPort >> 8) & 0xff, targetPort & 0xff]),
  ]);
  socket.write(request);
  const header = await readBytes(socket, 4, timeoutMs);
  if (header[1] !== 0x00) {
    socket.destroy();
    throw new Error(`SOCKS5 连接被拒绝（代码 ${header[1]}）`);
  }
  const atyp = header[3];
  if (atyp === 0x01) await readBytes(socket, 4 + 2, timeoutMs);
  else if (atyp === 0x04) await readBytes(socket, 16 + 2, timeoutMs);
  else if (atyp === 0x03) {
    const len = await readBytes(socket, 1, timeoutMs);
    await readBytes(socket, len[0] + 2, timeoutMs);
  }
  return socket;
}

function readBytes(socket, count, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buffer = Buffer.alloc(0);
    const timer = setTimeout(() => {
      cleanup();
      socket.destroy();
      reject(new Error('代理响应超时'));
    }, timeoutMs);
    const onData = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length >= count) {
        cleanup();
        resolve(buffer.subarray(0, count));
      }
    };
    const onError = (error) => { cleanup(); reject(error); };
    const onClose = () => { cleanup(); reject(new Error('代理连接被关闭')); };
    function cleanup() {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    }
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

export async function openTunnel(proxy, targetUrl, timeoutMs = TUNNEL_TIMEOUT_MS) {
  const url = new URL(targetUrl);
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  const p = normalizeProxy(proxy);
  if (p.mode === 'socks5') return socksTunnel(p, url.hostname, port, timeoutMs);
  return httpTunnel(p, url.hostname, port, timeoutMs);
}

function decodeBody(buffer, encoding) {
  const enc = String(encoding || '').toLowerCase().trim();
  try {
    if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(buffer);
    if (enc === 'deflate') return zlib.inflateSync(buffer, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
    if (enc === 'br') return zlib.brotliDecompressSync(buffer);
  } catch { /* 解压失败时按原始字节返回，交由上层判定 */ }
  return buffer;
}

function requestOnce(url, options, socket) {
  const target = new URL(url);
  const isHttps = target.protocol === 'https:';
  return new Promise((resolve, reject) => {
    const headers = { ...(options.headers || {}) };
    const maxBytes = options.maxBytes || 8 * 1024 * 1024;
    let connection = socket;
    if (isHttps) {
      connection = tls.connect({ socket, servername: target.hostname, ALPNProtocols: ['http/1.1'] });
      connection.on('error', () => {});
    }
    const requestOptions = {
      method: options.method || 'GET',
      headers,
      path: target.pathname + (target.search || ''),
      host: target.hostname,
      port: Number(target.port) || (isHttps ? 443 : 80),
      protocol: isHttps ? 'https:' : 'http:',
      createConnection: () => connection,
      agent: false,
    };
    const client = isHttps ? https : http;
    const req = client.request(requestOptions, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          req.destroy();
          reject(new Error('上游响应超过允许大小'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const body = decodeBody(Buffer.concat(chunks), res.headers['content-encoding']);
        resolve({ status: res.statusCode || 0, headers: res.headers, text: body.toString('utf8') });
      });
      res.on('error', reject);
    });
    req.setTimeout(options.timeoutMs || 20_000, () => {
      req.destroy(new Error('请求超时'));
    });
    req.on('error', reject);
    if (options.body != null) req.write(options.body);
    req.end();
  });
}

/**
 * 走代理取回文本。会自动跟随重定向，返回 { status, text, headers, url }。
 * 调用方负责限流（gate）与错误语义。
 */
export async function proxyRequestText(url, options = {}, proxy) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const socket = await openTunnel(proxy, current, options.timeoutMs);
    let result;
    try {
      result = await requestOnce(current, options, socket);
    } finally {
      try { socket.destroy(); } catch { /* ignore */ }
    }
    const location = result.headers?.location;
    if (result.status >= 300 && result.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    return { ...result, url: current };
  }
  throw new Error('重定向次数过多');
}
