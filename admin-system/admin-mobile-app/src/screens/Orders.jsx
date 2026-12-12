import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, itemCount, orderNumber, paymentLabel, timeAgo } from '../lib/format';
import { Empty, ErrorBox, Loading, Segmented, Spinner, StatusChip } from '../components/ui';

const FILTERS = [
  { value: 'Pending', label: 'Waiting' },
  { value: 'Completed', label: 'Delivered' },
  { value: 'Cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' }
];

export default function Orders({ refreshKey, onOpen }) {
  const [filter, setFilter] = useState('Pending');
  const [orders, setOrders] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const result = await api.listOrders(filter);
      setOrders(result.orders || []);
      setHasMore(Boolean(result.hasMore));
    } catch (err) {
      setError(err.message);
    }
  }, [filter]);

  useEffect(() => {
    setOrders(null);
    load();
  }, [load, refreshKey]);

  const loadMore = async () => {
    if (!orders?.length) return;
    setLoadingMore(true);
    try {
      const result = await api.listOrders(filter, orders[orders.length - 1].createdAt);
      setOrders([...orders, ...(result.orders || [])]);
      setHasMore(Boolean(result.hasMore));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div>
      <div className="px-4 pb-3">
        <Segmented options={FILTERS} value={filter} onChange={setFilter} />
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!orders && !error && <Loading />}
      {orders && !orders.length && (
        <Empty title={filter === 'Pending' ? 'No orders waiting' : 'No orders here yet'}>
          {filter === 'Pending' ? "You'll get an alert when a new order comes in." : null}
        </Empty>
      )}

      {orders && orders.length > 0 && (
        <ul className="space-y-2.5 px-4 pb-4">
          {orders.map((order) => (
            <li key={order._id}>
              <button type="button" className="card flex w-full items-center gap-3 p-3.5 text-left active:bg-sunken" onClick={() => onOpen(order._id)}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-semibold text-ink">{order.customer?.name}</span>
                    <StatusChip status={order.status} />
                  </div>
                  <p className="mt-0.5 truncate text-sm text-muted">
                    {itemCount(order)} {itemCount(order) === 1 ? 'item' : 'items'}: {(order.items || []).map((i) => i.name).join(', ')}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {orderNumber(order)} · {timeAgo(order.createdAt)} · {paymentLabel(order)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-display text-lg font-semibold tabular">{formatMoney(order.total)}</p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
              </button>
            </li>
          ))}
          {hasMore && (
            <li>
              <button type="button" className="btn-secondary w-full" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? <Spinner /> : 'Show older orders'}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
