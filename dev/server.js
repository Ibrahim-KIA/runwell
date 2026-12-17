'use strict';
// Local preview server: serves the built screens and runs the real resolvers
// against in-memory storage and a fake Jira. Usage: node dev/server.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Store, MemoryBackend } = require('../src/store');
const { makeJira } = require('../src/jira');
const { createService } = require('../src/service');
const { defineAll } = require('../src/resolvers');
const { createFakeJira } = require('./fake-jira');

const fake = createFakeJira();
const svc = createService({ store: new Store(new MemoryBackend()), jira: makeJira({ transport: fake.transport, route: fake.route }) });
const defs = {};
defineAll({ define: (n, fn) => { defs[n] = fn; } }, () => svc);

const root = path.join(__dirname, 'preview-build');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname.startsWith('/invoke/')) {
      const name = url.pathname.slice(8);
      let body = '';
      for await (const chunk of req) body += chunk;
      const issueKey = req.headers['x-issue-key'];
      const context = { accountId: 'preview-user', extension: issueKey ? { issue: { key: issueKey } } : {} };
      const out = defs[name] ? await defs[name]({ payload: JSON.parse(body || '{}'), context }) : { ok: false, error: `No method ${name}` };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    if (url.pathname === '/_issues') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify([...fake.issues.values()].map((i) => ({ key: i.key, summary: i.fields.summary }))));
    }
    const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(root) || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(Number(process.argv[2]) || 5173, () => console.log('RunWell preview on', Number(process.argv[2]) || 5173));
