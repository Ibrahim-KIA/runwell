'use strict';
// An in-memory stand-in for the Jira REST API, used by tests and the local
// preview. Only the endpoints RunWell calls are implemented.

function route(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += encodeURIComponent(String(v)) + strings[i + 1]; });
  return out;
}

function createFakeJira({ projects = [{ id: '10000', key: 'MNT', name: 'Plant Maintenance' }] } = {}) {
  const issues = new Map();
  const comments = [];
  let seq = 0;
  const res = (status, body) => ({ status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
  async function transport(path, init = {}) {
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    const [p] = path.split('?');
    if (method === 'GET' && p === '/rest/api/3/project/search') return res(200, { values: projects });
    let m = p.match(/^\/rest\/api\/3\/issue\/createmeta\/([^/]+)\/issuetypes$/);
    if (m) {
      if (!projects.find((x) => x.key === decodeURIComponent(m[1]))) return res(404, { errorMessages: ['Project not found'] });
      return res(200, { issueTypes: [{ id: '10001', name: 'Task', subtask: false }, { id: '10002', name: 'Bug', subtask: false }, { id: '10003', name: 'Sub-task', subtask: true }] });
    }
    if (method === 'POST' && p === '/rest/api/3/issue') {
      const f = body.fields;
      if (!projects.find((x) => x.key === f.project.key)) return res(400, { errors: { project: 'valid project is required' } });
      if (!f.summary) return res(400, { errors: { summary: 'You must specify a summary of the issue.' } });
      seq += 1;
      const key = `${f.project.key}-${seq}`;
      issues.set(key, { key, id: String(10000 + seq), fields: { ...f, status: { name: 'To Do', statusCategory: { key: 'new' } }, created: new Date().toISOString() } });
      return res(201, { id: String(10000 + seq), key });
    }
    m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)\/comment$/);
    if (m && method === 'POST') {
      const key = decodeURIComponent(m[1]);
      if (!issues.has(key)) return res(404, { errorMessages: ['Issue does not exist'] });
      comments.push({ key, body: body.body });
      return res(201, { id: String(comments.length) });
    }
    m = p.match(/^\/rest\/api\/3\/issue\/([^/]+)$/);
    if (m && method === 'GET') {
      const it = issues.get(decodeURIComponent(m[1]));
      if (!it) return res(404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] });
      return res(200, it);
    }
    return res(404, { errorMessages: [`Fake Jira has no ${method} ${p}`] });
  }
  return { transport, route, issues, comments };
}

module.exports = { createFakeJira, route };
