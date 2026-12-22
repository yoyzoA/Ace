// Tests for finding the database when the network's DNS can't answer SRV lookups.
// No network: the lookups and the web requests are fakes. Run: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveDatabaseLink, parseSrvLink, standardLink, parseTxt } = require('../lib/mongoAddress');

const LINK = 'mongodb+srv://shop:p%40ss@cluster0.ab1cd.mongodb.net/ace?retryWrites=true&w=majority&appName=Cluster0';
const SERVERS = [0, 1, 2].map((n) => `ac-xyz-shard-00-0${n}.ab1cd.mongodb.net`);

const fail = (code) => async () => {
  throw Object.assign(new Error(`querySrv ${code} _mongodb._tcp.cluster0.ab1cd.mongodb.net`), { code });
};
const never = () => new Promise(() => {});
const ok = async () => SERVERS.map((name) => ({ name, port: 27017, priority: 0, weight: 0 }));

const dohAnswer = (records, txt) => async (url) => {
  const isSrv = url.includes('type=SRV');
  return {
    ok: true,
    status: 200,
    json: async () => ({
      Status: 0,
      Answer: isSrv
        ? records.map((name) => ({ name: '_mongodb._tcp.cluster0.ab1cd.mongodb.net', type: 33, data: `0 0 27017 ${name}.` }))
        : [{ name: 'cluster0.ab1cd.mongodb.net', type: 16, data: `"${txt}"` }]
    })
  };
};

const quiet = () => {};

test('reads the parts of a mongodb+srv link', () => {
  assert.deepEqual(parseSrvLink(LINK), {
    userInfo: 'shop:p%40ss',
    host: 'cluster0.ab1cd.mongodb.net',
    path: '/ace',
    query: 'retryWrites=true&w=majority&appName=Cluster0'
  });
  assert.equal(parseSrvLink('mongodb://localhost:27017/ace'), null);
  assert.equal(parseSrvLink('mongodb+srv://user:pw@cluster0.mongodb.net:27017/'), null);
  assert.deepEqual(parseSrvLink('mongodb+srv://cluster0.ab1cd.mongodb.net'), {
    userInfo: '',
    host: 'cluster0.ab1cd.mongodb.net',
    path: '/',
    query: ''
  });
});

test('a normal link is left alone when this network can look it up', async () => {
  const result = await resolveDatabaseLink(LINK, { resolveSrv: ok, log: quiet });
  assert.deepEqual(result, { uri: LINK, how: 'normal' });
  assert.deepEqual(await resolveDatabaseLink('mongodb://localhost/ace', { log: quiet }), { uri: 'mongodb://localhost/ace', how: 'not-needed' });
});

test('falls back to public DNS when the network fails the lookup', async () => {
  let switched = false;
  const result = await resolveDatabaseLink(LINK, {
    resolveSrv: fail('ESERVFAIL'),
    publicResolveSrv: ok,
    usePublicDns: () => {
      switched = true;
    },
    log: quiet
  });
  assert.deepEqual(result, { uri: LINK, how: 'public-dns' });
  assert.equal(switched, true);
});

test('when DNS fails and public DNS never answers, it finds the servers over HTTPS and writes a standard link', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const logs = [];
  const pending = resolveDatabaseLink(LINK, {
    resolveSrv: fail('ETIMEOUT'),
    publicResolveSrv: never,
    fetchImpl: dohAnswer(SERVERS, 'authSource=admin&replicaSet=atlas-q1w2e3-shard-0'),
    log: (m) => logs.push(m)
  });
  // Let the first lookup fail, then run out the public DNS time limit.
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(8000);
  const result = await pending;
  assert.equal(result.how, 'https');
  assert.equal(
    result.uri,
    'mongodb://shop:p%40ss@ac-xyz-shard-00-00.ab1cd.mongodb.net:27017,ac-xyz-shard-00-01.ab1cd.mongodb.net:27017,ac-xyz-shard-00-02.ab1cd.mongodb.net:27017/ace?authSource=admin&replicaSet=atlas-q1w2e3-shard-0&retryWrites=true&w=majority&appName=Cluster0&tls=true'
  );
  assert.match(logs.join('\n'), /Public DNS lookup failed too \(ETIMEOUT\)/);
  assert.match(logs.join('\n'), /through cloudflare-dns\.com/);
  // The password never appears in the log.
  assert.ok(!logs.join('\n').includes('p%40ss'));
});

test('tries Google when Cloudflare fails', async () => {
  const google = dohAnswer(SERVERS, 'authSource=admin&replicaSet=rs0');
  const result = await resolveDatabaseLink(LINK, {
    resolveSrv: fail('ESERVFAIL'),
    publicResolveSrv: fail('ECONNREFUSED'),
    fetchImpl: async (url, opts) => {
      if (url.startsWith('https://cloudflare-dns.com')) throw new Error('fetch failed');
      return google(url, opts);
    },
    log: quiet
  });
  assert.equal(result.how, 'https');
  assert.match(result.uri, /replicaSet=rs0/);
});

test('refuses servers outside the link\'s own domain', async () => {
  await assert.rejects(
    resolveDatabaseLink(LINK, {
      resolveSrv: fail('ESERVFAIL'),
      publicResolveSrv: fail('ESERVFAIL'),
      fetchImpl: dohAnswer(['evil.example.com'], 'authSource=admin'),
      log: quiet
    }),
    /couldn't look up the database address/
  );
});

test('only safe options come from DNS, and the link\'s own options win', () => {
  assert.throws(() => parseTxt('authSource=admin&tlsInsecure=true'), /Unexpected database option/);
  const uri = standardLink(
    { userInfo: '', host: 'c.ab.mongodb.net', path: '/', query: 'authSource=other&ssl=true' },
    [{ name: 'a.ab.mongodb.net', port: 27017 }],
    'authSource=admin&replicaSet=rs0'
  );
  assert.equal(uri, 'mongodb://a.ab.mongodb.net:27017/?authSource=other&replicaSet=rs0&ssl=true');
});

test('when every lookup fails, the error says it was the address lookup', async () => {
  await assert.rejects(
    resolveDatabaseLink(LINK, {
      resolveSrv: fail('ESERVFAIL'),
      publicResolveSrv: fail('ESERVFAIL'),
      fetchImpl: async () => {
        throw new Error('fetch failed');
      },
      log: quiet
    }),
    (error) => error.code === 'ETIMEOUT' && /querySrv/.test(error.message)
  );
});
