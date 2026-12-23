// Emails to customers when staff change an order in ACE Admin: ready for pickup, delivered,
// picked up or cancelled. Sent with Amazon SES from the shop PC, only when:
//   - the customer gave an email address at checkout, and
//   - SES_ACCESS_KEY_ID, SES_SECRET_ACCESS_KEY and MAIL_FROM are set in Connection settings.
// A failed email never undoes or blocks the order change; the admin app shows what happened.
const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');

// Store facts, copied from ecommerce-store/frontend/src/data/siteConfig.js. Keep them in step.
const STORE = {
  name: 'ACE Computers',
  address: 'Hadadi Street, Batroun',
  phone: '+961 76 747 949',
  site: 'https://acecomputerslb.com'
};

const SEND_TIMEOUT_MS = 10000;

const orderNumber = (order) => `#${String(order._id || order.id || '').slice(-6).toUpperCase()}`;
const money = (value) => `$${Number(value || 0).toFixed(2).replace(/\.00$/, '')}`;
const firstName = (order) => String(order.customer?.name || '').trim().split(/\s+/)[0] || 'there';
const isPickup = (order) => order.deliveryMethod === 'pickup';

const itemLines = (order) =>
  (order.items || []).map((item) => `- ${item.quantity} x ${item.name}: ${money(item.price * item.quantity)}`);

const footer = [
  '',
  `Questions? Call or WhatsApp us on ${STORE.phone}.`,
  '',
  STORE.name,
  `${STORE.address}`,
  STORE.site
];

// What to send for each change. Returns null when the change gets no email.
const buildOrderEmail = (order, event) => {
  const number = orderNumber(order);
  const hello = `Hello ${firstName(order)},`;
  const payment = order.paymentMethod === 'WHISH' ? 'Whish' : 'cash';

  if (event === 'ready') {
    if (!isPickup(order)) return null;
    return {
      subject: `Your ${STORE.name} order ${number} is ready for pickup`,
      text: [
        hello,
        '',
        `Your order ${number} is ready. You can pick it up at our store on ${STORE.address}.`,
        '',
        ...itemLines(order),
        ...(order.pointsDiscount > 0 ? [`Points used: ${order.pointsUsed} (-${money(order.pointsDiscount)})`] : []),
        `Total: ${money(order.total)} (${payment})`,
        '',
        'Please bring your order number with you.',
        ...footer
      ].join('\n')
    };
  }

  if (event === 'Completed') {
    return {
      subject: isPickup(order)
        ? `Thanks for picking up your ${STORE.name} order ${number}`
        : `Your ${STORE.name} order ${number} has been delivered`,
      text: [
        hello,
        '',
        isPickup(order)
          ? `Thanks for picking up your order ${number}. We hope you enjoy it.`
          : `Your order ${number} has been delivered. We hope you enjoy it.`,
        ...(order.pointsEarned > 0
          ? ['', `You earned ${order.pointsEarned} ACE points with this order. Every 100 points takes $1 off a future order.`]
          : []),
        ...footer
      ].join('\n')
    };
  }

  if (event === 'Cancelled') {
    return {
      subject: `Your ${STORE.name} order ${number} has been cancelled`,
      text: [
        hello,
        '',
        `Your order ${number} has been cancelled.`,
        "If you didn't expect this, or want to order again, please get in touch.",
        ...footer
      ].join('\n')
    };
  }

  return null;
};

const emailSettings = () => ({
  accessKeyId: process.env.SES_ACCESS_KEY_ID || '',
  secretAccessKey: process.env.SES_SECRET_ACCESS_KEY || '',
  region: process.env.SES_REGION || 'eu-central-1',
  from: process.env.MAIL_FROM || '',
  replyTo: process.env.MAIL_REPLY_TO || ''
});

const isEmailConfigured = () => {
  const s = emailSettings();
  return Boolean(s.accessKeyId && s.secretAccessKey && s.from);
};

let client = null;
let clientKey = '';
const getClient = () => {
  const s = emailSettings();
  const key = `${s.region}|${s.accessKeyId}`;
  if (!client || clientKey !== key) {
    client = new SESv2Client({
      region: s.region,
      credentials: { accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey }
    });
    clientKey = key;
  }
  return client;
};

// Tests swap this to avoid sending real mail.
let transport = async (message) => {
  const s = emailSettings();
  const command = new SendEmailCommand({
    FromEmailAddress: s.from,
    Destination: { ToAddresses: [message.to] },
    ReplyToAddresses: s.replyTo ? [s.replyTo] : undefined,
    Content: {
      Simple: {
        Subject: { Data: message.subject, Charset: 'UTF-8' },
        Body: { Text: { Data: message.text, Charset: 'UTF-8' } }
      }
    }
  });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SEND_TIMEOUT_MS);
  try {
    await getClient().send(command, { abortSignal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
};
const setTransport = (fn) => {
  transport = fn;
};

// Result: { sent: true } or { sent: false, reason } where reason is shown to staff.
const sendOrderEmail = async (order, event) => {
  const to = String(order?.customer?.email || '').trim();
  const message = buildOrderEmail(order, event);
  if (!message) return { sent: false, reason: 'none' };
  if (!to) return { sent: false, reason: 'no-address' };
  if (!isEmailConfigured()) return { sent: false, reason: 'not-set-up' };
  try {
    await transport({ to, ...message });
    return { sent: true };
  } catch (error) {
    // Never log the customer's address or the AWS key.
    console.error(`Order email ${orderNumber(order)} (${event}) failed: ${error?.name || 'Error'}: ${error?.message || ''}`);
    return { sent: false, reason: 'failed', message: error?.message || 'Unknown error' };
  }
};

module.exports = { buildOrderEmail, sendOrderEmail, isEmailConfigured, setTransport, STORE };
