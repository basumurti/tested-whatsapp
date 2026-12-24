import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  ExternalLink,
  Image as ImageIcon,
  MapPin,
  Menu as MenuIcon,
  MessageSquarePlus,
  PackageSearch,
  Plus,
  RotateCcw,
  Send,
  ShoppingBag,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  ChatThread,
  Product,
  StoreSettings,
} from '../types.ts';
import { apiRequest } from '../services/api.ts';
import {
  formatPhoneDisplay,
  formatRupiah,
  formatTimeShort,
  matchProductFromCatalog,
} from '../utils/parseWhatsAppOrder.ts';

export interface DraftOrderSeed {
  customerPhone: string;
  customerName: string;
  address: string;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  items: Array<{ productId: string; qty: number }>;
}

interface ChatInboxViewProps {
  chats: ChatThread[];
  products: Product[];
  settings: Partial<StoreSettings>;
  selectedPhone: string | null;
  onSelectPhone: (phone: string | null) => void;
  onRefreshChats: () => void;
  onOpenOrderFromChat: (seed: DraftOrderSeed) => void;
}

export function ChatInboxView({
  chats,
  products,
  settings,
  selectedPhone,
  onSelectPhone,
  onRefreshChats,
  onOpenOrderFromChat,
}: ChatInboxViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMsg, setLoadingMsg] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [chatSearch, setChatSearch] = useState('');
  const [stockSearch, setStockSearch] = useState('');
  const [stockPanelOpen, setStockPanelOpen] = useState(false);
  const [draftItems, setDraftItems] = useState<Record<string, number>>({});
  const [toast, setToast] = useState<string>('');
  const [simOpen, setSimOpen] = useState(false);

  // Simulator fields (for local testing before linking Baileys QR)
  const [simName, setSimName] = useState('Rina Kartika');
  const [simPhone, setSimPhone] = useState('081234567890');
  const [simType, setSimType] = useState<'text' | 'location' | 'image'>('text');
  const [simBody, setSimBody] = useState('Kak mau pesan 2 Kopi Susu Gula Aren sama 1 Matcha Latte dong');
  const [simLat, setSimLat] = useState(String((settings.storeLat ?? -6.2088) + 0.012));
  const [simLng, setSimLng] = useState(String((settings.storeLng ?? 106.8456) + 0.011));
  const [simImageDataUrl, setSimImageDataUrl] = useState<string | null>(null);
  const [simImageCaption, setSimImageCaption] = useState('Ini foto bukti / pesanan saya kak');

  const endRef = useRef<HTMLDivElement | null>(null);

  const activeChat = useMemo(
    () => chats.find((c) => c.phone === selectedPhone) || null,
    [chats, selectedPhone]
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  async function loadMessages(phone: string) {
    setLoadingMsg(true);
    try {
      const res = await apiRequest<{ ok: boolean; messages: ChatMessage[] }>(
        `/api/chats/${encodeURIComponent(phone)}/messages`
      );
      setMessages(res.messages);
      await apiRequest(`/api/chats/${encodeURIComponent(phone)}/read`, { method: 'POST' });
      onRefreshChats();
    } catch {
      // handled silently
    } finally {
      setLoadingMsg(false);
    }
  }

  useEffect(() => {
    if (selectedPhone) {
      loadMessages(selectedPhone);
      setDraftItems({});
    } else {
      setMessages([]);
    }
  }, [selectedPhone]);

  // Refresh open thread when SSE updates chat list (e.g. inbound WA text/location/image)
  const activeLastMessageAt = activeChat?.lastMessageAt || '';
  useEffect(() => {
    if (!selectedPhone || !activeLastMessageAt) return;
    let cancelled = false;
    apiRequest<{ ok: boolean; messages: ChatMessage[] }>(
      `/api/chats/${encodeURIComponent(selectedPhone)}/messages`
    )
      .then((res) => {
        if (!cancelled) setMessages(res.messages);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedPhone, activeLastMessageAt]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const filteredChats = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q)
    );
  }, [chats, chatSearch]);

  const filteredProducts = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    const active = products.filter((p) => p.active);
    if (!q) return active;
    return active.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.variant.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
    );
  }, [products, stockSearch]);

  // Fase 4: Auto product suggestions from latest incoming customer text messages
  const suggestions = useMemo(() => {
    const recentIn = messages
      .filter((m) => m.direction === 'in' && m.msgType === 'text')
      .slice(-3)
      .map((m) => m.body)
      .join('\n');
    if (!recentIn) return [];
    return matchProductFromCatalog(recentIn, products);
  }, [messages, products]);

  const draftCount = Object.values(draftItems).reduce((a, b) => a + b, 0);

  async function sendTextToActive(text: string) {
    if (!selectedPhone || !text.trim()) return;
    setSending(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: ChatMessage; error?: string }>(
        `/api/chats/${encodeURIComponent(selectedPhone)}/send-text`,
        {
          method: 'POST',
          body: JSON.stringify({ text: text.trim() }),
        }
      );
      setMessages((prev) => [...prev, res.message]);
      onRefreshChats();
      if (res.message.status === 'failed') {
        setToast(res.error || 'Pesan gagal terkirim. Gunakan tombol Kirim ulang.');
      } else if (res.message.status === 'queued') {
        setToast('WA belum terhubung. Pesan disimpan lokal dan bisa dikirim ulang.');
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setSending(false);
    }
  }

  async function handleRetryMessage(messageId: string) {
    setRetryingId(messageId);
    try {
      const res = await apiRequest<{ ok: boolean; message: ChatMessage; error?: string }>(
        `/api/chats/messages/${encodeURIComponent(messageId)}/retry`,
        { method: 'POST' }
      );
      setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
      onRefreshChats();
      if (res.message.status === 'sent') {
        setToast('Pesan berhasil dikirim ulang.');
      } else if (res.message.status === 'queued') {
        setToast('WA belum terhubung. Tautkan QR terlebih dahulu lalu kirim ulang.');
      } else {
        setToast(res.error || 'Masih gagal mengirim pesan.');
      }
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Gagal mengirim ulang pesan.');
    } finally {
      setRetryingId(null);
    }
  }

  async function handleReplySubmit(e: FormEvent) {
    e.preventDefault();
    if (!replyText.trim() || !selectedPhone) return;
    const text = replyText;
    setReplyText('');
    await sendTextToActive(text);
  }

  function addToDraft(product: Product, qty = 1) {
    setDraftItems((prev) => ({
      ...prev,
      [product.id]: (prev[product.id] || 0) + qty,
    }));
    setToast(`Ditambahkan ke draft: ${qty}x ${product.name} (${product.variant})`);
  }

  async function handleSendStockInfo(product: Product) {
    if (!selectedPhone) return;
    if (product.currentStock > 0) {
      await sendTextToActive(
        `Stok *${product.name} — ${product.variant}* READY (${product.currentStock} pcs).\nHarga: *${formatRupiah(product.unitPrice)}*. Mau pesan berapa kak?`
      );
      return;
    }

    const alts = products
      .filter((p) => p.active && p.category === product.category && p.currentStock > 0 && p.id !== product.id)
      .slice(0, 3);
    const altText = alts.length
      ? `\n\nAlternatif ${product.category} yang masih ready:\n${alts
          .map((a) => `• ${a.name} (${a.variant}) — ${formatRupiah(a.unitPrice)} [stok ${a.currentStock}]`)
          .join('\n')}`
      : '';
    await sendTextToActive(
      `Maaf kak, *${product.name} — ${product.variant}* sedang habis.${altText}`
    );
  }

  async function handleSendMenu() {
    if (!selectedPhone) return;
    const url = settings.menuUrl || '';
    if (!url) {
      setToast('Link menu belum diisi di Pengaturan.');
      return;
    }
    await sendTextToActive(
      `Ini link menu lengkap *${settings.storeName || 'ORTUKILL'}* kak:\n${url}\n\nKalau sudah pilih, balas saja nama varian dan jumlahnya ya.`
    );
  }

  function openOrderBuilder() {
    if (!activeChat) return;
    const items = Object.entries(draftItems)
      .filter(([, q]) => q > 0)
      .map(([productId, qty]) => ({ productId, qty }));
    onOpenOrderFromChat({
      customerPhone: activeChat.phone,
      customerName: activeChat.displayName,
      address: activeChat.customer?.address || '',
      lat: activeChat.lastLat ?? activeChat.customer?.lat ?? null,
      lng: activeChat.lastLng ?? activeChat.customer?.lng ?? null,
      distanceKm: activeChat.lastDistanceKm,
      items,
    });
  }

  function handleSimImageSelect(file: File | null) {
    if (!file) {
      setSimImageDataUrl(null);
      return;
    }
    if (!file.type.startsWith('image/')) {
      setToast('Pilih file gambar (JPG, PNG, WebP).');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setToast('Ukuran gambar uji maksimal 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSimImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSimulateSubmit(e: FormEvent) {
    e.preventDefault();
    if (simType === 'image' && !simImageDataUrl) {
      setToast('Pilih file gambar terlebih dahulu.');
      return;
    }
    try {
      const res = await apiRequest<{ ok: boolean; message: ChatMessage }>(
        '/api/chats/simulate-inbound',
        {
          method: 'POST',
          body: JSON.stringify({
            phone: simPhone,
            displayName: simName,
            msgType: simType,
            body:
              simType === 'location'
                ? 'Share lokasi pelanggan'
                : simType === 'image'
                ? simImageCaption
                : simBody,
            mediaDataUrl: simType === 'image' ? simImageDataUrl : null,
            mediaCaption: simType === 'image' ? simImageCaption : null,
            lat: simType === 'location' ? Number(simLat) : null,
            lng: simType === 'location' ? Number(simLng) : null,
          }),
        }
      );
      setSimOpen(false);
      onRefreshChats();
      onSelectPhone(res.message.phone);
      loadMessages(res.message.phone);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Gagal membuat pesan uji.');
    }
  }

  return (
    <div className="h-[calc(100vh-56px)] md:h-screen flex bg-white overflow-hidden relative">
      {/* Column 1: Chat List */}
      <aside
        className={`${
          selectedPhone ? 'hidden md:flex' : 'flex'
        } w-full md:w-[290px] lg:w-[310px] shrink-0 flex-col border-r border-[#E2E6EC] bg-white`}
      >
        <div className="px-4 py-3 border-b border-[#E2E6EC] space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#141A21]">Inbox WhatsApp</h2>
            <button
              type="button"
              onClick={() => setSimOpen(true)}
              className="h-8 px-2.5 text-xs font-medium text-[#0F766E] hover:bg-[#0F766E]/10 rounded-md flex items-center gap-1 whitespace-nowrap cursor-pointer"
              title="Uji pesan masuk tanpa HP tertaut"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>Uji Pesan</span>
            </button>
          </div>
          <input
            type="search"
            value={chatSearch}
            onChange={(e) => setChatSearch(e.target.value)}
            placeholder="Cari nama atau nomor..."
            className="w-full h-9 px-3 rounded-lg bg-[#F6F7F9] border border-[#E2E6EC] text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
          />
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll divide-y divide-[#F1F3F5]">
          {filteredChats.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm font-medium text-[#374151]">Belum ada chat masuk</p>
              <p className="text-xs text-[#6B7280] leading-relaxed">
                Tautkan WhatsApp lewat kode QR di menu Pengaturan, atau klik tombol di bawah untuk menguji alur chat dan order secara lokal.
              </p>
              <button
                type="button"
                onClick={() => setSimOpen(true)}
                className="h-9 px-3.5 bg-[#0F766E] text-white text-xs font-semibold rounded-lg hover:bg-[#115E59] cursor-pointer"
              >
                Kirim Pesan Uji
              </button>
            </div>
          ) : (
            filteredChats.map((chat) => {
              const active = chat.phone === selectedPhone;
              return (
                <button
                  key={chat.phone}
                  type="button"
                  onClick={() => onSelectPhone(chat.phone)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer min-h-[64px] ${
                    active ? 'bg-[#0F766E]/[0.07]' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-[#E6F2F0] text-[#0F766E] font-display font-bold text-sm flex items-center justify-center shrink-0">
                    {chat.displayName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#141A21] truncate">
                        {chat.displayName}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#6B7280] shrink-0">
                        {formatTimeShort(chat.lastMessageAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-[#5B6472] truncate">
                        {chat.lastMessagePreview}
                      </p>
                      {chat.unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0F766E] text-white text-[10px] font-mono font-semibold flex items-center justify-center shrink-0">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                    {chat.lastDistanceKm !== null && (
                      <div className="text-[11px] font-mono text-[#0F766E] mt-0.5">
                        Jarak {chat.lastDistanceKm.toFixed(1)} km
                      </div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Column 2: Active Message Thread */}
      <section
        className={`${
          !selectedPhone ? 'hidden md:flex' : 'flex'
        } flex-1 min-w-0 flex-col bg-[#F6F7F9]`}
      >
        {!activeChat ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <p className="font-display text-base font-semibold text-[#374151]">
              Pilih percakapan untuk mulai melayani
            </p>
            <p className="text-xs text-[#6B7280] mt-1.5 max-w-xs">
              Cek stok, kirim link menu, buat order dengan ongkir otomatis, dan kirim nota PNG langsung dari layar ini.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <header className="px-3 sm:px-4 h-14 border-b border-[#E2E6EC] bg-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectPhone(null)}
                  className="md:hidden w-10 h-10 -ml-1 flex items-center justify-center rounded-lg text-[#374151] hover:bg-[#F3F4F6]"
                  aria-label="Kembali ke daftar chat"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#141A21] truncate">
                    {activeChat.displayName}
                  </div>
                  <div className="text-[11px] font-mono text-[#5B6472] truncate">
                    {formatPhoneDisplay(activeChat.phone)}
                    {activeChat.lastDistanceKm !== null && ` · ${activeChat.lastDistanceKm.toFixed(1)} km dari toko`}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSendMenu}
                  className="h-9 px-2.5 text-xs font-medium text-[#374151] border border-[#D1D5DB] hover:bg-[#F9FAFB] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <MenuIcon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Kirim Menu</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStockPanelOpen((v) => !v)}
                  className="xl:hidden h-9 px-2.5 text-xs font-medium text-[#374151] border border-[#D1D5DB] hover:bg-[#F9FAFB] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <PackageSearch className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Stok</span>
                </button>
                <button
                  type="button"
                  onClick={openOrderBuilder}
                  className="h-9 px-3 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>Buat Order{draftCount > 0 ? ` (${draftCount})` : ''}</span>
                </button>
              </div>
            </header>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-2.5">
              {loadingMsg && messages.length === 0 ? (
                <p className="text-xs text-[#6B7280] text-center py-6">Memuat pesan...</p>
              ) : (
                messages.map((msg) => {
                  const isOut = msg.direction === 'out';
                  const isFailed = isOut && msg.status === 'failed';
                  const isQueued = isOut && msg.status === 'queued';
                  const bubbleClass = isFailed
                    ? 'bg-[#FEF2F2] text-[#991B1B] border border-[#FCA5A5]'
                    : isQueued
                    ? 'bg-[#0F766E]/90 text-white border border-[#F59E0B]/70'
                    : isOut
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-white text-[#141A21] border border-[#E2E6EC]';

                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[70%] rounded-xl px-3.5 py-2.5 text-sm shadow-[0_1px_2px_rgba(0,0,0,0.04)] ${bubbleClass}`}
                      >
                        {msg.msgType === 'image' && msg.mediaDataUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewImageUrl(msg.mediaDataUrl)}
                            className="block mb-2 rounded-lg overflow-hidden border border-black/10 bg-white cursor-zoom-in"
                            title="Klik untuk perbesar gambar"
                          >
                            <img
                              src={msg.mediaDataUrl}
                              alt={msg.mediaCaption || 'Gambar WhatsApp'}
                              referrerPolicy="no-referrer"
                              className="w-full max-w-[260px] max-h-[300px] object-contain"
                            />
                          </button>
                        )}
                        {msg.msgType === 'image' && !msg.mediaDataUrl && (
                          <div className="mb-2 px-2.5 py-2 rounded-lg bg-black/5 flex items-center gap-2 text-xs">
                            <ImageIcon className="w-4 h-4 shrink-0 opacity-70" />
                            <span>Gambar tidak tersedia secara lokal</span>
                          </div>
                        )}
                        {msg.msgType === 'location' && msg.lat !== null && msg.lng !== null && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5 font-semibold text-xs">
                              <MapPin className="w-3.5 h-3.5" />
                              <span>
                                Lokasi pelanggan
                                {msg.distanceKm !== null ? ` · ${msg.distanceKm.toFixed(1)} km` : ''}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono opacity-80">
                              {msg.lat.toFixed(5)}, {msg.lng.toFixed(5)}
                            </div>
                            <a
                              href={`https://www.google.com/maps/search/?api=1&query=${msg.lat},${msg.lng}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium underline underline-offset-2"
                            >
                              <span>Buka di Google Maps</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        )}
                        {msg.msgType !== 'location' && (msg.body || msg.mediaCaption) && (
                          <p className="whitespace-pre-wrap break-words leading-relaxed">
                            {msg.body || msg.mediaCaption}
                          </p>
                        )}

                        {isFailed && (
                          <div className="mt-2 pt-2 border-t border-[#FCA5A5] space-y-1.5">
                            <div className="flex items-start gap-1.5 text-[11px] font-medium text-[#991B1B]">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>
                                Gagal dikirim{msg.errorMessage ? `: ${msg.errorMessage}` : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={retryingId === msg.id}
                              onClick={() => handleRetryMessage(msg.id)}
                              className="h-7 px-2.5 rounded-md bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>
                                {retryingId === msg.id ? 'Mengirim...' : 'Kirim ulang'}
                              </span>
                            </button>
                          </div>
                        )}

                        <div
                          className={`text-[10px] font-mono tabular-nums mt-1.5 flex items-center justify-end gap-2 ${
                            isFailed
                              ? 'text-[#991B1B]/80'
                              : isOut
                              ? 'text-white/80'
                              : 'text-[#6B7280]'
                          }`}
                        >
                          {isQueued && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>belum terkirim</span>
                              <button
                                type="button"
                                disabled={retryingId === msg.id}
                                onClick={() => handleRetryMessage(msg.id)}
                                className="ml-1 underline font-sans font-semibold hover:text-white cursor-pointer disabled:opacity-50"
                              >
                                {retryingId === msg.id ? '...' : 'Kirim ulang'}
                              </button>
                            </span>
                          )}
                          <span>{formatTimeShort(msg.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={endRef} />
            </div>

            {/* Fase 4: Auto Product Suggestions (Admin must confirm) */}
            {suggestions.length > 0 && (
              <div className="px-4 py-2 bg-[#ECFDF5] border-t border-[#A7F3D0] flex items-center gap-2 overflow-x-auto thin-scroll">
                <span className="text-[11px] font-semibold text-[#065F46] whitespace-nowrap shrink-0">
                  Saran dari chat:
                </span>
                {suggestions.map((s) => (
                  <button
                    key={s.product.id}
                    type="button"
                    onClick={() => addToDraft(s.product, s.qty)}
                    className="h-7 px-2.5 bg-white border border-[#A7F3D0] hover:border-[#0F766E] rounded-md text-[11px] text-[#141A21] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3 h-3 text-[#0F766E]" />
                    <span className="font-medium">
                      {s.qty}× {s.product.name} ({s.product.variant})
                    </span>
                    <span className="font-mono text-[#5B6472]">
                      · stok {s.product.currentStock}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Composer */}
            <form
              onSubmit={handleReplySubmit}
              className="p-3 bg-white border-t border-[#E2E6EC] flex items-end gap-2 shrink-0"
            >
              <textarea
                rows={1}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleReplySubmit(e);
                  }
                }}
                placeholder="Tulis balasan ke chat pelanggan..."
                className="flex-1 min-h-[42px] max-h-28 px-3.5 py-2.5 rounded-lg border border-[#D1D5DB] text-sm resize-none focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
              />
              <button
                type="submit"
                disabled={sending || !replyText.trim()}
                className="h-[42px] px-4 bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-50 text-white text-sm font-semibold rounded-lg flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            </form>
          </>
        )}
      </section>

      {/* Column 3: Side Cek Stok Panel (always visible xl+, drawer below xl) */}
      <aside
        className={`${
          stockPanelOpen ? 'fixed inset-y-0 right-0 z-40 flex shadow-2xl' : 'hidden xl:flex'
        } w-[300px] sm:w-[320px] shrink-0 flex-col border-l border-[#E2E6EC] bg-white`}
      >
        <div className="px-4 py-3 border-b border-[#E2E6EC] space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#141A21]">Cek Stok Cepat</h3>
            <button
              type="button"
              onClick={() => setStockPanelOpen(false)}
              className="xl:hidden w-8 h-8 flex items-center justify-center rounded-md hover:bg-[#F3F4F6]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <input
            type="search"
            value={stockSearch}
            onChange={(e) => setStockSearch(e.target.value)}
            placeholder="Cari nama / varian / kategori..."
            className="w-full h-9 px-3 rounded-lg bg-[#F6F7F9] border border-[#E2E6EC] text-xs focus:outline-none focus:ring-2 focus:ring-[#0F766E]/25 focus:border-[#0F766E]"
          />
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll divide-y divide-[#F1F3F5]">
          {filteredProducts.map((product) => {
            const outOfStock = product.currentStock <= 0;
            const sameCatAlts = outOfStock
              ? products
                  .filter(
                    (p) =>
                      p.active &&
                      p.category === product.category &&
                      p.currentStock > 0 &&
                      p.id !== product.id
                  )
                  .slice(0, 2)
              : [];

            return (
              <div key={product.id} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#141A21] leading-snug">
                      {product.name}
                    </div>
                    <div className="text-xs text-[#5B6472]">
                      {product.variant} · {product.category}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono font-semibold tabular-nums text-[#141A21]">
                      {formatRupiah(product.unitPrice)}
                    </div>
                    <div
                      className={`text-[11px] font-mono tabular-nums font-medium ${
                        outOfStock ? 'text-[#B91C1C]' : 'text-[#0F766E]'
                      }`}
                    >
                      {outOfStock ? 'Habis' : `Stok ${product.currentStock}`}
                    </div>
                  </div>
                </div>

                {sameCatAlts.length > 0 && (
                  <div className="text-[11px] text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-md px-2.5 py-1.5 space-y-1">
                    <div className="font-medium">Saran sekategori yang ready:</div>
                    {sameCatAlts.map((alt) => (
                      <div key={alt.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {alt.name} ({alt.variant})
                        </span>
                        <button
                          type="button"
                          onClick={() => addToDraft(alt, 1)}
                          className="font-semibold text-[#0F766E] hover:underline shrink-0 cursor-pointer"
                        >
                          + Order
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!selectedPhone}
                    onClick={() => handleSendStockInfo(product)}
                    className="flex-1 h-8 px-2 text-[11px] font-medium text-[#374151] border border-[#D1D5DB] hover:bg-[#F9FAFB] disabled:opacity-40 rounded-md cursor-pointer"
                  >
                    Kirim ke chat
                  </button>
                  <button
                    type="button"
                    disabled={outOfStock}
                    onClick={() => addToDraft(product, 1)}
                    className="h-8 px-3 text-[11px] font-semibold text-white bg-[#0F766E] hover:bg-[#115E59] disabled:opacity-35 rounded-md cursor-pointer"
                  >
                    + Order
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {draftCount > 0 && selectedPhone && (
          <div className="p-3 border-t border-[#E2E6EC] bg-[#F8FAFC]">
            <button
              type="button"
              onClick={openOrderBuilder}
              className="w-full h-10 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              Lanjut Buat Order ({draftCount} item)
            </button>
          </div>
        )}
      </aside>

      {/* Simulator Modal for Local Testing without Linked Phone */}
      {simOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E6EC] rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[#E2E6EC] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#141A21]">
                Uji Alur Pesan Masuk (Lokal)
              </h3>
              <button
                type="button"
                onClick={() => setSimOpen(false)}
                className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSimulateSubmit} className="p-5 space-y-3">
              <p className="text-xs text-[#5B6472]">
                Gunakan form ini untuk mencoba deteksi produk otomatis, hitung jarak ongkir, buat order, dan kirim nota PNG sebelum HP toko ditautkan.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  required
                  value={simName}
                  onChange={(e) => setSimName(e.target.value)}
                  placeholder="Nama pelanggan"
                  className="h-10 px-3 rounded-lg border border-[#D1D5DB] text-xs"
                />
                <input
                  required
                  value={simPhone}
                  onChange={(e) => setSimPhone(e.target.value)}
                  placeholder="0812..."
                  className="h-10 px-3 rounded-lg border border-[#D1D5DB] text-xs font-mono"
                />
              </div>
              <div className="flex gap-1 p-1 bg-[#F3F4F6] rounded-lg">
                <button
                  type="button"
                  onClick={() => setSimType('text')}
                  className={`flex-1 h-8 text-xs font-medium rounded-md cursor-pointer ${
                    simType === 'text' ? 'bg-white shadow-sm text-[#141A21]' : 'text-[#5B6472]'
                  }`}
                >
                  Teks
                </button>
                <button
                  type="button"
                  onClick={() => setSimType('location')}
                  className={`flex-1 h-8 text-xs font-medium rounded-md cursor-pointer ${
                    simType === 'location' ? 'bg-white shadow-sm text-[#141A21]' : 'text-[#5B6472]'
                  }`}
                >
                  Lokasi
                </button>
                <button
                  type="button"
                  onClick={() => setSimType('image')}
                  className={`flex-1 h-8 text-xs font-medium rounded-md cursor-pointer ${
                    simType === 'image' ? 'bg-white shadow-sm text-[#141A21]' : 'text-[#5B6472]'
                  }`}
                >
                  Gambar
                </button>
              </div>
              {simType === 'text' ? (
                <textarea
                  rows={3}
                  required
                  value={simBody}
                  onChange={(e) => setSimBody(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D1D5DB] text-xs"
                />
              ) : simType === 'location' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    required
                    type="number"
                    step="any"
                    value={simLat}
                    onChange={(e) => setSimLat(e.target.value)}
                    placeholder="Latitude"
                    className="h-10 px-3 rounded-lg border border-[#D1D5DB] text-xs font-mono"
                  />
                  <input
                    required
                    type="number"
                    step="any"
                    value={simLng}
                    onChange={(e) => setSimLng(e.target.value)}
                    placeholder="Longitude"
                    className="h-10 px-3 rounded-lg border border-[#D1D5DB] text-xs font-mono"
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleSimImageSelect(e.target.files?.[0] || null)}
                    className="w-full text-xs text-[#374151] file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-[#E6F2F0] file:text-[#0F766E] file:font-semibold file:cursor-pointer"
                  />
                  {simImageDataUrl && (
                    <img
                      src={simImageDataUrl}
                      alt="Preview gambar uji"
                      className="w-full max-h-36 object-contain rounded-lg border border-[#E2E6EC] bg-[#F6F7F9]"
                    />
                  )}
                  <input
                    value={simImageCaption}
                    onChange={(e) => setSimImageCaption(e.target.value)}
                    placeholder="Caption gambar (opsional)"
                    className="w-full h-10 px-3 rounded-lg border border-[#D1D5DB] text-xs"
                  />
                </div>
              )}
              <button
                type="submit"
                className="w-full h-10 bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Masukkan ke Inbox
              </button>
            </form>
          </div>
        </div>
      )}

      {previewImageUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            aria-label="Tutup preview gambar"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewImageUrl}
            alt="Preview gambar WhatsApp"
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] object-contain rounded-lg shadow-2xl bg-white"
          />
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 md:bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-[#141A21] text-white text-xs rounded-lg shadow-lg max-w-sm text-center">
          {toast}
        </div>
      )}
    </div>
  );
}
