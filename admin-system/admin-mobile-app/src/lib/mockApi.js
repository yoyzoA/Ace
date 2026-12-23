// Sample data for trying the app without a server (VITE_MOBILE_MOCK=true).
const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  return d.toISOString().slice(0, 10);
};

let orders = [
  {
    _id: '6759aa000000000000a1b2c3',
    customer: { name: 'Rami Khoury', phone: '76 123 456', location: 'Batroun, near the old souk' },
    items: [
      { productId: 'p1', name: 'JBL Flip 6 Portable Bluetooth Speaker – Blue', price: 129, quantity: 1, image: '' },
      { productId: 'p2', name: 'Logitech G305 Lightspeed Wireless Gaming Mouse', price: 39, quantity: 2, image: '' }
    ],
    subtotal: 207,
    deliveryFee: 5,
    total: 212,
    paymentMethod: 'COD',
    status: 'Pending',
    createdAt: hoursAgo(0.4)
  },
  {
    _id: '6759aa000000000000d4e5f6',
    customer: { name: 'Maya Haddad', phone: '+961 3 987 654', location: 'Jbeil, main road' },
    items: [{ productId: 'p3', name: 'Minecraft (PS5)', price: 29, quantity: 1, image: '' }],
    subtotal: 29,
    deliveryFee: 5,
    total: 34,
    paymentMethod: 'WHISH',
    status: 'Pending',
    createdAt: hoursAgo(5)
  },
  {
    _id: '6759aa000000000000c7d8e9',
    customer: { name: 'Elie Saad', phone: '70 555 111', location: 'Pickup in store' },
    items: [{ productId: 'p4', name: 'Samsung 980 1TB NVMe SSD', price: 89, quantity: 1, image: '' }],
    subtotal: 89,
    deliveryFee: 5,
    total: 94,
    paymentMethod: 'COD',
    status: 'Completed',
    createdAt: hoursAgo(30),
    completedAt: hoursAgo(26)
  }
];

const wait = (value) => new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), 250));

const series = (days, scale) =>
  Array.from({ length: days }, (_, i) => {
    const visits = Math.round(scale * (0.6 + Math.abs(Math.sin(i * 1.7)) * 0.8));
    return { date: day(days - 1 - i), visits, views: visits * 3, revenue: Math.round(visits * 4.2), orders: Math.round(visits / 18) };
  });

export const mockApi = {
  signIn: async () => wait({ token: 'mock', expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString() }),
  signOut: async () => {},
  me: async () => wait({ alerts: true, devices: 1 }),
  listOrders: async (status = 'Pending') =>
    wait({ orders: orders.filter((o) => status === 'all' || o.status === status), hasMore: false }),
  getOrder: async (id) => wait(orders.find((o) => o._id === id)),
  setOrderStatus: async (id, status) => {
    orders = orders.map((o) => (o._id === id ? { ...o, status, completedAt: status === 'Completed' ? new Date().toISOString() : null } : o));
    return wait(orders.find((o) => o._id === id));
  },
  stats: async (range = '7d') => {
    const days = range === 'today' ? 1 : range === '30d' ? 30 : 7;
    const byDay = series(days, 46);
    const sum = (key) => byDay.reduce((s, d) => s + d[key], 0);
    return wait({
      range,
      from: byDay[0].date,
      to: byDay[byDay.length - 1].date,
      sales: { revenue: sum('revenue'), delivered: Math.max(1, Math.round(sum('orders') * 0.8)), averageOrderValue: 96 },
      orders: { placed: sum('orders'), pending: 2, pendingValue: 246, cancelled: 1 },
      byDay,
      topProducts: [
        { name: 'JBL Flip 6 Portable Bluetooth Speaker – Blue', quantity: 6, revenue: 774 },
        { name: 'Minecraft (PS5)', quantity: 5, revenue: 145 },
        { name: 'Logitech G305 Lightspeed Wireless Gaming Mouse', quantity: 4, revenue: 156 }
      ],
      lowStock: [
        { _id: 'p1', name: 'JBL Flip 6 Portable Bluetooth Speaker – Blue', available: 1 },
        { _id: 'p5', name: 'HP 305 Black Ink Cartridge', available: 2 }
      ],
      traffic: {
        visits: sum('visits'),
        views: sum('views'),
        pages: [
          { path: '/', views: Math.round(sum('views') * 0.3) },
          { path: '/products', views: Math.round(sum('views') * 0.25) },
          { path: '/products/6759aa0000000000000000p1', name: 'JBL Flip 6 Portable Bluetooth Speaker – Blue', views: 41 },
          { path: '/christmas', views: 33 },
          { path: '/promotions', views: 20 }
        ],
        sources: [
          { key: 'Direct', count: Math.round(sum('visits') * 0.45) },
          { key: 'Google', count: Math.round(sum('visits') * 0.3) },
          { key: 'Instagram', count: Math.round(sum('visits') * 0.15) },
          { key: 'Facebook', count: Math.round(sum('visits') * 0.1) }
        ],
        devices: [
          { key: 'Phone', count: Math.round(sum('visits') * 0.78) },
          { key: 'Computer', count: Math.round(sum('visits') * 0.2) },
          { key: 'Tablet', count: Math.round(sum('visits') * 0.02) }
        ]
      }
    });
  },
  registerDevice: async () => wait({ ok: true })
};
