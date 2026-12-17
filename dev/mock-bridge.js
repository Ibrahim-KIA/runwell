// Stand-in for @forge/bridge in the local preview. Calls go to dev/server.js,
// which runs the real RunWell backend against in-memory storage and a fake Jira.
const params = new URLSearchParams(window.location.search);
const issueKey = params.get('issue');

export async function invoke(name, payload) {
  const res = await fetch(`/invoke/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Issue-Key': issueKey || '' },
    body: JSON.stringify(payload || {}),
  });
  return res.json();
}

export const view = {
  theme: {
    async enable() {
      if (params.get('theme') === 'dark') document.documentElement.setAttribute('data-color-mode', 'dark');
    },
  },
  async getContext() {
    return issueKey ? { moduleKey: 'runwell-panel', extension: { issue: { key: issueKey } } } : { moduleKey: 'runwell-page' };
  },
};

export const router = {
  open(url) {
    console.log('router.open', url);
  },
  navigate(url) {
    console.log('router.navigate', url);
  },
};
