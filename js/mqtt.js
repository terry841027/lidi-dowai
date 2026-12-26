// 極簡 MQTT 3.1.1 客戶端（WebSocket、QoS 0），只做「訂閱一個主題、收發訊息、自動重連」。
const enc = new TextEncoder();

function str(s) {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
}

function packet(type, ...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const head = [type];
  let n = len;
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n) b |= 128;
    head.push(b);
  } while (n);
  const out = new Uint8Array(head.length + len);
  out.set(head);
  let at = head.length;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const MAX_BUFFER = 64 * 1024;
const KEEPALIVE = 30;

export class Relay {
  constructor(url, topic, { onMessage, onState }) {
    Object.assign(this, { url, topic, onMessage, onState });
    this.ready = false;
    this.closed = false;
    this.tries = 0;
    this.connect();
  }

  connect() {
    if (this.closed) return;
    clearTimeout(this.retry);
    let ws;
    try { ws = new WebSocket(this.url, 'mqtt'); } catch { this.later(); return; }
    this.ws = ws;
    this.buf = new Uint8Array(0);
    ws.binaryType = 'arraybuffer';
    // 有些行動網路會讓連線卡住不報錯，所以自己設逾時。
    this.guard = setTimeout(() => this.drop(ws), 10000);
    ws.onopen = () => {
      const id = 'ld' + crypto.randomUUID().replaceAll('-', '').slice(0, 20);
      ws.send(packet(0x10, [...str('MQTT'), 4, 2, 0, KEEPALIVE], str(id)));
    };
    ws.onmessage = (e) => { if (ws === this.ws) this.feed(new Uint8Array(e.data)); };
    ws.onclose = () => this.drop(ws);
  }

  feed(chunk) {
    this.lastSeen = Date.now();
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf);
    b.set(chunk, this.buf.length);
    let at = 0;
    while (at + 2 <= b.length) {
      let len = 0, mul = 1, i = at + 1, more = true;
      while (more && i < b.length && i < at + 5) {
        len += (b[i] & 127) * mul;
        mul *= 128;
        more = (b[i++] & 128) !== 0;
      }
      if (more && i >= at + 5) return this.drop(this.ws);
      if (more || i + len > b.length) break;
      this.handle(b[at], b.subarray(i, i + len));
      at = i + len;
    }
    this.buf = b.slice(at);
    if (this.buf.length > MAX_BUFFER) this.drop(this.ws);
  }

  handle(head, body) {
    const type = head >> 4;
    if (type === 2) {
      if (body[1] !== 0) return this.drop(this.ws);
      this.ws.send(packet(0x82, [0, 1], str(this.topic), [0]));
    } else if (type === 9) {
      if (body[2] === 0x80) return this.drop(this.ws);
      clearTimeout(this.guard);
      this.ready = true;
      this.tries = 0;
      this.ping = setInterval(() => {
        if (Date.now() - this.lastSeen > KEEPALIVE * 2000) return this.drop(this.ws);
        this.ws.send(packet(0xc0));
      }, KEEPALIVE * 500);
      this.onState();
    } else if (type === 3) {
      const skip = 2 + (body[0] << 8 | body[1]) + ((head & 6) ? 2 : 0);
      this.onMessage(body.slice(skip));
    }
  }

  publish(bytes) {
    if (this.ready && this.ws.readyState === 1) this.ws.send(packet(0x30, str(this.topic), bytes));
  }

  drop(ws) {
    if (!ws || ws !== this.ws) return;
    this.ws = null;
    this.ready = false;
    clearTimeout(this.guard);
    clearInterval(this.ping);
    ws.onclose = ws.onmessage = ws.onopen = null;
    ws.close();
    if (!this.closed) { this.onState(); this.later(); }
  }

  later() {
    const wait = Math.min(15000, 800 * 2 ** this.tries++) * (0.7 + Math.random() * 0.6);
    this.retry = setTimeout(() => this.connect(), wait);
  }

  close() {
    this.closed = true;
    clearTimeout(this.retry);
    if (this.ready) this.ws.send(packet(0xe0));
    this.drop(this.ws);
  }
}
