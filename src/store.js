'use strict';
// Storage for RunWell. Everything lives in Forge hosted storage (KVS), so the
// app keeps customer data on Atlassian. The backend is injectable so the same
// code runs against an in-memory map in tests and in the local preview.

const PREFIX = {
  asset: 'asset:',
  plan: 'plan:',
  event: 'ev:',
  pmOrder: 'pmo:',
  link: 'link:',
};
const CONFIG_KEY = 'config';

class MemoryBackend {
  constructor() {
    this.map = new Map();
  }
  async get(key) {
    const v = this.map.get(key);
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }
  async set(key, value) {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }
  async delete(key) {
    this.map.delete(key);
  }
  async list(prefix) {
    return [...this.map.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({ key, value: JSON.parse(JSON.stringify(value)) }));
  }
  async setMany(items) {
    for (const { key, value } of items) await this.set(key, value);
  }
  async deleteMany(keys) {
    for (const k of keys) await this.delete(k);
  }
}

class KvsBackend {
  constructor(kvs, WhereConditions) {
    this.kvs = kvs;
    this.Where = WhereConditions;
  }
  get(key) {
    return this.kvs.get(key);
  }
  set(key, value) {
    return this.kvs.set(key, value);
  }
  delete(key) {
    return this.kvs.delete(key);
  }
  async list(prefix) {
    const out = [];
    let cursor;
    for (let page = 0; page < 200; page++) {
      let q = this.kvs.query().where('key', this.Where.beginsWith(prefix)).limit(100);
      if (cursor) q = q.cursor(cursor);
      const res = await q.getMany();
      out.push(...res.results);
      cursor = res.nextCursor;
      if (!cursor) break;
    }
    return out;
  }
  async setMany(items) {
    for (let i = 0; i < items.length; i += 20) {
      const chunk = items.slice(i, i + 20);
      const res = await this.kvs.batchSet(chunk);
      if (res && res.failedKeys && res.failedKeys.length) {
        throw new Error(`Could not save ${res.failedKeys.length} records: ${res.failedKeys.map((f) => f.key).join(', ')}`);
      }
    }
  }
  async deleteMany(keys) {
    for (let i = 0; i < keys.length; i += 20) {
      const chunk = keys.slice(i, i + 20).map((key) => ({ key }));
      await this.kvs.batchDelete(chunk);
    }
  }
}

function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

class Store {
  constructor(backend) {
    this.b = backend;
  }
  // Config
  async getConfig() {
    return (await this.b.get(CONFIG_KEY)) || null;
  }
  async setConfig(cfg) {
    await this.b.set(CONFIG_KEY, cfg);
    return cfg;
  }
  // Generic collections
  async _all(prefix) {
    return (await this.b.list(prefix)).map((r) => r.value);
  }
  async _get(prefix, id) {
    return (await this.b.get(prefix + id)) || null;
  }
  async _put(prefix, obj) {
    await this.b.set(prefix + obj.id, obj);
    return obj;
  }
  listAssets() { return this._all(PREFIX.asset); }
  getAsset(id) { return this._get(PREFIX.asset, id); }
  putAsset(a) { return this._put(PREFIX.asset, a); }
  deleteAsset(id) { return this.b.delete(PREFIX.asset + id); }
  listPlans() { return this._all(PREFIX.plan); }
  getPlan(id) { return this._get(PREFIX.plan, id); }
  putPlan(p) { return this._put(PREFIX.plan, p); }
  deletePlan(id) { return this.b.delete(PREFIX.plan + id); }
  listEvents() { return this._all(PREFIX.event); }
  getEvent(id) { return this._get(PREFIX.event, id); }
  // Account IDs are never kept: drop the reporter ID that older records may hold.
  putEvent({ reportedBy, ...e }) { return this._put(PREFIX.event, e); }
  listPmOrders() { return this._all(PREFIX.pmOrder); }
  getPmOrder(id) { return this._get(PREFIX.pmOrder, id); }
  putPmOrder(o) { return this._put(PREFIX.pmOrder, o); }

  // Jira issue key -> RunWell record
  async linkIssue(issueKey, kind, id) {
    await this.b.set(PREFIX.link + issueKey, { kind, id });
  }
  async getLink(issueKey) {
    return (await this.b.get(PREFIX.link + issueKey)) || null;
  }

  async putMany(prefix, objs) {
    await this.b.setMany(objs.map((o) => ({ key: prefix + o.id, value: o })));
  }

  async snapshot() {
    const [assets, plans, events, pmOrders] = await Promise.all([
      this.listAssets(),
      this.listPlans(),
      this.listEvents(),
      this.listPmOrders(),
    ]);
    return { assets, plans, events, pmOrders };
  }

  // Removes all RunWell records but keeps the configuration.
  async clearData() {
    const keys = [];
    for (const p of Object.values(PREFIX)) keys.push(...(await this.b.list(p)).map((r) => r.key));
    await this.b.deleteMany(keys);
    return keys.length;
  }
}

module.exports = { Store, MemoryBackend, KvsBackend, PREFIX, newId };
