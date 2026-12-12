const SiteVisit = require('../models/SiteVisit');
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

// Works out which counters a page view adds to. Exported for the tests.
const countersFor = ({ path, first, referrer }, userAgent) => {
  const counters = [
    { kind: 'total', key: 'views' },
    { kind: 'path', key: normalizePath(path) }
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
  const counters = countersFor(parseBody(req.body), userAgent);
  try {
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

module.exports = { recordVisit, countersFor };
