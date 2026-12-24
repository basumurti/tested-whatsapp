import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import type { WhatsAppState } from '../../types.ts';
import type { InboundWhatsAppPayload } from './types.ts';

/**
 * Modular Baileys Adapter (src/server/whatsapp/baileysAdapter.ts)
 *
 * - Menggunakan `@whiskeysockets/baileys` dari dependencies proyek.
 * - Sesi tersimpan permanen di WA_SESSION_DIR (di-gitignore).
 * - Auto-reconnect dengan jeda aman.
 * - Mendukung teks, lokasi, dan gambar masuk (dengan batas ukuran aman 5 MB).
 * - Tanpa fitur blast/broadcast massal — hanya membalas chat aktif.
 */

const MAX_INBOUND_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

const noop = () => {};

interface SilentLogger {
  level: string;
  child: () => SilentLogger;
  trace: () => void;
  debug: () => void;
  info: () => void;
  warn: () => void;
  error: () => void;
  fatal: () => void;
}

function createSilentLogger(): SilentLogger {
  const logger: SilentLogger = {
    level: 'silent',
    child: () => logger,
    trace: noop,
    debug: noop,
    info: noop,
    warn: noop,
    error: noop,
    fatal: noop,
  };
  return logger;
}

type OnInboundFn = (payload: InboundWhatsAppPayload) => void;
type OnStateChangeFn = (state: WhatsAppState) => void;

interface DynamicSocket {
  ev: {
    on(event: string, listener: (...args: unknown[]) => void): void;
  };
  user?: { id?: string };
  sendMessage(jid: string, content: Record<string, unknown>): Promise<unknown>;
  logout?(): Promise<void>;
  end?(err?: Error): void;
}

interface RawWaMessage {
  key?: { remoteJid?: string; fromMe?: boolean };
  pushName?: string;
  message?: Record<string, unknown>;
}

function unwrapMessageContent(raw?: Record<string, unknown>): Record<string, unknown> {
  let msg = raw || {};
  for (let depth = 0; depth < 4; depth++) {
    const ephemeral = (msg.ephemeralMessage as { message?: Record<string, unknown> } | undefined)?.message;
    if (ephemeral) {
      msg = ephemeral;
      continue;
    }
    const viewOnce = (msg.viewOnceMessage as { message?: Record<string, unknown> } | undefined)?.message;
    if (viewOnce) {
      msg = viewOnce;
      continue;
    }
    const viewOnceV2 = (msg.viewOnceMessageV2 as { message?: Record<string, unknown> } | undefined)?.message;
    if (viewOnceV2) {
      msg = viewOnceV2;
      continue;
    }
    break;
  }
  return msg;
}

function sanitizeImageMime(rawMime?: unknown): string {
  const clean = typeof rawMime === 'string' ? rawMime.split(';')[0].trim().toLowerCase() : '';
  return ALLOWED_IMAGE_MIMES.has(clean) ? clean : 'image/jpeg';
}

function parseDataUrl(dataUrl: string): { buffer: Buffer; mimetype: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return {
      mimetype: sanitizeImageMime(match[1]),
      buffer: Buffer.from(match[2], 'base64'),
    };
  }
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  return {
    mimetype: 'image/png',
    buffer: Buffer.from(base64, 'base64'),
  };
}

export class BaileysAdapter {
  private socket: DynamicSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingCredsSave: Promise<void> | null = null;
  private openingSocket = false;
  private sessionEpoch = 0;
  private sessionDir: string;
  private state: WhatsAppState;
  private onInbound: OnInboundFn;
  private onStateChange: OnStateChangeFn;
  private manuallyDisconnected = false;

