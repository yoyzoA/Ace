// Calendar days in the shop's time zone (Beirut), so "today" in ACE Admin matches the shop clock
// and the days the website's visit counter uses (ecommerce-store/backend/utils/visits.js).
const SHOP_TIME_ZONE = 'Asia/Beirut';

const shopDay = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: SHOP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);

const wallClockParts = (instant) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SHOP_TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(instant);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
};

// The moment a Beirut calendar day starts, e.g. '2026-12-12' -> 2026-12-11T22:00:00Z.
const dayStart = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  const midnightAsUtc = Date.UTC(y, m - 1, d);
  let guess = midnightAsUtc;
  // Two passes handle the summer-time change, which Lebanon makes at midnight.
  for (let i = 0; i < 2; i += 1) {
    const offset = wallClockParts(new Date(guess)) - guess;
    guess = midnightAsUtc - offset;
  }
  return new Date(guess);
};

const addDays = (day, count) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + count)).toISOString().slice(0, 10);
};

const RANGE_DAYS = { today: 1, '7d': 7, '30d': 30, '90d': 90 };
const DEFAULT_RANGE = '30d';

const daysEnding = (lastDay, count) => Array.from({ length: count }, (_, i) => addDays(lastDay, i - (count - 1)));

// The days in a range, oldest first, ending today, where the range starts and ends, and the
// same number of days just before it (for "compared with the previous 30 days").
const rangeDays = (range, now = new Date()) => {
  const key = Object.prototype.hasOwnProperty.call(RANGE_DAYS, range) ? range : DEFAULT_RANGE;
  const count = RANGE_DAYS[key];
  const today = shopDay(now);
  const days = daysEnding(today, count);
  const previousDays = daysEnding(addDays(days[0], -1), count);
  return {
    range: key,
    days,
    start: dayStart(days[0]),
    end: dayStart(addDays(today, 1)),
    previousDays,
    previousStart: dayStart(previousDays[0])
  };
};

module.exports = { SHOP_TIME_ZONE, shopDay, dayStart, addDays, rangeDays, RANGE_DAYS, DEFAULT_RANGE };
