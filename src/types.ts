export type UserRole = 'admin' | 'kurir';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  phone: string;
  active: boolean;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  variant: string;
  category: string;
  unitPrice: number; // Harga Biasa
  initialStock: number;
  soldQty: number;
  currentStock: number; // Dihitung dari initialStock - SUM(sales_log.qty)
  isBottle: boolean;
  active: boolean;
}

export interface Customer {
  phone: string; // Normalized WA phone, e.g. 6281234567890
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  notes: string;
  orderCount: number;
  totalSpent: number;
  lastOrderAt: string | null;
  updatedAt: string;
}

export type OrderStatus = 'antre' | 'otw' | 'di_depan' | 'selesai';

export type PaymentMethod = 'Cash' | 'Transfer' | 'QRIS';

export interface OrderItem {
  id?: string;
  orderId?: string;
  productId: string;
  sku: string;
  name: string;
  variant: string;
  category: string;
  qty: number;
  unitPrice: number; // Harga Biasa
  subtotal: number;
  isBottle: boolean;
}

export interface Order {
  id: string; // ID transaksi = ID order, e.g. ORK-20261224-001
  idempotencyKey: string;
  customerPhone: string;
  customerName: string;
  address: string;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  shippingFee: number;
  subtotal: number;
  total: number;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  courierId: string | null;
  courierName: string | null;
  notes: string;
  receiptSentAt: string | null;
  queuedAt: string;
  otwAt: string | null;
  arrivedAt: string | null;
  completedAt: string | null;
  thankYouSentAt: string | null;
  sheetsSyncStatus: 'local' | 'synced' | 'error';
  sheetsSyncError: string | null;
  createdAt: string;
  createdBy: string;
  items: OrderItem[];
}

export type MessageDirection = 'in' | 'out';
export type MessageType = 'text' | 'image' | 'location';

export interface ChatThread {
  phone: string;
  displayName: string;
  lastMessagePreview: string;
  lastMessageAt: string;
  unreadCount: number;
  lastLat: number | null;
  lastLng: number | null;
  lastDistanceKm: number | null;
  customer?: Customer | null;
}

export interface ChatMessage {
  id: string;
  phone: string;
  direction: MessageDirection;
  msgType: MessageType;
  body: string;
  mediaDataUrl: string | null;
  mediaCaption: string | null;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  status: 'received' | 'sent' | 'queued' | 'failed';
  errorMessage: string | null;
  createdAt: string;
}

export interface SalesLogRow {
  id: string;
  orderId: string;
  sheet: 'LOG_PENJUALAN' | 'LAIN-LAIN';
  createdAt: string;
  customerName: string;
  customerPhone: string;
  sku: string;
  itemName: string;
  variant: string;
  qty: number;
  unitPrice: number;
  total: number;
  paymentMethod: PaymentMethod;
  courierName: string;
}

export interface StoreSettings {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  storeLat: number;
  storeLng: number;
  menuUrl: string;
  googleReviewUrl: string;
  freeShippingMaxKm: number;
  freeShippingMinBottles: number;
  baseShippingFee: number;
  perKmShippingFee: number;
  maxDeliveryKm: number;
  msgStatusAntre: string;
  msgStatusOtw: string;
  msgStatusDiDepan: string;
  msgStatusSelesai: string;
  receiptFooter: string;
}

export interface WhatsAppState {
  mode: 'baileys' | 'standby';
  connected: boolean;
  connecting: boolean;
  statusText: string;
  phoneNumber: string | null;
  qrDataUrl: string | null;
  baileysInstalled: boolean;
  sessionDir: string;
  lastError: string | null;
  updatedAt: string;
}

export interface AppBootstrapStatus {
  needsSetup: boolean;
  envAdminConfigured: boolean;
  gasConfigured: boolean;
  storeName: string;
}

export interface SyncEventPayload {
  topic: 'chat' | 'orders' | 'stock' | 'customers' | 'settings' | 'whatsapp' | 'users';
  action: string;
  phone?: string;
  orderId?: string;
  timestamp: string;
}
