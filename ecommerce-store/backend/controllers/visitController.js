const SiteVisit = require('../models/SiteVisit');
const Product = require('../models/Product');
const { shopDay, normalizePath, sourceFromReferrer, deviceFromUserAgent, isBot } = require('../utils/visits');

// The site sends { path, first, referrer } as plain text when a page is shown.
// "first" is true for the first page of a visit (the browser remembers this only until the tab closes).
const parseBody = (body) => {
  if (body && typeof body === 'object') return body;
  try {
    return JSON.parse(String(body || '{}'));
  } catch {
    return {};
  }
};

// Product ids that exist, refreshed every 10 minutes. Only these get their own page counter,
// so made-up product addresses can't add rows to the database without end.
const PRODUCT_IDS_TTL_MS = 10 * 60 * 1000;
let productIds = { ids: new Set(), loadedAt: 0, loading: null };

const knownProductIds = async (now = Date.now()) => {
  if (now - productIds.loadedAt < PRODUCT_IDS_TTL_MS) return productIds.ids;
  if (!productIds.loading) {
    productIds.loading = Product.find({}, { _id: 1 })
      .lean()
      .then((rows) => {
        productIds = { ids: new Set(rows.map((row) => String(row._id).toLowerCase())), loadedAt: Date.now(), loading: null };
        return productIds.ids;
      })
      .catch((error) => {
        productIds.loading = null;
        throw error;
      });
  }
  return productIds.loading;
};

const PRODUCT_PATH = /^\/products\/([a-f0-9]{24})$/;

// Works out which counters a page view adds to. Exported for the tests.
// isKnownProduct says whether a product id exists; unknown ones count as "other".
const countersFor = ({ path, first, referrer }, userAgent, isKnownProduct = () => true) => {
  let pathKey = normalizePath(path);
  const product = PRODUCT_PATH.exec(pathKey);
  if (product && !isKnownProduct(product[1])) pathKey = '/other';
  const counters = [
    { kind: 'total', key: 'views' },
    { kind: 'path', key: pathKey }
  ];
  if (first === true) {
    counters.push(
      { kind: 'total', key: 'visits' },
      { kind: 'source', key: sourceFromReferrer(referrer) },
      { kind: 'device', key: deviceFromUserAgent(userAgent) }
    );
  }
  return counters;
};

const recordVisit = async (req, res) => {
  // Answer straight away; counting must never slow the site down or show an error.
  res.status(204).end();

  const userAgent = req.get('user-agent') || '';
  if (isBot(userAgent)) return;

  const day = shopDay();
  try {
    const ids = await knownProductIds();
    const counters = countersFor(parseBody(req.body), userAgent, (id) => ids.has(id));
    await SiteVisit.bulkWrite(
      counters.map(({ kind, key }) => ({
        updateOne: {
          filter: { day, kind, key },
          update: { $inc: { count: 1 } },
          upsert: true
        }
      })),
      { ordered: false }
    );
  } catch (error) {
    console.error('Could not count a visit', error.message);
  }
};

module.exports = {
  recordVisit,
  countersFor,
  _resetProductIds: () => {
    productIds = { ids: new Set(), loadedAt: 0, loading: null };
  }
};
