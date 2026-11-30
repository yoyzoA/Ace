// Minimal GitHub contents API client for the private sync repository. Node 12 compatible.
'use strict';
const https = require('https');

const request = (token, method, apiPath, body, accept) =>
  new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = https.request(
      {
        host: 'api.github.com',
        path: apiPath,
        method,
        headers: {
          Authorization: 'Bearer ' + token,
          'User-Agent': 'ace-stock-sync',
          Accept: accept || 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {})
        },
        timeout: 60000
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('timeout', () => req.destroy(new Error('GitHub did not answer in time.')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

const client = ({ owner, repo, token, branch }) => {
  const base = '/repos/' + owner + '/' + repo + '/contents/';
  const ref = branch ? '?ref=' + encodeURIComponent(branch) : '';

  const explain = (res, what) => {
    if (res.status === 401) return new Error('GitHub rejected the token in config.json (expired or mistyped).');
    if (res.status === 403 || res.status === 404) {
      return new Error('GitHub: no access to ' + owner + '/' + repo + ' (' + what + '). Check the repository name and that the token has Contents read and write on it.');
    }
    return new Error('GitHub error ' + res.status + ' while ' + what + ': ' + res.text.slice(0, 200));
  };

  const sha = async (path) => {
    const res = await request(token, 'GET', base + encodePath(path) + ref);
    if (res.status === 404) return null;
    if (res.status !== 200) throw explain(res, 'reading ' + path);
    return JSON.parse(res.text).sha;
  };

  // Returns the file's text, or null if it doesn't exist.
  const read = async (path) => {
    const res = await request(token, 'GET', base + encodePath(path) + ref, null, 'application/vnd.github.raw');
    if (res.status === 404) return null;
    if (res.status !== 200) throw explain(res, 'reading ' + path);
    return res.text;
  };

  const write = async (path, content, message) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const body = { message, content: Buffer.from(content, 'utf8').toString('base64') };
      const existing = await sha(path);
      if (existing) body.sha = existing;
      if (branch) body.branch = branch;
      const res = await request(token, 'PUT', base + encodePath(path), body);
      if (res.status === 200 || res.status === 201) return;
      if (res.status !== 409 && res.status !== 422) throw explain(res, 'saving ' + path);
    }
    throw new Error('GitHub: could not save ' + path + ' after 3 tries.');
  };

  const check = async () => {
    const res = await request(token, 'GET', '/repos/' + owner + '/' + repo);
    if (res.status !== 200) throw explain(res, 'opening the repository');
    const info = JSON.parse(res.text);
    if (!info.private) throw new Error('The repository ' + owner + '/' + repo + ' is public. Make it private: it holds your stock list.');
    return info;
  };

  return { read, write, check };
};

module.exports = { client };
