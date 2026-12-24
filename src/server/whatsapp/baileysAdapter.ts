import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import type { WhatsAppState } from '../../types.ts';
import type { InboundWhatsAppPayload } from './types.ts';

/**
 * Modular Baileys Adapter (src/server/whatsapp/baileysAdapter.ts)
 *
 * Dirancang agar:
 * - Di PC Windows toko: jalankan `npm install @whiskeysockets/baileys`
 *   lalu klik "Mulai / Tautkan QR" di halaman Pengaturan.
 * - Sesi tersimpan permanen di WA_SESSION_DIR (di-gitignore).
 * - Auto-reconnect dengan jeda aman.
 * - Tanpa fitur blast/broadcast massal — hanya membalas chat aktif.
 */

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

export class BaileysAdapter {
  private socket: DynamicSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionDir: string;
  private state: WhatsAppState;
  private onInbound: OnInboundFn;
  private onStateChange: OnStateChangeFn;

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

  async connect(): Promise<WhatsAppState> {
    if (this.state.connecting || this.state.connected) {
      return this.getState();
    }

    const mod = await this.loadBaileys();
    if (!mod) {
      this.setState({
        mode: 'standby',
        baileysInstalled: false,
        connecting: false,
        connected: false,
        qrDataUrl: null,
        statusText: 'Mode Siaga — pasang @whiskeysockets/baileys di PC toko untuk QR nyata',
        lastError:
          'Paket @whiskeysockets/baileys belum terpasang. Di PC toko jalankan: npm install @whiskeysockets/baileys',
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
      statusText: 'Menghubungkan ke WhatsApp...',
    });

    try {
      const makeWASocket = (mod.default || mod.makeWASocket) as (
        cfg: Record<string, unknown>
      ) => DynamicSocket;
      const useMultiFileAuthState = mod.useMultiFileAuthState as (
        dir: string
      ) => Promise<{ state: unknown; saveCreds: () => Promise<void> }>;
      const DisconnectReason = (mod.DisconnectReason || {}) as Record<string, number>;

      const { state: authState, saveCreds } = await useMultiFileAuthState(this.sessionDir);
      const sock = makeWASocket({
        auth: authState,
        printQRInTerminal: false,
        markOnlineOnConnect: false,
      });

      this.socket = sock;

      sock.ev.on('creds.update', () => {
        saveCreds().catch((err) => console.error('[wa] Gagal simpan creds:', err));
      });

      sock.ev.on('connection.update', (rawUpdate: unknown) => {
        const update = (rawUpdate || {}) as {
          connection?: string;
          qr?: string;
          lastDisconnect?: { error?: { output?: { statusCode?: number } } };
        };

        if (update.qr) {
          QRCode.toDataURL(update.qr, { width: 280, margin: 2 })
            .then((qrDataUrl) => {
              this.setState({
                connecting: true,
                connected: false,
                qrDataUrl,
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
          const loggedOut = code === (DisconnectReason.loggedOut ?? 401);
          this.socket = null;
          this.setState({
            connected: false,
            connecting: false,
            qrDataUrl: null,
            statusText: loggedOut
              ? 'Sesi keluar. Tautkan ulang lewat QR.'
              : 'Koneksi terputus, mencoba sambung ulang...',
          });

          if (!loggedOut) {
            if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => {
              this.connect().catch(() => {});
            }, 5000);
          }
        }
      });

      sock.ev.on('messages.upsert', (rawUpsert: unknown) => {
        const upsert = (rawUpsert || {}) as {
          messages?: Array<{
            key?: { remoteJid?: string; fromMe?: boolean };
            pushName?: string;
            message?: Record<string, unknown>;
          }>;
        };

        for (const m of upsert.messages || []) {
          if (!m.key || m.key.fromMe) continue;
          const jid = m.key.remoteJid || '';
          if (!jid.endsWith('@s.whatsapp.net')) continue;
          const phone = jid.replace('@s.whatsapp.net', '');
          const msg = m.message || {};

          const text =
            typeof msg.conversation === 'string'
              ? msg.conversation
              : typeof (msg.extendedTextMessage as { text?: string } | undefined)?.text === 'string'
              ? (msg.extendedTextMessage as { text: string }).text
              : '';

          const loc = msg.locationMessage as
            | { degreesLatitude?: number; degreesLongitude?: number }
            | undefined;

          if (loc && typeof loc.degreesLatitude === 'number' && typeof loc.degreesLongitude === 'number') {
            this.onInbound({
              phone,
              displayName: m.pushName,
              msgType: 'location',
              body: 'Lokasi pelanggan',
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
      this.setState({
        connecting: false,
        connected: false,
        lastError: err instanceof Error ? err.message : 'Gagal menjalankan Baileys.',
        statusText: 'Gagal menghubungkan WhatsApp',
      });
    }

    return this.getState();
  }

  async disconnect(logout = false): Promise<WhatsAppState> {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        if (logout && this.socket.logout) await this.socket.logout();
        else if (this.socket.end) this.socket.end();
      } catch {
        // ignore close errors
      }
      this.socket = null;
    }
    this.setState({
      connected: false,
      connecting: false,
      qrDataUrl: null,
      phoneNumber: null,
      statusText: 'Diputuskan oleh admin',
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
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const buffer = Buffer.from(base64, 'base64');
    const jid = `${phone}@s.whatsapp.net`;
    await this.socket.sendMessage(jid, {
      image: buffer,
      mimetype: 'image/png',
      caption,
    });
    return 'sent';
  }
}
