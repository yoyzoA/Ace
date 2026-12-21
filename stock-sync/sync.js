#!/usr/bin/env node
// ACE QuickBooks → website stock sync. Runs on the QuickBooks PC (Windows 7 or later, Node 12).
//
//   node sync.js test    check QuickBooks, the database and GitHub, change nothing
//   node sync.js run     the daily job: export, upload, wait for Claude's change list, apply
//
// Settings: config.json next to this file (see config.example.json). Never commit it.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const qb = require('./lib/qb');
const db = require('./lib/db');
const github = require('./lib/github');
const { checkPlan } = require('./lib/plan');

const HERE = process.env.ACE_SYNC_HOME || __dirname;
const pad = (n) => (n < 10 ? '0' : '') + n;
const now = new Date();
const today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());

fs.mkdirSync(path.join(HERE, 'logs'), { recursive: true });
const logFile = path.join(HERE, 'logs', today + '.log');
const log = (...parts) => {
  const line = new Date().toTimeString().slice(0, 8) + '  ' + parts.join(' ');
  console.log(line);
  fs.appendFileSync(logFile, line + '\n');
};

const loadConfig = () => {
  const file = path.join(HERE, 'config.json');
  if (!fs.existsSync(file)) throw new Error('config.json is missing. Copy config.example.json to config.json and fill it in.');
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error('config.json is not valid (' + error.message + '). Check for a missing comma or quote, and use \\\\ in Windows paths.');
  }
  const missing = [];
  if (!cfg.mongodbUri || /<|PASTE/.test(cfg.mongodbUri)) missing.push('mongodbUri');
  if (!cfg.github || !cfg.github.token || /PASTE/.test(cfg.github.token)) missing.push('github.token');
  if (!cfg.github || !cfg.github.owner || !cfg.github.repo) missing.push('github.owner / github.repo');
  if (missing.length) throw new Error('config.json still needs: ' + missing.join(', ') + '.');
  cfg.mode = cfg.mode === 'apply' ? 'apply' : 'preview';
  cfg.waitMinutes = Number(cfg.waitMinutes) || 75;
  return cfg;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (value) => JSON.stringify(value, null, 2) + '\n';

const test = async () => {
  const cfg = loadConfig();
  let failed = 0;
  const step = async (label, fn) => {
    try {
      log('…', label);
      log('OK', label + ':', await fn());
    } catch (error) {
      failed += 1;
      log('FAILED', label + ':', error.message);
    }
  };
  await step('GitHub', async () => {
    await github.client(cfg.github).check();
    return cfg.github.owner + '/' + cfg.github.repo + ' (private)';
  });
  await step('QuickBooks', async () => {
    const items = await qb.exportItems(cfg.companyFile);
    const withStock = items.filter((i) => i.qty > 0).length;
    return items.length + ' active inventory items, ' + withStock + ' in stock';
  });
  await step('Database', async () => {
    const client = await db.connect(cfg.mongodbUri, cfg.dnsServers);
    try {
      return (await db.collections(client).products.countDocuments()) + ' website products';
    } finally {
      await client.close();
    }
  });
  log(failed ? failed + ' check(s) failed. Fix them, then run test.cmd again.' : 'All good. Mode: ' + cfg.mode + '.');
  return failed ? 1 : 0;
};

// Reads QuickBooks only and saves what it found to qb-items-preview.csv (opens in Excel).
// Needs no database or GitHub settings, so it's the first thing to try on the QuickBooks PC.
const tryQuickBooks = async () => {
  const file = path.join(HERE, 'config.json');
  let companyFile = '';
  if (fs.existsSync(file)) {
    try {
      companyFile = JSON.parse(fs.readFileSync(file, 'utf8')).companyFile || '';
    } catch (error) {
      log('config.json is not valid (' + error.message + '). Using the company file open in QuickBooks instead.');
    }
  }
  log('Reading QuickBooks' + (companyFile ? ' (' + companyFile + ')' : ' (the company file that is open)') + '…');
  const items = await qb.exportItems(companyFile);
  const cell = (v) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
  const rows = [['QuickBooks name', 'Part number', 'Sales price (USD)', 'Quantity on hand', 'Description']]
    .concat(items.map((i) => [i.fullName, i.sku, i.price, i.qty, i.description]))
    .map((r) => r.map(cell).join(','));
  const out = path.join(HERE, 'qb-items-preview.csv');
  fs.writeFileSync(out, '\ufeff' + rows.join('\r\n') + '\r\n'); // BOM so Excel reads it as UTF-8
  const inStock = items.filter((i) => i.qty > 0).length;
  const noPrice = items.filter((i) => !(i.price > 0)).length;
  log('OK: ' + items.length + ' active inventory items, ' + inStock + ' in stock, ' + noPrice + ' without a sales price.');
  log('Saved to ' + out + '. Open it in Excel and check a few items against QuickBooks.');
  return 0;
};

