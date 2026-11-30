#!/usr/bin/env node
// Used by Claude's morning routine inside a checkout of the private sync repository.
//
//   node plan-cli.js suggest --data <sync repo> [--limit 3] [--out file]
//       QuickBooks items not linked yet, each with the closest website products.
//   node plan-cli.js build --data <sync repo> [--creates <file>]
//       Writes changes/<date>.json for this morning's export (date and runId from latest/run.json),
//       using mapping.json and the new drafts in --creates. Prints a summary with what would be held.
'use strict';
const fs = require('fs');
const path = require('path');
const { buildPlan, checkPlan, suggest } = require('../lib/plan');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dataDir = flag('data');
if (!dataDir) {
  console.error('--data <path to the sync repository> is required');
  process.exit(2);
}
const readJson = (rel, fallback) => {
  const file = path.isAbsolute(rel) ? rel : path.join(dataDir, rel);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
};

const run = readJson('latest/run.json', null);
const qbItems = readJson('latest/qb-items.json', []);
const catalog = readJson('latest/catalog.json', []);
const mapping = readJson('mapping.json', {});

if (args[0] === 'suggest') {
  const out = suggest(qbItems, catalog, mapping, Number(flag('limit')) || 3);
  const text = JSON.stringify(out, null, 2);
  if (flag('out')) fs.writeFileSync(flag('out'), text);
  else console.log(text);
  console.error(out.length + ' QuickBooks items are not linked yet.');
} else if (args[0] === 'build') {
  if (!run) {
    console.error('latest/run.json is missing: no export yet.');
    process.exit(1);
  }
  const creates = flag('creates') ? readJson(flag('creates'), []) : [];
  const plan = buildPlan({ qbItems, catalog, mapping, creates, date: run.date, runId: run.runId });
  const linkedCount = Object.keys(mapping).filter((k) => mapping[k] && mapping[k] !== 'ignore').length;
  const check = checkPlan(plan, { date: run.date, runId: run.runId, qbCount: qbItems.length, previousQbCount: 0, linkedCount });
  fs.mkdirSync(path.join(dataDir, 'changes'), { recursive: true });
  const file = path.join(dataDir, 'changes', run.date + '.json');
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + '\n');
  console.log(
    JSON.stringify(
      {
        file: path.relative(dataDir, file),
        date: run.date,
        linked: linkedCount,
        updates: plan.updates.length,
        stockChanges: plan.updates.filter((u) => u.set.stock !== undefined).length,
        priceChanges: plan.updates.filter((u) => u.set.price !== undefined).length,
        creates: plan.creates.length,
        unmatchedQb: plan.unmatchedQb.length,
        unlinkedProducts: plan.unlinkedProducts.length,
        notes: plan.notes,
        wouldStop: check.ok ? null : check.reason,
        held: check.held
      },
      null,
      2
    )
  );
} else {
  console.error('Usage: plan-cli.js suggest|build --data <dir>');
  process.exit(2);
}
