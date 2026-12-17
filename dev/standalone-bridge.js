// Stand-in for @forge/bridge that runs the real RunWell backend inside the
// browser, with in-memory storage, a fake Jira and the sample plant loaded.
// Used for the clickable preview and for checking the screens.
import storeMod from '../src/store.js';
import jiraMod from '../src/jira.js';
import serviceMod from '../src/service.js';
import resolverMod from '../src/resolvers.js';
import fakeMod from './fake-jira.js';

const params = new URLSearchParams(window.location.search);
const hash = window.location.hash.replace('#', '');
const issueParam = params.get('issue') || (hash === 'panel' ? 'MNT-1' : hash === 'panel-pm' ? 'MNT-2' : null);
const fake = fakeMod.createFakeJira();
const svc = serviceMod.createService({ store: new storeMod.Store(new storeMod.MemoryBackend()), jira: jiraMod.makeJira({ transport: fake.transport, route: fake.route }) });
const defs = {};
resolverMod.defineAll({ define: (n, fn) => { defs[n] = fn; } }, () => svc);

const ready = (async () => {
  if (params.get('empty') === '1') return;
  await svc.saveConfig({ projectKey: 'MNT', issueTypeId: '10001' });
  await svc.loadSample({ createWorkOrders: true });
})();

function currentIssue() {
  if (!issueParam) return null;
  if (issueParam !== 'first') return issueParam;
  return 'MNT-1';
}

export async function invoke(name, payload) {
  await ready;
  const key = currentIssue();
  const context = { accountId: 'preview-user', extension: key ? { issue: { key } } : {} };
  await new Promise((r) => setTimeout(r, 120));
  return defs[name]({ payload: payload || {}, context });
}

export const view = {
  theme: {
    async enable() {
      if (params.get('theme') === 'dark') document.documentElement.setAttribute('data-color-mode', 'dark');
    },
  },
  async getContext() {
    return issueParam ? { moduleKey: 'runwell-panel', extension: { issue: { key: currentIssue() } } } : { moduleKey: 'runwell-page' };
  },
};

export const router = {
  open(url) {
    console.log('In Jira this opens', url);
  },
  navigate() {},
};
