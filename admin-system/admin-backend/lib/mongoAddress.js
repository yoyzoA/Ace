// Finds the database servers behind a mongodb+srv:// link, even on networks whose DNS can't
// answer the special lookups (SRV and TXT records) that kind of link needs.
//
// Order: this computer's normal DNS, then public DNS (1.1.1.1, 8.8.8.8), then DNS over HTTPS
// (Cloudflare, then Google). Each step has a time limit, so a lookup that never answers can't
// leave the app waiting forever. When only DNS over HTTPS works, the link is rewritten to the
// standard mongodb:// form with the server names filled in, which needs no SRV lookup.
const dns = require('dns');

const PUBLIC_DNS = ['1.1.1.1', '8.8.8.8'];
const DOH_SERVERS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];
const LOOKUP_TIMEOUT_MS = 8000;

const SRV_LINK = /^mongodb\+srv:\/\/(?:([^@/?#]*)@)?([^/?#]+)(\/[^?#]*)?(?:\?([^#]*))?$/i;

const parseSrvLink = (uri) => {
  const match = SRV_LINK.exec(String(uri || '').trim());
  if (!match) return null;
  const [, userInfo, host, path, query] = match;
  if (host.includes(':') || host.includes(',') || host.split('.').length < 3) return null;
  return { userInfo: userInfo || '', host: host.toLowerCase(), path: path || '/', query: query || '' };
};

const withTimeout = (promise, ms, label) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`${label} timed out`), { code: 'ETIMEOUT' })), ms);
    })
  ]).finally(() => clearTimeout(timer));
};

// The servers must be in the same domain as the link (the same check the MongoDB driver makes),
// so a bad DNS answer can't point the app at someone else's server.
const parentDomain = (host) => host.split('.').slice(1).join('.');
const checkTargets = (host, records) => {
  if (!records.length) throw Object.assign(new Error(`No database servers listed for ${host}`), { code: 'ENODATA' });
  const parent = `.${parentDomain(host)}`;
  records.forEach((r) => {
    const name = String(r.name || '').toLowerCase().replace(/\.$/, '');
    if (!name.endsWith(parent)) throw new Error(`Database server ${name} is not in ${parent.slice(1)}`);
  });
};

// Only these options may come from the TXT record (same rule as the driver).
const ALLOWED_TXT_OPTIONS = new Set(['authsource', 'replicaset', 'loadbalanced']);
const parseTxt = (text) => {
  const options = new URLSearchParams(String(text || '').replace(/^"|"$/g, ''));
  for (const key of options.keys()) {
    if (!ALLOWED_TXT_OPTIONS.has(key.toLowerCase())) throw new Error(`Unexpected database option ${key} in DNS`);
  }
  return options;
};

/* ---------- DNS over HTTPS (JSON API, which Cloudflare and Google both answer) ---------- */

const DNS_TYPES = { SRV: 33, TXT: 16 };

const dohQuery = async (server, name, type, fetchImpl) => {
  const url = `${server}?name=${encodeURIComponent(name)}&type=${type}`;
  const response = await withTimeout(
    fetchImpl(url, { headers: { accept: 'application/dns-json' } }),
    LOOKUP_TIMEOUT_MS,
    `Lookup through ${new URL(server).hostname}`
  );
  if (!response.ok) throw new Error(`${new URL(server).hostname} answered ${response.status}`);
  const body = await response.json();
  if (body.Status !== 0 && body.Status !== 3) throw new Error(`${new URL(server).hostname} lookup failed (${body.Status})`);
  return (body.Answer || []).filter((a) => a.type === DNS_TYPES[type]).map((a) => String(a.data));
};

const dohSrv = async (host, server, fetchImpl) => {
  const answers = await dohQuery(server, `_mongodb._tcp.${host}`, 'SRV', fetchImpl);
  // "0 0 27017 ac-abc-shard-00-00.xyz.mongodb.net."
  const records = answers.map((data) => {
    const [priority, weight, port, name] = data.trim().split(/\s+/);
    return { priority: Number(priority), weight: Number(weight), port: Number(port), name: String(name || '').replace(/\.$/, '') };
  });
  checkTargets(host, records);
  let txt = '';
  try {
    const texts = await dohQuery(server, host, 'TXT', fetchImpl);
    txt = texts.join('').replace(/"\s*"/g, '').replace(/"/g, '');
  } catch {
    // Atlas links work without the TXT options if the link itself names them; carry on.
  }
  return { records, txt };
};

// mongodb://user:pass@server1:27017,server2:27017/db?authSource=admin&replicaSet=…&tls=true&…
const standardLink = (parsed, records, txt) => {
  const options = parseTxt(txt);
  new URLSearchParams(parsed.query).forEach((value, key) => options.set(key, value));
  const hasTls = [...options.keys()].some((k) => /^(tls|ssl)$/i.test(k));
  if (!hasTls) options.set('tls', 'true');
  const hosts = records.map((r) => `${r.name}:${r.port || 27017}`).join(',');
  const auth = parsed.userInfo ? `${parsed.userInfo}@` : '';
  return `mongodb://${auth}${hosts}${parsed.path}?${options.toString()}`;
};

/*
  Works out how to reach the database. Returns { uri, how }: the link to connect with, and which
  lookup worked ('normal', 'public-dns', 'https' or 'not-needed'). Throws if nothing worked.
  `deps` lets the tests swap in fake lookups.
*/
const resolveDatabaseLink = async (uri, deps = {}) => {
  const {
    log = (message) => console.error(message),
    resolveSrv = (name) => dns.promises.resolveSrv(name),
    publicResolveSrv = (name) => {
      const resolver = new dns.promises.Resolver({ timeout: 2500, tries: 2 });
      resolver.setServers(PUBLIC_DNS);
      return resolver.resolveSrv(name);
    },
    usePublicDns = () => dns.setServers(PUBLIC_DNS),
    fetchImpl = globalThis.fetch
  } = deps;

  const parsed = parseSrvLink(uri);
  if (!parsed) return { uri, how: 'not-needed' };
  const name = `_mongodb._tcp.${parsed.host}`;

  try {
    checkTargets(parsed.host, await withTimeout(resolveSrv(name), LOOKUP_TIMEOUT_MS, 'Database lookup'));
    return { uri, how: 'normal' };
  } catch (error) {
    log(`Database lookup with this network's DNS failed (${error.code || error.message}); trying public DNS.`);
  }

  try {
    checkTargets(parsed.host, await withTimeout(publicResolveSrv(name), LOOKUP_TIMEOUT_MS, 'Public DNS lookup'));
    usePublicDns();
    return { uri, how: 'public-dns' };
  } catch (error) {
    log(`Public DNS lookup failed too (${error.code || error.message}); trying a secure web lookup.`);
  }

  if (typeof fetchImpl !== 'function') throw Object.assign(new Error('querySrv ETIMEOUT: no way left to look up the database'), { code: 'ETIMEOUT' });
  let lastError;
  for (const server of DOH_SERVERS) {
    try {
      const { records, txt } = await dohSrv(parsed.host, server, fetchImpl);
      log(`Found the database servers through ${new URL(server).hostname}.`);
      return { uri: standardLink(parsed, records, txt), how: 'https' };
    } catch (error) {
      lastError = error;
      log(`Lookup through ${new URL(server).hostname} failed (${error.message}).`);
    }
  }
  throw Object.assign(new Error(`querySrv ETIMEOUT: couldn't look up the database address (${lastError?.message})`), {
    code: 'ETIMEOUT'
  });
};

module.exports = { resolveDatabaseLink, parseSrvLink, standardLink, parseTxt, LOOKUP_TIMEOUT_MS };