  constructor(onInbound: OnInboundFn, onStateChange: OnStateChangeFn) {
    this.onInbound = onInbound;
    this.onStateChange = onStateChange;
    this.sessionDir = path.resolve(
      process.cwd(),
      process.env.WA_SESSION_DIR || './wa-session'
    );
    this.state = {
      mode: 'standby',
      connected: false,
      connecting: false,
      statusText: 'Siaga (belum ditautkan ke WhatsApp)',
      phoneNumber: null,
      qrDataUrl: null,
      baileysInstalled: false,
      sessionDir: this.sessionDir,
      lastError: null,
      updatedAt: new Date().toISOString(),
    };
  }

  getState(): WhatsAppState {
    return { ...this.state };
  }

  private setState(patch: Partial<WhatsAppState>): void {
    this.state = {
      ...this.state,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.onStateChange(this.getState());
  }

  private clearSessionFiles(): void {
    this.pendingCredsSave = null;
    try {
      if (fs.existsSync(this.sessionDir)) {
        fs.rmSync(this.sessionDir, { recursive: true, force: true });
      }
    } catch {
      // Fallback: remove entries individually if directory handle is busy
      try {
        for (const entry of fs.readdirSync(this.sessionDir)) {
          fs.rmSync(path.join(this.sessionDir, entry), { recursive: true, force: true });
        }
      } catch (innerErr) {
        console.error('[wa] Gagal membersihkan folder sesi:', innerErr);
      }
    }
    try {
      fs.mkdirSync(this.sessionDir, { recursive: true });
    } catch (mkdirErr) {
      console.error('[wa] Gagal membuat ulang folder sesi:', mkdirErr);
    }
  }

  private async loadBaileys(): Promise<Record<string, unknown> | null> {
    try {
      const moduleName = '@whiskeysockets/baileys';
      const mod = (await import(/* @vite-ignore */ moduleName)) as Record<string, unknown>;
      return mod;
    } catch {
      return null;
    }
  }

  async checkInstalled(): Promise<boolean> {
    const mod = await this.loadBaileys();
    const installed = Boolean(mod);
    if (installed !== this.state.baileysInstalled) {
      this.setState({ baileysInstalled: installed });
    }
    return installed;
  }

  async connect(isInternalRestart = false): Promise<WhatsAppState> {
    if (this.openingSocket || this.state.connected) {
      return this.getState();
    }
    if (!isInternalRestart && this.state.connecting && this.socket) {
      return this.getState();
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.manuallyDisconnected = false;
    this.openingSocket = true;
    const epoch = ++this.sessionEpoch;

    const mod = await this.loadBaileys();
    if (epoch !== this.sessionEpoch) {
      return this.getState();
    }
    if (!mod) {
      this.openingSocket = false;
      this.setState({
        mode: 'standby',
        baileysInstalled: false,
        connecting: false,
        connected: false,
        qrDataUrl: null,
        statusText: 'Mode Siaga — pasang @whiskeysockets/baileys di PC toko untuk QR nyata',
        lastError:
          'Paket @whiskeysockets/baileys belum terpasang. Jalankan: npm install',
      });
      return this.getState();
    }

    if (!fs.existsSync(this.sessionDir)) {
      fs.mkdirSync(this.sessionDir, { recursive: true });
    }

    this.setState({
      mode: 'baileys',
      baileysInstalled: true,
      connecting: true,
      lastError: null,
      statusText: isInternalRestart
        ? 'QR berhasil discan. Menyelesaikan koneksi WhatsApp...'
        : 'Menghubungkan ke WhatsApp...',
    });

    try {
      const makeWASocket = (mod.makeWASocket || mod.default) as (
        cfg: Record<string, unknown>
      ) => DynamicSocket;
      const useMultiFileAuthState = mod.useMultiFileAuthState as (
        dir: string
      ) => Promise<{ state: unknown; saveCreds: () => Promise<void> }>;
      const downloadMediaMessage = mod.downloadMediaMessage as
        | ((
            message: RawWaMessage,
            type: 'buffer' | 'stream',
            options: Record<string, unknown>
          ) => Promise<Buffer>)
        | undefined;
      const DisconnectReason = (mod.DisconnectReason || {}) as Record<string, number>;
      const silentLogger = createSilentLogger();

      const { state: authState, saveCreds } = await useMultiFileAuthState(this.sessionDir);
      if (epoch !== this.sessionEpoch) {
        return this.getState();
      }

      const sock = makeWASocket({
        auth: authState,
        markOnlineOnConnect: false,
        logger: silentLogger,
      });

      this.socket = sock;
      this.openingSocket = false;

      sock.ev.on('creds.update', () => {
        if (epoch !== this.sessionEpoch) return;
        const p = saveCreds().catch((err) => console.error('[wa] Gagal simpan creds:', err));
        this.pendingCredsSave = p.then(() => undefined);
      });

      sock.ev.on('connection.update', (rawUpdate: unknown) => {
        if (epoch !== this.sessionEpoch) return;
        const update = (rawUpdate || {}) as {
          connection?: string;
          qr?: string;
          lastDisconnect?: { error?: { message?: string; output?: { statusCode?: number } } };
        };

        if (update.qr) {
          QRCode.toDataURL(update.qr, { width: 280, margin: 2 })
            .then((qrDataUrl) => {
              if (epoch !== this.sessionEpoch) return;
              this.setState({
                connecting: true,
                connected: false,
                qrDataUrl,
                lastError: null,
                statusText: 'Scan kode QR dari HP WhatsApp toko',
              });
            })
            .catch(() => {});
        }

        if (update.connection === 'open') {
          const phone = sock.user?.id ? sock.user.id.split(':')[0] : null;
          this.setState({
            connected: true,
            connecting: false,
            qrDataUrl: null,
            phoneNumber: phone,
            lastError: null,
            statusText: phone ? `Terhubung (+${phone})` : 'Terhubung ke WhatsApp',
          });
        }

        if (update.connection === 'close') {
          const code = update.lastDisconnect?.error?.output?.statusCode;
          const isRestartRequired = code === (DisconnectReason.restartRequired ?? 515);
          const isLoggedOut = code === (DisconnectReason.loggedOut ?? 401);
          const isReplaced = code === (DisconnectReason.connectionReplaced ?? 440);
          const isBadSession = code === (DisconnectReason.badSession ?? 500);
          const disconnectReason = update.lastDisconnect?.error?.message || null;

          // Ignore close events from stale sockets that have already been replaced
          if (this.socket !== sock) {
            return;
          }
          this.socket = null;

          // Code 515 is a normal WhatsApp handshake restart right after scanning the QR code
          if (isRestartRequired && !this.manuallyDisconnected) {
            this.setState({
              connected: false,
              connecting: true,
              qrDataUrl: null,
              lastError: null,
              statusText: 'QR berhasil discan. Menyelesaikan koneksi WhatsApp...',
            });
            const waitForCreds = this.pendingCredsSave || Promise.resolve();
            waitForCreds.finally(() => {
              if (this.manuallyDisconnected || epoch !== this.sessionEpoch) return;
              if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
              this.reconnectTimer = setTimeout(() => {
                if (this.manuallyDisconnected || epoch !== this.sessionEpoch) return;
                this.connect(true).catch((err) => {
                  console.error('[wa] Gagal menyambung ulang setelah pairing:', err);
                });
              }, 500);
            });
            return;
          }

          if (this.manuallyDisconnected) {
            this.setState({
              connected: false,
              connecting: false,
              qrDataUrl: null,
              lastError: null,
              statusText: 'Diputuskan oleh admin',
            });
            return;
          }

          if (isLoggedOut) {
            const waitForCreds = this.pendingCredsSave || Promise.resolve();
            waitForCreds.finally(() => {
              if (epoch !== this.sessionEpoch) return;
              this.clearSessionFiles();
              this.setState({
                connected: false,
                connecting: false,
                qrDataUrl: null,
                phoneNumber: null,
                lastError: 'Sesi lama sudah dibersihkan otomatis. Klik "Masuk Ulang (Scan QR Baru)".',
                statusText: 'Sesi keluar. Siap scan QR baru.',
              });
            });
            return;
          }

          if (isReplaced) {
            this.setState({
              connected: false,
              connecting: false,
              qrDataUrl: null,
              lastError: 'Sesi WhatsApp digantikan oleh koneksi lain.',
              statusText: 'Koneksi digantikan. Tautkan ulang lewat QR baru.',
            });
            return;
          }

          console.warn(
            `[wa] Koneksi terputus (kode ${code ?? 'unknown'}): ${disconnectReason || 'tanpa detail'}`
          );

          this.setState({
            connected: false,
            connecting: false,
            qrDataUrl: null,
            lastError: isBadSession
              ? 'File sesi WhatsApp bermasalah. Klik "Reset Sesi & QR Baru" untuk masuk lagi.'
              : disconnectReason,
            statusText: isBadSession
              ? 'File sesi bermasalah. Siap reset & scan QR baru.'
              : 'Koneksi terputus, mencoba sambung ulang...',
          });

          if (!isBadSession) {
            if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => {
              if (this.manuallyDisconnected || epoch !== this.sessionEpoch) return;
              this.connect(true).catch(() => {});
            }, 5000);
          }
        }
      });

      sock.ev.on('messages.upsert', (rawUpsert: unknown) => {
        if (epoch !== this.sessionEpoch) return;
        const upsert = (rawUpsert || {}) as {
          type?: string;
          messages?: RawWaMessage[];
        };

        if (upsert.type && upsert.type !== 'notify') return;

        for (const m of upsert.messages || []) {
          if (!m.key || m.key.fromMe) continue;
          const jid = m.key.remoteJid || '';
          if (!jid.endsWith('@s.whatsapp.net')) continue;
          const phone = jid.replace('@s.whatsapp.net', '');
          const msg = unwrapMessageContent(m.message);

          const text =
            typeof msg.conversation === 'string'
              ? msg.conversation
              : typeof (msg.extendedTextMessage as { text?: string } | undefined)?.text === 'string'
              ? (msg.extendedTextMessage as { text: string }).text
              : '';

          const loc = (msg.locationMessage || msg.liveLocationMessage) as
            | { degreesLatitude?: number; degreesLongitude?: number; name?: string; address?: string }
            | undefined;

          const img = msg.imageMessage as
            | { caption?: string; mimetype?: string }
            | undefined;

          if (img) {
            const caption = typeof img.caption === 'string' ? img.caption.trim() : '';
            const mimetype = sanitizeImageMime(img.mimetype);
            if (downloadMediaMessage) {
              downloadMediaMessage(m, 'buffer', {})
                .then((buffer) => {
                  if (!buffer || buffer.length === 0) {
                    this.onInbound({
                      phone,
                      displayName: m.pushName,
                      msgType: 'image',
                      body: caption || 'Gambar masuk gagal diunduh (file kosong).',
                      mediaDataUrl: null,
                      mediaCaption: caption || null,
                    });
                    return;
                  }
                  if (buffer.length > MAX_INBOUND_IMAGE_BYTES) {
                    this.onInbound({
                      phone,
                      displayName: m.pushName,
                      msgType: 'image',
                      body: caption
                        ? `${caption} (gambar terlalu besar > 5 MB)`
                        : 'Pelanggan mengirim gambar > 5 MB (tidak disimpan lokal).',
                      mediaDataUrl: null,
                      mediaCaption: caption || null,
                    });
                    return;
                  }
                  const dataUrl = `data:${mimetype};base64,${buffer.toString('base64')}`;
                  this.onInbound({
                    phone,
                    displayName: m.pushName,
                    msgType: 'image',
                    body: caption || 'Foto dari pelanggan',
                    mediaDataUrl: dataUrl,
                    mediaCaption: caption || null,
                  });
                })
                .catch((err) => {
                  console.error('[wa] Gagal mengunduh gambar masuk:', err);
                  this.onInbound({
                    phone,
                    displayName: m.pushName,
                    msgType: 'image',
                    body: caption || 'Pelanggan mengirim gambar (gagal mengunduh media).',
                    mediaDataUrl: null,
                    mediaCaption: caption || null,
                  });
                });
            } else {
              this.onInbound({
                phone,
                displayName: m.pushName,
                msgType: 'image',
                body: caption || 'Pelanggan mengirim gambar.',
                mediaDataUrl: null,
                mediaCaption: caption || null,
              });
            }
          } else if (
            loc &&
            typeof loc.degreesLatitude === 'number' &&
            typeof loc.degreesLongitude === 'number'
          ) {
            const locLabel = [loc.name, loc.address].filter(Boolean).join(' — ');
            this.onInbound({
              phone,
              displayName: m.pushName,
              msgType: 'location',
              body: locLabel || 'Lokasi pelanggan',
              lat: loc.degreesLatitude,
              lng: loc.degreesLongitude,
            });
          } else if (text.trim()) {
            this.onInbound({
              phone,
              displayName: m.pushName,
              msgType: 'text',
              body: text.trim(),
            });
          }
        }
      });
    } catch (err) {
      if (epoch !== this.sessionEpoch) {
        return this.getState();
      }
      this.openingSocket = false;
      this.setState({
        connecting: false,
        connected: false,
        lastError: err instanceof Error ? err.message : 'Gagal menjalankan Baileys.',
        statusText: 'Gagal menghubungkan WhatsApp',
      });
    }

    return this.getState();
  }

  async resetAndReconnect(): Promise<WhatsAppState> {
    this.manuallyDisconnected = true;
    this.openingSocket = false;
    this.sessionEpoch++;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const oldSocket = this.socket;
    this.socket = null;
    if (oldSocket) {
      try {
        if (oldSocket.end) oldSocket.end();
      } catch {
        // ignore close errors
      }
    }

    if (this.pendingCredsSave) {
      await this.pendingCredsSave.catch(() => {});
    }

    this.clearSessionFiles();

    this.setState({
      connected: false,
      connecting: false,
      qrDataUrl: null,
      phoneNumber: null,
      lastError: null,
      statusText: 'Sesi lama dibersihkan. Menyiapkan QR baru...',
    });

    return this.connect(false);
  }

  async disconnect(logout = false): Promise<WhatsAppState> {
    this.manuallyDisconnected = true;
    this.openingSocket = false;
    this.sessionEpoch++;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const oldSocket = this.socket;
    this.socket = null;
    if (oldSocket) {
      try {
        if (logout && oldSocket.logout) await oldSocket.logout();
        else if (oldSocket.end) oldSocket.end();
      } catch {
        // ignore close errors
      }
    }
    if (logout) {
      if (this.pendingCredsSave) {
        await this.pendingCredsSave.catch(() => {});
      }
      this.clearSessionFiles();
    }
    this.setState({
      connected: false,
      connecting: false,
      qrDataUrl: null,
      phoneNumber: null,
      lastError: null,
      statusText: logout
        ? 'Sesi WhatsApp dikeluarkan. Klik "Masuk Ulang (Scan QR Baru)" untuk menautkan kembali.'
        : 'Diputuskan sementara oleh admin',
    });
    return this.getState();
  }

  async sendText(phone: string, text: string): Promise<'sent' | 'queued'> {
    if (!this.socket || !this.state.connected) {
      return 'queued';
    }
    const jid = `${phone}@s.whatsapp.net`;
    await this.socket.sendMessage(jid, { text });
    return 'sent';
  }

  async sendImage(phone: string, dataUrl: string, caption: string): Promise<'sent' | 'queued'> {
    if (!this.socket || !this.state.connected) {
      return 'queued';
    }
    const { buffer, mimetype } = parseDataUrl(dataUrl);
    const jid = `${phone}@s.whatsapp.net`;
    await this.socket.sendMessage(jid, {
      image: buffer,
      mimetype,
      caption,
    });
    return 'sent';
  }
}
