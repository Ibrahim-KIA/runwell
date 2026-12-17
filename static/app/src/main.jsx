import React from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import './styles.css';
import GlobalApp from './global.jsx';
import IssuePanel from './panel.jsx';

async function start() {
  try {
    await view.theme.enable();
  } catch {
    // Theme support is optional; the app falls back to light colours.
  }
  let context = {};
  try {
    context = await view.getContext();
  } catch {
    context = {};
  }
  const isPanel = context && context.moduleKey === 'runwell-panel';
  const root = createRoot(document.getElementById('root'));
  root.render(isPanel ? <IssuePanel context={context} /> : <GlobalApp context={context} />);
}
start();
