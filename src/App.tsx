import { useCallback, useEffect, useState } from 'react';
import {
  LogOut,
  MessageSquare,
  Package,
  Settings,
  ShoppingBag,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import type {
  AppBootstrapStatus,
  AuthUser,
  ChatThread,
  Customer,
  Order,
  Product,
  StoreSettings,
  WhatsAppState,
} from './types.ts';
import {
  apiRequest,
  setAuthToken,
  setUnauthorizedHandler,
  subscribeSyncStream,
} from './services/api.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { ChatInboxView, type DraftOrderSeed } from './components/ChatInboxView.tsx';
import { OrderDeliveryView } from './components/OrderDeliveryView.tsx';
import { StockCatalogView } from './components/StockCatalogView.tsx';
import { CustomersView } from './components/CustomersView.tsx';
import { CourierDispatchView } from './components/CourierDispatchView.tsx';
import { SettingsView } from './components/SettingsView.tsx';

type AdminTab = 'chat' | 'order' | 'stok' | 'pelanggan' | 'kurir' | 'setelan';

const FALLBACK_SETTINGS: StoreSettings = {
  storeName: 'ORTUKILL',
  storeAddress: '',
  storePhone: '',
  storeLat: -6.2088,
  storeLng: 106.8456,
  menuUrl: '',
  googleReviewUrl: '',
  freeShippingMaxKm: 3,
  freeShippingMinBottles: 2,
  baseShippingFee: 8000,
  perKmShippingFee: 2500,
  maxDeliveryKm: 15,
  msgStatusAntre: '',
  msgStatusOtw: '',
  msgStatusDiDepan: '',
  msgStatusSelesai: '',
  receiptFooter: '',
};

export default function App() {
  const [bootStatus, setBootStatus] = useState<AppBootstrapStatus | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<AdminTab>('chat');

  const [chats, setChats] = useState<ChatThread[]>([]);
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(FALLBACK_SETTINGS);
  const [gasConfigured, setGasConfigured] = useState(false);
  const [waState, setWaState] = useState<WhatsAppState | null>(null);
  const [orderSeed, setOrderSeed] = useState<DraftOrderSeed | null>(null);

  const loadBootStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      const data = (await res.json()) as AppBootstrapStatus;
      setBootStatus(data);
    } catch {
      setBootStatus({
        needsSetup: false,
        envAdminConfigured: false,
        gasConfigured: false,
        storeName: 'ORTUKILL',
      });
    }
  }, []);

  useEffect(() => {
    loadBootStatus();
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setUser(null);
    });
  }, [loadBootStatus]);

  const refreshChats = useCallback(async () => {
    const res = await apiRequest<{ ok: boolean; chats: ChatThread[] }>('/api/chats');
    setChats(res.chats);
  }, []);

  const refreshProducts = useCallback(async () => {
    const res = await apiRequest<{ ok: boolean; products: Product[] }>('/api/products');
    setProducts(res.products);
  }, []);

  const refreshOrders = useCallback(async () => {
    const res = await apiRequest<{ ok: boolean; orders: Order[] }>('/api/courier/orders');
    setOrders(res.orders);
  }, []);

  const refreshCustomers = useCallback(async () => {
    const res = await apiRequest<{ ok: boolean; customers: Customer[] }>('/api/customers');
    setCustomers(res.customers);
  }, []);

  const refreshUsers = useCallback(async () => {
    const res = await apiRequest<{ ok: boolean; users: AuthUser[] }>('/api/users');
    setUsers(res.users);
  }, []);

  const refreshSettings = useCallback(async () => {
    const res = await apiRequest<{
      ok: boolean;
      settings: StoreSettings;
      gasConfigured: boolean;
    }>('/api/settings');
    setSettings(res.settings);
    setGasConfigured(res.gasConfigured);
  }, []);

  const refreshWa = useCallback(async () => {
    const res = await apiRequest<{ ok: boolean; state: WhatsAppState }>('/api/whatsapp/state');
    setWaState(res.state);
  }, []);

  const refreshAdminAll = useCallback(async () => {
    await Promise.allSettled([
      refreshChats(),
      refreshProducts(),
      refreshOrders(),
      refreshCustomers(),
      refreshUsers(),
      refreshSettings(),
      refreshWa(),
    ]);
  }, [
    refreshChats,
    refreshProducts,
    refreshOrders,
    refreshCustomers,
    refreshUsers,
    refreshSettings,
    refreshWa,
  ]);

  useEffect(() => {
    if (!user) return;
    if (user.role === 'kurir') {
      refreshOrders();
    } else {
      refreshAdminAll();
    }

    const unsubscribe = subscribeSyncStream((event) => {
      if (user.role === 'kurir') {
        if (event.topic === 'orders') refreshOrders();
        return;
      }
      switch (event.topic) {
        case 'chat':
          refreshChats();
          break;
        case 'orders':
          refreshOrders();
          break;
        case 'stock':
          refreshProducts();
          break;
        case 'customers':
          refreshCustomers();
          break;
        case 'settings':
          refreshSettings();
          break;
        case 'whatsapp':
          refreshWa();
          break;
        case 'users':
          refreshUsers();
          break;
        default:
          break;
      }
    });

    return unsubscribe;
  }, [
    user,
    refreshAdminAll,
    refreshChats,
    refreshCustomers,
    refreshOrders,
    refreshProducts,
    refreshSettings,
    refreshUsers,
    refreshWa,
  ]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error
    }
    setAuthToken(null);
    setUser(null);
    setOrders([]);
    setChats([]);
    loadBootStatus();
  }

  if (!bootStatus) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center text-sm text-[#5B6472]">
        Memuat {FALLBACK_SETTINGS.storeName}...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        status={bootStatus}
        onAuthenticated={(loggedIn) => {
          setUser(loggedIn);
          setTab('chat');
        }}
      />
    );
  }

  // Dedicated isolated screen for Courier role
  if (user.role === 'kurir') {
    return (
      <div className="min-h-screen bg-[#F6F7F9]">
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#E2E6EC] px-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="font-display text-sm font-bold text-[#141A21] truncate block">
                {settings.storeName || 'ORTUKILL'} · {user.name}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="h-9 px-3 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </header>
        <CourierDispatchView user={user} orders={orders} onRefresh={refreshOrders} />
      </div>
    );
  }

  const totalUnread = chats.reduce((sum, c) => sum + c.unreadCount, 0);
  const couriers = users.filter((u) => u.role === 'kurir');

  const navItems: Array<{ key: AdminTab; label: string; icon: typeof MessageSquare; badge?: number }> = [
    { key: 'chat', label: 'Chat', icon: MessageSquare, badge: totalUnread },
    { key: 'order', label: 'Order', icon: ShoppingBag },
    { key: 'stok', label: 'Stok', icon: Package },
    { key: 'pelanggan', label: 'Pelanggan', icon: Users },
    { key: 'kurir', label: 'Kurir', icon: Truck },
    { key: 'setelan', label: 'Pengaturan', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-[224px] shrink-0 flex-col bg-white border-r border-[#E2E6EC] sticky top-0 h-screen">
        <div className="h-14 px-4 border-b border-[#E2E6EC] flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Store className="w-4 h-4" />
          </div>
          <span className="font-display text-base font-bold tracking-tight text-[#141A21] truncate">
            {settings.storeName || 'ORTUKILL'}
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`w-full h-10 px-3 rounded-lg flex items-center justify-between text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0F766E]/10 text-[#0F766E]'
                    : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#141A21]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#0F766E] text-white text-[11px] font-mono flex items-center justify-center">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E2E6EC] space-y-2">
          <div className="px-2 text-xs">
            <div className="font-semibold text-[#141A21] truncate">{user.name}</div>
            <div className="text-[#6B7280] font-mono">@{user.username} · admin</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-9 px-3 rounded-lg text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        {tab === 'chat' && (
          <ChatInboxView
            chats={chats}
            products={products}
            settings={settings}
            selectedPhone={selectedPhone}
            onSelectPhone={setSelectedPhone}
            onRefreshChats={refreshChats}
            onOpenOrderFromChat={(seed) => {
              setOrderSeed(seed);
              setTab('order');
            }}
          />
        )}
        {tab === 'order' && (
          <OrderDeliveryView
            products={products}
            orders={orders}
            couriers={couriers}
            settings={settings}
            seed={orderSeed}
            onClearSeed={() => setOrderSeed(null)}
            onRefreshAll={refreshAdminAll}
          />
        )}
        {tab === 'stok' && (
          <StockCatalogView products={products} onRefreshProducts={refreshProducts} />
        )}
        {tab === 'pelanggan' && (
          <CustomersView
            customers={customers}
            onRefresh={refreshCustomers}
            onOpenChat={(phone) => {
              setSelectedPhone(phone);
              setTab('chat');
            }}
            onCreateOrder={(c) => {
              setOrderSeed({
                customerPhone: c.phone,
                customerName: c.name,
                address: c.address,
                lat: c.lat,
                lng: c.lng,
                distanceKm: null,
                items: [],
              });
              setTab('order');
            }}
          />
        )}
        {tab === 'kurir' && (
          <CourierDispatchView
            user={user}
            orders={orders}
            couriers={couriers}
            onRefresh={refreshOrders}
          />
        )}
        {tab === 'setelan' && (
          <SettingsView
            settings={settings}
            users={users}
            waState={waState}
            gasConfigured={gasConfigured}
            onRefreshSettings={refreshSettings}
            onRefreshUsers={refreshUsers}
            onRefreshWa={refreshWa}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (<= 15% mobile viewport cap) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-[#E2E6EC] grid grid-cols-5 items-center pb-safe">
        {[
          { key: 'chat' as AdminTab, label: 'Chat', icon: MessageSquare },
          { key: 'order' as AdminTab, label: 'Order', icon: ShoppingBag },
          { key: 'stok' as AdminTab, label: 'Stok', icon: Package },
          { key: 'kurir' as AdminTab, label: 'Kurir', icon: Truck },
          { key: 'setelan' as AdminTab, label: 'Setelan', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                active ? 'text-[#0F766E]' : 'text-[#6B7280]'
              }`}
            >
              <Icon className="w-[19px] h-[19px]" />
              <span className="text-[10px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
