'use strict';
// Thin Jira REST client. The transport is injected: in Forge it is
// api.asUser()/asApp().requestJira with the route template tag; in tests and
// the local preview it is a fake Jira.

function text(t) {
  return { type: 'text', text: String(t) };
}
function para(t) {
  return { type: 'paragraph', content: t ? [text(t)] : [] };
}
function heading(t, level = 3) {
  return { type: 'heading', attrs: { level }, content: [text(t)] };
}
function bullets(items) {
  return {
    type: 'bulletList',
    content: items.map((i) => ({ type: 'listItem', content: [para(i)] })),
  };
}
// Builds an Atlassian Document Format body from simple blocks:
// strings become paragraphs, {h} headings, {list} bullet lists.
function adf(blocks) {
  return {
    type: 'doc',
    version: 1,
    content: blocks.filter(Boolean).map((b) => {
      if (typeof b === 'string') return para(b);
      if (b.h) return heading(b.h, b.level);
      if (b.list) return bullets(b.list);
      return para('');
    }),
  };
}

class JiraError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function call(transport, route, init) {
  const res = await transport(route, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...((init && init.headers) || {}) },
  });
  const raw = await res.text();
  let body = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    body = raw;
  }
  if (res.status >= 400) {
    const msgs = body && typeof body === 'object' ? [...(body.errorMessages || []), ...Object.values(body.errors || {})] : [];
    throw new JiraError(`Jira returned ${res.status}${msgs.length ? `: ${msgs.join('; ')}` : ''}`, res.status, body);
  }
  return body;
}

function makeJira({ transport, route }) {
  return {
    async listProjects() {
      const body = await call(transport, route`/rest/api/3/project/search?maxResults=100&orderBy=name`);
      return (body.values || []).map((p) => ({ id: p.id, key: p.key, name: p.name }));
    },
    async listIssueTypes(projectKey) {
      const body = await call(transport, route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=50`);
      const types = body.issueTypes || body.values || [];
      return types.filter((t) => !t.subtask).map((t) => ({ id: t.id, name: t.name }));
    },
    async createIssue({ projectKey, issueTypeId, summary, description, labels }) {
      const body = await call(transport, route`/rest/api/3/issue`, {
        method: 'POST',
        body: JSON.stringify({
          fields: {
            project: { key: projectKey },
            issuetype: { id: issueTypeId },
            summary: summary.slice(0, 250),
            description: adf(description),
            labels,
          },
        }),
      });
      return { id: body.id, key: body.key };
    },
    async getIssue(key) {
      const body = await call(transport, route`/rest/api/3/issue/${key}?fields=summary,status,labels,created,resolutiondate`);
      const f = body.fields || {};
      return {
        key: body.key,
        summary: f.summary,
        status: f.status ? f.status.name : null,
        statusCategory: f.status && f.status.statusCategory ? f.status.statusCategory.key : null,
        labels: f.labels || [],
        created: f.created || null,
        resolved: f.resolutiondate || null,
      };
    },
    async addComment(key, blocks) {
      await call(transport, route`/rest/api/3/issue/${key}/comment`, {
        method: 'POST',
        body: JSON.stringify({ body: adf(blocks) }),
      });
    },
  };
}

module.exports = { makeJira, adf, JiraError };
