// ACE points: the rules, in one place. Pure functions, no database.
//
// Customers have no logins, so points belong to the phone number they give at checkout.
// They earn points when an order is marked Completed, on what they paid for the items
// (never the delivery fee), and spend them as a discount that staff apply in ACE Admin
// after confirming on the phone or WhatsApp that it really is that customer.
//
// The website explains these rules from `points` in frontend/src/data/siteConfig.js.
// Keep the two in step.

const RULES = Object.freeze({
  pointsPerDollar: 1, // earned per whole US dollar paid for items
  pointsPerDollarOff: 100, // 100 points = $1 off
  minToSpend: 500, // points needed before any can be spent ($5)
  expiryMonths: 12 // points expire this long after the customer's last completed order
});

// One key per customer, whatever way they typed the number.
// Lebanese numbers ("03 123 456", "+961 3 123 456", "00961 76 747 949", "76747949") all become
// "961" + the national number without its leading 0. A number typed with + or 00 and another
// country code keeps its digits as they are.
const phoneKey = (value) => {
  const raw = String(value || '').trim();
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const international = raw.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('961')) return `961${digits.slice(3).replace(/^0+/, '')}`;
  if (international) return digits;
  return `961${digits.replace(/^0+/, '')}`;
};

// Points earned by a completed order: whole dollars paid for the items, after any points discount.
const pointsEarnedFor = (order) => {
  const subtotal = Number(order?.subtotal) || 0;
  const discount = Number(order?.pointsDiscount) || 0;
  const paid = Math.max(subtotal - discount, 0);
  return Math.floor(paid + 1e-9) * RULES.pointsPerDollar;
};

// How many points a pending order can use, given the points free to spend.
// Whole dollars only (multiples of 100 points), never more than the items cost.
const pointsToUse = (available, subtotal) => {
  const free = Math.floor(Number(available) || 0);
  if (free < RULES.minToSpend) return 0;
  const maxDollars = Math.floor((Number(subtotal) || 0) + 1e-9);
  const dollars = Math.min(Math.floor(free / RULES.pointsPerDollarOff), maxDollars);
  return dollars * RULES.pointsPerDollarOff;
};

const discountFor = (points) => (Number(points) || 0) / RULES.pointsPerDollarOff;

// When an account's points expire: expiryMonths after the last completed order.
const expiresAt = (lastEarnedAt) => {
  if (!lastEarnedAt) return null;
  const date = new Date(lastEarnedAt);
  if (Number.isNaN(date.getTime())) return null;
  date.setMonth(date.getMonth() + RULES.expiryMonths);
  return date;
};

// Expired when the date has passed, there is something to expire, and none of it is
// held by a pending order (those wait until the order is completed or cancelled).
const isExpired = (account, now = new Date()) => {
  if (!account || !(account.balance > 0) || account.held > 0) return false;
  const until = expiresAt(account.lastEarnedAt);
  return Boolean(until) && until <= now;
};

module.exports = {
  RULES,
  phoneKey,
  pointsEarnedFor,
  pointsToUse,
  discountFor,
  expiresAt,
  isExpired
};
