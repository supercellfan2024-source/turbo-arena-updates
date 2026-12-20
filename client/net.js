// Thin WebSocket client with automatic reconnect and session resume.
import { PROTOCOL } from '/shared/constants.js';
export class Net {
  constructor(onMessage, onState, defaultServer = '') {
    this.defaultServer = defaultServer;
    this.onMessage = onMessage; this.onState = onState; this.queue = []; this.ping = 0;
    this.server = this.loadServer(); this.token = this.load(); this.connect();
    setInterval(() => this.send({ t: 'ping', c: performance.now() }), 2000);
  }
  // Which server to play on: empty = the one that served this page (this PC), or a friend's address.
  loadServer() { try { const s = localStorage.getItem('turbo.server'); return s === null ? this.defaultServer : s === 'local' ? '' : s; } catch { return this.defaultServer; } }
  static wsUrl(addr) {
    if (!addr) return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    let a = addr.trim().replace(/\/+$/, '').replace(/\/ws$/, '');
    if (!/^[a-z]+:\/\//i.test(a)) a = (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?$/.test(a) ? 'http://' : 'https://') + a;
    return a.replace(/^http/i, 'ws') + '/ws';
  }
  static valid(addr) { try { const u = new URL(Net.wsUrl(addr).replace(/^ws/, 'http')); return /^[\w.-]+$/.test(u.hostname); } catch { return false; } }
  setServer(addr, remember = true) {
    addr = (addr || '').trim();
    if (remember) try { localStorage.setItem('turbo.server', addr || 'local'); } catch {}
    this.server = addr; this.kicked = false; this.token = this.load();
    this.ws.onclose = null; this.ws.close(); this.onState(false); this.connect();
  }
  // forget the choice and go back to the game's own default server
  useDefault() { try { localStorage.removeItem('turbo.server'); } catch {} this.setServer(this.defaultServer, false); }
  key() { return 'turbo.token' + (this.server ? '@' + this.server : ''); }
  load() { try { return sessionStorage.getItem(this.key()) || localStorage.getItem(this.key()); } catch { return null; } }
  // sessionStorage keeps each tab's own account, localStorage survives a restart
  save(token) {
    this.token = token;
    try { for (const s of [sessionStorage, localStorage]) token ? s.setItem(this.key(), token) : s.removeItem(this.key()); } catch {}
  }
  connect() {
    let ws; try { ws = this.ws = new WebSocket(Net.wsUrl(this.server)); } catch { this.onState(false); return setTimeout(() => this.connect(), 3000); }
    ws.onopen = () => {
      this.onState(true);
      this.send({ t: 'hello', v: PROTOCOL });
      if (this.token && !this.kicked) this.send({ t: 'resume', token: this.token });
    };
    ws.onclose = () => { this.onState(false); if (!this.kicked && this.ws === ws) setTimeout(() => this.connect(), 1500); };
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'pong') { this.ping = Math.round(performance.now() - m.c); return; }
      if (m.t === 'auth') this.save(m.token);
      if (m.t === 'loggedOut' || m.t === 'error' && m.req === 'resume') this.save(null);
      if (m.t === 'kicked') { this.kicked = true; }
      this.onMessage(m);
    };
  }
  get open() { return this.ws?.readyState === 1; }
  send(m) { if (this.open) this.ws.send(JSON.stringify(m)); }
}
