export interface InboundWhatsAppPayload {
  phone: string;
  displayName?: string;
  msgType: 'text' | 'image' | 'location';
  body?: string;
  mediaDataUrl?: string | null;
  mediaCaption?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface SendTextPayload {
  phone: string;
  text: string;
}

export interface SendImagePayload {
  phone: string;
  dataUrl: string;
  caption: string;
}
