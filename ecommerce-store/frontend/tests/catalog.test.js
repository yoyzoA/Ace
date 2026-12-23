// The build's catalog fetch (scripts/lib/catalog.mjs). Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const product = { _id: '6b197d061e33f572c1024575', name: 'Sample', price: 10 };

test('a busy API (504) is tried again, and both build scripts share one fetch', async () => {
  let calls = 0;
  const server = createServer((req, res) => {
    calls += 1;
    if (calls === 1) {
      res.statusCode = 504;
      return res.end('Gateway timeout');
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [product, { _id: '../bad', name: 'Bad id' }] }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const dir = mkdtempSync(path.join(tmpdir(), 'ace-catalog-'));

  try {
    process.env.VITE_API_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.ACE_CATALOG_CACHE = path.join(dir, 'catalog.json');
    const first = await import(`../scripts/lib/catalog.mjs?first`);
    const products = await first.fetchCatalog({ retryDelaysMs: [10] });
    assert.deepEqual(products.map((p) => p.id), ['6b197d061e33f572c1024575']);
    assert.equal(calls, 2);

    // a second script (fresh module) reads the saved copy instead of calling the API
    const second = await import(`../scripts/lib/catalog.mjs?second`);
    assert.equal((await second.fetchCatalog({ retryDelaysMs: [] })).length, 1);
    assert.equal(calls, 2);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.VITE_API_BASE_URL;
    delete process.env.ACE_CATALOG_CACHE;
  }
});

test('a 4xx answer is not retried', async () => {
  let calls = 0;
  const server = createServer((req, res) => {
    calls += 1;
    res.statusCode = 404;
    res.end('nope');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const dir = mkdtempSync(path.join(tmpdir(), 'ace-catalog-'));
  try {
    process.env.VITE_API_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.ACE_CATALOG_CACHE = path.join(dir, 'catalog.json');
    const mod = await import(`../scripts/lib/catalog.mjs?notfound`);
    await assert.rejects(mod.fetchCatalog({ retryDelaysMs: [10, 10] }), /404/);
    assert.equal(calls, 1);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.VITE_API_BASE_URL;
    delete process.env.ACE_CATALOG_CACHE;
  }
});
