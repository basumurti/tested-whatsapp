import type { ChatMessage, WhatsAppState } from '../../types.ts';
import { normalizeWaPhone } from '../../utils/parseWhatsAppOrder.ts';
import { getMessageById, recordMessage, updateMessageStatus } from '../db.ts';
import { BaileysAdapter } from './baileysAdapter.ts';
import type { InboundWhatsAppPayload, SendImagePayload, SendTextPayload } from './types.ts';

type BroadcastFn = (topic: 'chat' | 'whatsapp', action: string, meta?: { phone?: string }) => void;

class WhatsAppService {
  private adapter: BaileysAdapter;
  private broadcast: BroadcastFn = () => {};

  constructor() {
    this.adapter = new BaileysAdapter(
      (payload) => this.handleInbound(payload),
      () => this.broadcast('whatsapp', 'state_changed')
    );
  }

  setBroadcaster(fn: BroadcastFn): void {
    this.broadcast = fn;
  }

  async init(): Promise<void> {
    const installed = await this.adapter.checkInstalled();
    if (installed && process.env.WA_AUTO_CONNECT === 'true') {
      await this.adapter.connect();
    }
  }

  getState(): WhatsAppState {
    return this.adapter.getState();
  }

  async connect(): Promise<WhatsAppState> {
    return this.adapter.connect();
  }

  async resetAndReconnect(): Promise<WhatsAppState> {
    return this.adapter.resetAndReconnect();
  }

  async disconnect(logout = false): Promise<WhatsAppState> {
    return this.adapter.disconnect(logout);
  }

  handleInbound(payload: InboundWhatsAppPayload): ChatMessage {
    const saved = recordMessage({
      phone: normalizeWaPhone(payload.phone),
      displayName: payload.displayName,
      direction: 'in',
      msgType: payload.msgType,
      body: payload.body,
      mediaDataUrl: payload.mediaDataUrl,
      mediaCaption: payload.mediaCaption,
      lat: payload.lat,
      lng: payload.lng,
      status: 'received',
    });
    this.broadcast('chat', 'message_received', { phone: saved.phone });
    return saved;
  }

  async sendText(payload: SendTextPayload): Promise<ChatMessage> {
    const cleanPhone = normalizeWaPhone(payload.phone);
    let deliveryStatus: 'sent' | 'queued' | 'failed' = 'queued';
    let errorMessage: string | null = null;
    try {
      deliveryStatus = await this.adapter.sendText(cleanPhone, payload.text);
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Gagal mengirim pesan WhatsApp.';
    }
    const saved = recordMessage({
      phone: cleanPhone,
      direction: 'out',
      msgType: 'text',
      body: payload.text,
      status: deliveryStatus,
      errorMessage,
    });
    this.broadcast('chat', deliveryStatus === 'failed' ? 'message_failed' : 'message_sent', {
      phone: cleanPhone,
    });
    return saved;
  }

  async sendImage(payload: SendImagePayload): Promise<ChatMessage> {
    const cleanPhone = normalizeWaPhone(payload.phone);
    let deliveryStatus: 'sent' | 'queued' | 'failed' = 'queued';
    let errorMessage: string | null = null;
    try {
      deliveryStatus = await this.adapter.sendImage(
        cleanPhone,
        payload.dataUrl,
        payload.caption
      );
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Gagal mengirim gambar WhatsApp.';
    }
    const saved = recordMessage({
      phone: cleanPhone,
      direction: 'out',
      msgType: 'image',
      body: payload.caption,
      mediaDataUrl: payload.dataUrl,
      mediaCaption: payload.caption,
      status: deliveryStatus,
      errorMessage,
    });
    this.broadcast('chat', deliveryStatus === 'failed' ? 'message_failed' : 'message_sent', {
      phone: cleanPhone,
    });
    return saved;
  }

  async retryMessage(messageId: string): Promise<ChatMessage> {
    const existing = getMessageById(messageId);
    if (!existing) {
      throw new Error('Pesan tidak ditemukan.');
    }
    if (existing.direction !== 'out') {
      throw new Error('Hanya pesan keluar yang bisa dikirim ulang.');
    }

    let deliveryStatus: 'sent' | 'queued' | 'failed' = 'queued';
    let errorMessage: string | null = null;

    try {
      if (existing.msgType === 'image' && existing.mediaDataUrl) {
        deliveryStatus = await this.adapter.sendImage(
          existing.phone,
          existing.mediaDataUrl,
          existing.mediaCaption || existing.body || ''
        );
      } else {
        deliveryStatus = await this.adapter.sendText(existing.phone, existing.body);
      }
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err instanceof Error ? err.message : 'Gagal mengirim ulang pesan.';
    }

    const updated = updateMessageStatus(existing.id, deliveryStatus, errorMessage);
    if (!updated) {
      throw new Error('Gagal memperbarui status pesan.');
    }
    this.broadcast('chat', 'message_updated', { phone: updated.phone });
    return updated;
  }
}

export const whatsappService = new WhatsAppService();
