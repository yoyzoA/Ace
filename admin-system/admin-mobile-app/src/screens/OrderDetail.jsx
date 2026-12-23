import { useEffect, useState } from 'react';
import { ArrowLeft, MapPin, MessageCircle, Phone } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatMoney, orderNumber, paymentLabel, phoneDigits, whatsappNumber } from '../lib/format';
import { ErrorBox, Loading, Spinner, StatusChip } from '../components/ui';

export default function OrderDetail({ orderId, onClose, onChanged, showToast }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = async () => {
    setError('');
    try {
      setOrder(await api.getOrder(orderId));
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const changeStatus = async (status) => {
    const question =
      status === 'Completed'
        ? 'Mark this order as delivered? Its items come out of stock.'
        : 'Cancel this order? Its items become available on the website again.';
    if (!window.confirm(question)) return;
    setBusy(status);
    try {
      const updated = await api.setOrderStatus(orderId, status);
      setOrder(updated);
      onChanged();
      showToast(status === 'Completed' ? 'Marked as delivered.' : 'Order cancelled.');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const phone = order?.customer?.phone;
  const firstName = order?.customer?.name?.split(' ')[0] || '';
  const greeting = order
    ? `Hello ${firstName}, this is ACE Computers about your order ${orderNumber(order)} (${formatMoney(order.total)}). `
    : '';

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-canvas animate-slide-in">
      <header className="safe-top flex items-center gap-2 border-b border-line bg-panel px-2 pb-2">
        <button type="button" className="btn px-3 text-ink" onClick={onClose} aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h2 className="font-display text-lg font-semibold">Order {order ? orderNumber(order) : ''}</h2>
        {order && <StatusChip status={order.status} />}
      </header>

      <div className="flex-1 overflow-y-auto pb-6">
        {error && <ErrorBox message={error} onRetry={load} />}
        {!order && !error && <Loading />}
        {order && (
          <div className="space-y-3 p-4">
            <section className="card p-4">
              <p className="font-display text-xl font-semibold">{order.customer?.name}</p>
              <p className="mt-1 flex items-start gap-1.5 text-sm text-muted">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" />{' '}
                {order.deliveryMethod === 'pickup'
                  ? `Picks up at the store${order.readyAt ? ' (ready)' : ''}`
                  : order.customer?.location}
              </p>
              <p className="mt-1 text-sm text-muted">
                {phone} · ordered {formatDate(order.createdAt)}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <a className="btn bg-[#1f9d55] text-white" href={`https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(greeting)}`}>
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
                <a className="btn-secondary" href={`tel:${phoneDigits(phone)}`}>
                  <Phone className="h-4 w-4" /> Call
                </a>
              </div>
            </section>

            <section className="card divide-y divide-line">
              {(order.items || []).map((item) => (
                <div key={`${item.productId}`} className="flex items-center gap-3 p-3.5">
                  {item.image ? (
                    <img src={item.image} alt="" className="h-12 w-12 shrink-0 rounded-lg bg-white object-contain" />
                  ) : (
                    <div className="h-12 w-12 shrink-0 rounded-lg bg-sunken" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-snug">{item.name}</p>
                    <p className="text-xs text-muted">
                      {item.quantity} × {formatMoney(item.price)}
                    </p>
                  </div>
                  <p className="tabular text-sm font-semibold">{formatMoney(item.price * item.quantity)}</p>
                </div>
              ))}
              <div className="space-y-1 p-3.5 text-sm">
                <div className="flex justify-between text-muted">
                  <span>{order.deliveryMethod === 'pickup' ? 'Store pickup' : 'Delivery'}</span>
                  <span className="tabular">{formatMoney(order.deliveryFee)}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>Total, paid by {paymentLabel(order).toLowerCase()}</span>
                  <span className="tabular">{formatMoney(order.total)}</span>
                </div>
                {order.paymentMethod === 'WHISH' && order.status === 'Pending' && (
                  <p className="pt-1 text-xs text-muted">Send the customer the Whish details on WhatsApp.</p>
                )}
              </div>
            </section>

            {order.status === 'Pending' ? (
              <section className="space-y-2">
                <button type="button" className="btn-primary w-full" disabled={Boolean(busy)} onClick={() => changeStatus('Completed')}>
                  {busy === 'Completed' ? <Spinner className="h-5 w-5 text-white" /> : null} Mark as delivered
                </button>
                <button type="button" className="btn-danger w-full" disabled={Boolean(busy)} onClick={() => changeStatus('Cancelled')}>
                  {busy === 'Cancelled' ? <Spinner /> : null} Cancel order
                </button>
              </section>
            ) : (
              <p className="px-1 text-sm text-muted">
                {order.status === 'Completed' ? `Delivered ${formatDate(order.completedAt)}.` : 'This order was cancelled.'}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