const run = async () => {
  const cfg = loadConfig();
  const gh = github.client(cfg.github);
  const runId = today + '-' + crypto.randomBytes(4).toString('hex');
  const report = { date: today, runId, mode: cfg.mode, startedAt: new Date().toISOString(), status: 'started' };
  let mongo = null;

  const finish = async (status, extra) => {
    Object.assign(report, extra || {}, { status, finishedAt: new Date().toISOString() });
    try {
      await gh.write('applied/' + today + '.json', json(report), 'Sync result ' + today + ': ' + status);
    } catch (error) {
      log('Could not upload the result:', error.message);
    }
    log('Finished:', status);
  };

  try {
    log('Run', runId, 'mode', cfg.mode);
    await gh.check();
    const previous = JSON.parse((await gh.read('latest/run.json')) || 'null');

    log('Reading QuickBooks…');
    const items = await qb.exportItems(cfg.companyFile);
    log('QuickBooks items:', items.length);

    log('Reading the website catalog…');
    mongo = await db.connect(cfg.mongodbUri, cfg.dnsServers);
    const cols = db.collections(mongo);
    const catalog = await db.readCatalog(cols.products);
    log('Website products:', catalog.length);

    await gh.write('latest/qb-items.json', json(items), 'QuickBooks items ' + today);
    await gh.write('latest/catalog.json', json(catalog), 'Website catalog ' + today);
    const run = { date: today, runId, startedAt: report.startedAt, qbCount: items.length, productCount: catalog.length, mode: cfg.mode };
    await gh.write('latest/run.json', json(run), 'Export ready ' + today); // Claude waits for this file
    log('Uploaded. Waiting up to', cfg.waitMinutes, 'minutes for the change list…');

    const deadline = Date.now() + cfg.waitMinutes * 60 * 1000;
    let plan = null;
    while (Date.now() < deadline) {
      const text = await gh.read('changes/' + today + '.json');
      if (text) {
        const candidate = JSON.parse(text);
        if (candidate.runId === runId) {
          plan = candidate;
          break;
        }
      }
      await sleep(Number(process.env.ACE_SYNC_POLL_MS) || 2 * 60 * 1000);
    }
    if (!plan) return await finish('no-change-list', { note: 'No change list arrived in time. Nothing was changed.' });

    const mapping = JSON.parse((await gh.read('mapping.json')) || '{}');
    const linkedCount = Object.keys(mapping).filter((k) => mapping[k] && mapping[k] !== 'ignore').length;
    const checked = checkPlan(plan, {
      date: today,
      runId,
      qbCount: items.length,
      previousQbCount: previous && previous.qbCount,
      linkedCount
    });
    if (!checked.ok) return await finish('stopped', { reason: checked.reason });

    const dryRun = cfg.mode !== 'apply';
    const backup = [];
    const result = await db.applyChanges(cols, checked, { dryRun, backup });
    if (backup.length) {
      fs.mkdirSync(path.join(HERE, 'backups'), { recursive: true });
      fs.writeFileSync(path.join(HERE, 'backups', today + '-' + runId + '.json'), json(backup));
    }
    if (!dryRun && result.created.length) {
      const latest = JSON.parse((await gh.read('mapping.json')) || '{}');
      result.created.forEach((c) => {
        latest[c.qbId] = c.productId;
      });
      await gh.write('mapping.json', json(latest), 'Link ' + result.created.length + ' new website drafts');
    }
    log('Updated', result.updated.length, 'created', result.created.length, 'skipped', result.skipped.length, 'held', checked.held.length, dryRun ? '(preview only)' : '');
    return await finish(dryRun ? 'previewed' : 'applied', { result, held: checked.held });
  } catch (error) {
    log('ERROR', error.message);
    await finish('error', { error: error.message });
    return 1;
  } finally {
    if (mongo) await mongo.close().catch(() => {});
  }
};

module.exports = { test, run, tryQuickBooks };

if (require.main === module) {
  const command = process.argv[2];
  const main = command === 'test' ? test : command === 'run' ? run : command === 'try-qb' ? tryQuickBooks : null;
  if (!main) {
    console.log('Usage: node sync.js try-qb | test | run');
    process.exit(2);
  }
  main()
    .then((code) => process.exit(code || 0))
    .catch((error) => {
      log('ERROR', error.message);
      process.exit(1);
    });
}
