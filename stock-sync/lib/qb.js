// Runs qb-export.ps1 in 32-bit PowerShell and turns the qbXML answer into a plain item list.
// Node 12 compatible (Windows 7): no optional chaining or ?? here.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const parser = require('fast-xml-parser');

const powershell32 = () => {
  const windir = process.env.windir || process.env.WINDIR || 'C:\\Windows';
  const wow = path.join(windir, 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  if (fs.existsSync(wow)) return wow; // 64-bit Windows: use the 32-bit copy
  return path.join(windir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
};

const EXIT_HELP = {
  2: "Couldn't connect to QuickBooks.",
  3: 'QuickBooks did not allow this app to read the company file.',
  4: 'QuickBooks returned an error.'
};

const runExport = (companyFile) =>
  new Promise((resolve, reject) => {
    const outFile = path.join(os.tmpdir(), 'ace-qb-items-' + Date.now() + '.xml');
    const script = path.join(__dirname, '..', 'qb-export.ps1');
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-OutFile', outFile];
    if (companyFile) args.push('-CompanyFile', companyFile);
    execFile(powershell32(), args, { windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const code = typeof error.code === 'number' ? error.code : null;
        const reason = (stderr || '').trim() || error.message;
        return reject(new Error((EXIT_HELP[code] || 'The QuickBooks export failed.') + ' ' + reason));
      }
      try {
        const xml = fs.readFileSync(outFile, 'utf8');
        fs.unlinkSync(outFile);
        resolve(xml);
      } catch (readError) {
        reject(readError);
      }
    });
  });

const asArray = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const text = (value) => (value === undefined || value === null ? '' : String(value).trim());
const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

// Only what the website needs. Purchase cost, vendor and accounts are left out on purpose.
const parseItems = (xml) => {
  const doc = parser.parse(xml, { ignoreAttributes: false, parseNodeValue: false, trimValues: true });
  const rs = doc && doc.QBXML && doc.QBXML.QBXMLMsgsRs && doc.QBXML.QBXMLMsgsRs.ItemInventoryQueryRs;
  if (!rs) throw new Error('QuickBooks answer had no item list.');
  return asArray(rs.ItemInventoryRet).map((item) => {
    const parent = item.ParentRef ? text(item.ParentRef.FullName) : '';
    const qty = num(item.QuantityOnHand);
    return {
      id: text(item.ListID),
      name: text(item.Name),
      fullName: text(item.FullName),
      parent,
      sku: text(item.ManufacturerPartNumber),
      description: text(item.SalesDesc),
      price: num(item.SalesPrice),
      qty: qty === null ? 0 : qty,
      modified: text(item.TimeModified)
    };
  });
};

const exportItems = async (companyFile) => parseItems(await runExport(companyFile));

module.exports = { exportItems, parseItems };
