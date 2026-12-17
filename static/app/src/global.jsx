import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { call, fmt } from './api.js';
import { Banner, BarList, ColumnChart, Crit, Field, IssueLink, Loading, Lozenge, Modal, Pareto, PlanState, useEscape } from './ui.jsx';

const TABS = [
  ['overview', 'Overview'],
  ['assets', 'Assets'],
  ['plans', 'Preventive plans'],
  ['log', 'Failure log'],
  ['settings', 'Settings'],
];

export default function GlobalApp() {
  const [tab, setTab] = useState('overview');
  const [setup, setSetup] = useState(null);
  const [msg, setMsg] = useState(null);
  const [version, setVersion] = useState(0);
  const [reporting, setReporting] = useState(null);
  const [assetId, setAssetId] = useState(null);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    call('getSetup').then(setSetup).catch((e) => setMsg({ kind: 'error', text: e.message }));
  }, [version]);

  const ctx = { setup, refresh, version, setMsg, openReport: (assetTag) => setReporting({ assetTag }), openAsset: setAssetId, goTo: setTab };

  return (
    <div className="page">
      <div className="top">
        <img src="./runwell-icon.svg" alt="" />
        <div>
          <h1>RunWell</h1>
          <div className="sub small">Maintenance and reliability for Jira</div>
        </div>
        <div className="spacer" />
        {setup && setup.counts.assets > 0 && (
          <button className="btn primary" onClick={() => setReporting({})}>
            Report a failure
          </button>
        )}
      </div>
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} className="tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
      {msg && (
        <Banner kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </Banner>
      )}
      {!setup ? (
        <Loading />
      ) : (
        <>
          {tab === 'overview' && <Overview {...ctx} />}
          {tab === 'assets' && <Assets {...ctx} />}
          {tab === 'plans' && <Plans {...ctx} />}
          {tab === 'log' && <FailureLog {...ctx} />}
          {tab === 'settings' && <Settings {...ctx} />}
        </>
      )}
      {reporting && <ReportFailure setup={setup} initial={reporting} onClose={() => setReporting(null)} onDone={(text) => { setReporting(null); setMsg({ kind: 'success', text }); refresh(); }} />}
      {assetId && <AssetDrawer assetId={assetId} setup={setup} onClose={() => setAssetId(null)} onReport={(tag) => setReporting({ assetTag: tag })} onChanged={refresh} version={version} />}
    </div>
  );
}

function useLoad(method, payload, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    call(method, payload)
      .then((data) => live && setState({ loading: false, data, error: null }))
      .catch((e) => live && setState({ loading: false, data: null, error: e.message }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

// ---------------- Overview ----------------
function Overview({ setup, version, refresh, setMsg, openAsset, goTo }) {
  const { loading, data, error } = useLoad('getDashboard', {}, [version]);
  const [raising, setRaising] = useState(false);
  if (loading && !data) return <Loading text="Working out your plant's figures" />;
  if (error) return <Banner kind="error">{error}</Banner>;
  if (data.empty) return <GetStarted setup={setup} refresh={refresh} setMsg={setMsg} goTo={goTo} />;
  const k = data.kpis;
  const pm = k.pmCompliance;
  const raise = async () => {
    setRaising(true);
    try {
      const r = await call('raiseDuePm');
      setMsg({
        kind: r.errors.length ? 'error' : 'success',
        text: r.created.length
          ? `Raised ${r.created.length} preventive work order${r.created.length > 1 ? 's' : ''}: ${r.created.map((c) => c.issueKey).join(', ')}.${r.errors.length ? ` ${r.errors.length} could not be raised: ${r.errors[0].error}` : ''}`
          : r.errors.length
          ? `No work orders raised: ${r.errors[0].error}`
          : 'Nothing is due yet. Every plan with a work order due within its notice period already has one.',
      });
      refresh();
    } catch (e) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setRaising(false);
    }
  };
  return (
    <div>
      <p className="muted small" style={{ marginTop: -8 }}>
        Last 12 months, {fmt.date(data.window.start)} to {fmt.date(data.window.end)}. Critical means criticality A.
      </p>
      <div className="grid kpis">
        <Kpi label="Critical asset availability" value={fmt.pct(k.criticalAvailability, 2)} tone={k.criticalAvailability >= 99 ? 'good' : k.criticalAvailability >= 97 ? 'warn' : 'bad'} note={`${k.criticalAssets} critical assets`} />
        <Kpi label="MTBF, critical assets" value={fmt.hours(k.criticalMtbfHours)} note="Mean time between failures" />
        <Kpi label="MTTR" value={fmt.hours(k.mttrHours)} note="Mean time to restore" />
        <Kpi label="Preventive work on time" value={pm.pct === null ? '–' : `${pm.pct}%`} tone={pm.pct === null ? '' : pm.pct >= 90 ? 'good' : pm.pct >= 75 ? 'warn' : 'bad'} note={`${pm.onTime} of ${pm.onTime + pm.late} jobs`} />
        <Kpi label="Failures" value={fmt.num(k.failures)} note={`${fmt.num(k.downtimeHours, 0)} hours of downtime`} />
        <Kpi label="Overdue plans" value={fmt.num(k.overduePm)} tone={k.overduePm ? 'bad' : 'good'} note={`${k.openWorkOrders} work orders open`} />
      </div>
      <div className="grid two">
        <div className="card">
          <h2>Where to focus</h2>
          {data.insights.length === 0 ? (
            <p className="muted">No warnings. Keep recording failures and fixes so RunWell can spot patterns.</p>
          ) : (
            data.insights.map((i, n) => (
              <div className="insight" key={n}>
                <span className={`dot ${i.severity}`} aria-hidden="true" />
                <div>
                  <a onClick={() => openAsset(i.assetId)}>
                    {i.assetTag} {i.assetName}
                  </a>
                  <div>{i.text}</div>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="card">
          <h2>Bad actors</h2>
          <p className="small muted" style={{ marginTop: -6 }}>Downtime hours, weighted by criticality. Select one to see its history.</p>
          {data.badActors.length ? (
            <BarList rows={data.badActors} value={(r) => r.score} label={(r) => `${r.tag} ${r.name}`} right={(r) => `${fmt.num(r.downtimeHours, 0)} h · ${r.failures}×`} onClick={(r) => openAsset(r.assetId)} />
          ) : (
            <p className="muted">No failures recorded in this period.</p>
          )}
        </div>
        <div className="card">
          <h2>Failure modes (ISO 14224)</h2>
          <p className="small muted" style={{ marginTop: -6 }}>By downtime, with the running share of all downtime.</p>
          <Pareto rows={data.pareto} />
        </div>
        <div className="card">
          <h2>Failures per month</h2>
          <ColumnChart rows={data.trend} value={(r) => r.failures} label={(r) => fmt.month(r.month)} unit="failures" />
        </div>
        <div className="card">
          <div className="row between">
            <h2 style={{ margin: 0 }}>Preventive work due</h2>
            <button className="btn" onClick={raise} disabled={raising || !(setup.config && setup.config.projectKey)} title={setup.config && setup.config.projectKey ? '' : 'Choose a Jira project in Settings first'}>
              {raising ? 'Raising…' : 'Raise due work orders'}
            </button>
          </div>
          <p className="small muted">RunWell also raises these every day by itself.</p>
          {data.upcoming.length === 0 ? (
            <p className="muted">Nothing due in the next 14 days.</p>
          ) : (
            <table>
              <tbody>
                {data.upcoming.map((u) => (
                  <tr key={u.planId}>
                    <td>
                      <strong>{u.assetTag}</strong> {u.title}
                      <div className="small muted">{fmt.date(u.due)}, {fmt.days(u.daysLeft)}</div>
                    </td>
                    <td><PlanState state={u.state} /></td>
                    <td className="num"><IssueLink issueKey={u.issueKey} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h2>Open work orders</h2>
          {data.openWork.length === 0 ? (
            <p className="muted">No open RunWell work orders.</p>
          ) : (
            <table>
              <tbody>
                {data.openWork.map((w) => (
                  <tr key={w.issueKey}>
                    <td><IssueLink issueKey={w.issueKey} /></td>
                    <td>
                      <strong>{w.assetTag}</strong> {w.title}
                    </td>
                    <td><Lozenge tone={w.kind === 'pm' ? 'success' : 'warning'}>{w.kind === 'pm' ? 'Preventive' : 'Corrective'}</Lozenge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, note, tone = '' }) {
  return (
    <div className={`card kpi ${tone}`}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {note && <div className="note">{note}</div>}
    </div>
  );
}

function GetStarted({ setup, refresh, setMsg, goTo }) {
  const [busy, setBusy] = useState(false);
  const hasProject = setup.config && setup.config.projectKey;
  const sample = async () => {
    setBusy(true);
    try {
      const r = await call('loadSample', { createWorkOrders: true });
      setMsg({ kind: 'success', text: `Sample plant loaded: ${r.assets} assets, ${r.plans} plans and ${r.events} past failures.${r.workOrders.length ? ` Work orders raised in Jira: ${r.workOrders.join(', ')}.` : ''}` });
      refresh();
    } catch (e) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card empty">
      <img src="./runwell-icon.svg" alt="" width="48" height="48" />
      <div className="big">Keep your machines running, from Jira</div>
      <p className="muted" style={{ maxWidth: 620, margin: '0 auto' }}>
        RunWell turns Jira into a maintenance system: preventive work orders raise themselves, every breakdown is recorded with ISO 14224
        failure codes, and the team sees which machines cost the most downtime and what fixed them before.
      </p>
      <div className="steps">
        <div className="step">
          <div className="n">1</div>
          <strong>Choose a Jira project</strong>
          <p className="small muted">Work orders go here, so your team works them like any other Jira work.</p>
          <button className="btn" onClick={() => goTo('settings')}>{hasProject ? `Using ${setup.config.projectKey}` : 'Open settings'}</button>
        </div>
        <div className="step">
          <div className="n">2</div>
          <strong>Try the sample plant</strong>
          <p className="small muted">A beverage plant with 14 assets and a year of history. You can clear it at any time.</p>
          <button className="btn primary" onClick={sample} disabled={busy}>{busy ? 'Loading…' : 'Load sample plant'}</button>
        </div>
        <div className="step">
          <div className="n">3</div>
          <strong>Or add your own</strong>
          <p className="small muted">Add assets, then paste your old maintenance log as CSV to start with real history.</p>
          <button className="btn" onClick={() => goTo('assets')}>Add assets</button>
        </div>
      </div>
      {!hasProject && <p className="small muted" style={{ marginTop: 16 }}>Without a project the sample loads its history but raises no work orders.</p>}
    </div>
  );
}

// ---------------- Assets ----------------
function Assets({ setup, version, openAsset, refresh, setMsg }) {
  const { loading, data, error } = useLoad('listAssets', {}, [version]);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const rows = useMemo(() => {
    if (!data) return [];
    const s = q.trim().toLowerCase();
    return s ? data.filter((a) => `${a.tag} ${a.name} ${a.location} ${a.equipmentClass}`.toLowerCase().includes(s)) : data;
  }, [data, q]);
  if (loading && !data) return <Loading />;
  if (error) return <Banner kind="error">{error}</Banner>;
  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 12 }}>
        <input className="search" placeholder="Search tag, name, location" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search assets" />
        <button className="btn primary" onClick={() => setEditing({ criticality: 'B', equipmentClass: 'Other' })}>Add asset</button>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{data.length ? 'No assets match.' : 'No assets yet. Add your first machine, or load the sample plant from Settings.'}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th></th>
                <th>Tag</th>
                <th>Name</th>
                <th>Location</th>
                <th className="num">Failures (12 mo)</th>
                <th className="num">MTBF</th>
                <th className="num">Availability</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="click" tabIndex={0} onClick={() => openAsset(a.id)} onKeyDown={(e) => e.key === 'Enter' && openAsset(a.id)}>
                  <td><Crit level={a.criticality} /></td>
                  <td><strong>{a.tag}</strong></td>
                  <td>{a.name}<div className="small muted">{a.equipmentClass}</div></td>
                  <td>{a.location || '–'}</td>
                  <td className="num">{a.reliability.failures}</td>
                  <td className="num">{a.reliability.mtbfHours !== null ? fmt.hours(a.reliability.mtbfHours) : <span className="muted">no failures</span>}</td>
                  <td className="num">{fmt.pct(a.reliability.availability, 2)}</td>
                  <td>
                    <div className="row">
                      {a.overduePlans > 0 && <Lozenge tone="danger">{a.overduePlans} overdue</Lozenge>}
                      {a.openWorkOrders > 0 && <Lozenge tone="info">{a.openWorkOrders} open</Lozenge>}
                      {a.insightCount > 0 && <Lozenge tone="warning">{a.insightCount} to review</Lozenge>}
                      {a.planCount === 0 && <Lozenge>No plan</Lozenge>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <AssetForm setup={setup} initial={editing} assets={data || []} onClose={() => setEditing(null)} onSaved={(a) => { setEditing(null); setMsg({ kind: 'success', text: `Saved ${a.tag}.` }); refresh(); }} />}
    </div>
  );
}

function AssetForm({ setup, initial, assets, onClose, onSaved }) {
  const [f, setF] = useState({ ...initial });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      onSaved(await call('saveAsset', f));
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <Modal title={f.id ? `Edit ${f.tag}` : 'Add an asset'} onClose={onClose} footer={<><button className="btn subtle" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <Banner kind="error">{err}</Banner>
      <div className="form-grid">
        <Field label="Tag"><input value={f.tag || ''} onChange={set('tag')} placeholder="P-101A" /></Field>
        <Field label="Name"><input value={f.name || ''} onChange={set('name')} placeholder="RO feed pump A" /></Field>
        <Field label="Equipment class">
          <select value={f.equipmentClass || 'Other'} onChange={set('equipmentClass')}>
            {setup.reference.equipmentClasses.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Criticality">
          <select value={f.criticality || 'B'} onChange={set('criticality')}>
            {Object.entries(setup.reference.criticality).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field label="Location"><input value={f.location || ''} onChange={set('location')} placeholder="Water treatment" /></Field>
        <Field label="Part of">
          <select value={f.parentId || ''} onChange={set('parentId')}>
            <option value="">Nothing (top level)</option>
            {assets.filter((a) => a.id !== f.id).map((a) => <option key={a.id} value={a.id}>{a.tag} {a.name}</option>)}
          </select>
        </Field>
        <Field label="Manufacturer"><input value={f.manufacturer || ''} onChange={set('manufacturer')} /></Field>
        <Field label="Model"><input value={f.model || ''} onChange={set('model')} /></Field>
        <Field label="Installed on"><input type="date" value={f.installDate || ''} onChange={set('installDate')} /></Field>
      </div>
    </Modal>
  );
}

function AssetDrawer({ assetId, setup, onClose, onReport, onChanged, version }) {
  const { loading, data, error } = useLoad('getAsset', { assetId }, [assetId, version]);
  const [editing, setEditing] = useState(false);
  const [planEdit, setPlanEdit] = useState(null);
  const [note, setNote] = useState(null);
  useEscape(onClose);
  const remove = async () => {
    try {
      await call('deleteAsset', { assetId });
      onChanged();
      onClose();
    } catch (e) {
      setNote({ kind: 'error', text: e.message });
    }
  };
  return (
    <div className="drawer-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Asset details">
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <Banner kind="error">{error}</Banner>
        ) : (
          <>
            <div className="row between">
              <div className="row">
                <Crit level={data.asset.criticality} />
                <h1 style={{ fontSize: 20 }}>{data.asset.tag}</h1>
              </div>
              <button className="btn subtle" onClick={onClose} aria-label="Close">Close</button>
            </div>
            <div style={{ fontSize: 16, marginTop: 4 }}>{data.asset.name}</div>
            <div className="small muted">
              {[data.asset.equipmentClass, data.asset.location, [data.asset.manufacturer, data.asset.model].filter(Boolean).join(' '), data.parent ? `part of ${data.parent.tag}` : null].filter(Boolean).join(' · ')}
            </div>
            <Banner kind={note && note.kind} onClose={() => setNote(null)}>{note && note.text}</Banner>
            <div className="stats">
              <div className="stat"><div className="v">{data.reliability.failures}</div><div className="l">Failures, 12 months</div></div>
              <div className="stat"><div className="v">{data.reliability.mtbfHours !== null ? fmt.hours(data.reliability.mtbfHours) : '–'}</div><div className="l">MTBF</div></div>
              <div className="stat"><div className="v">{fmt.hours(data.reliability.mttrHours)}</div><div className="l">MTTR</div></div>
              <div className="stat"><div className="v">{fmt.pct(data.reliability.availability, 2)}</div><div className="l">Availability</div></div>
            </div>
            <div className="row" style={{ marginBottom: 16 }}>
              <button className="btn primary" onClick={() => onReport(data.asset.tag)}>Report a failure</button>
              <button className="btn" onClick={() => setPlanEdit({ assetId: data.asset.id, intervalDays: 30, leadDays: 3 })}>Add preventive plan</button>
              <button className="btn" onClick={() => setEditing(true)}>Edit</button>
              {data.events.length === 0 && <button className="btn subtle" onClick={remove}>Delete</button>}
            </div>
            {data.insights.length > 0 && (
              <div className="card" style={{ marginBottom: 16 }}>
                <h3>Worth a look</h3>
                {data.insights.map((i, n) => (
                  <div className="insight" key={n}><span className={`dot ${i.severity}`} aria-hidden="true" /><div>{i.text}</div></div>
                ))}
              </div>
            )}
            <h3>Failures per month</h3>
            <ColumnChart rows={data.trend} value={(r) => r.failures} label={(r) => fmt.month(r.month)} unit="failures" height={90} />
            <h3 style={{ marginTop: 16 }}>Preventive plans</h3>
            {data.plans.length === 0 ? (
              <p className="muted">No plans yet.</p>
            ) : (
              <table>
                <tbody>
                  {data.plans.map((p) => (
                    <tr key={p.id} className="click" onClick={() => setPlanEdit(p)}>
                      <td>{p.title}<div className="small muted">Every {p.intervalDays} days · last done {fmt.date(p.lastDone)}</div></td>
                      <td>{fmt.date(p.status.due)}<div className="small muted">{fmt.days(p.status.daysLeft)}</div></td>
                      <td><PlanState state={p.status.state} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <h3 style={{ marginTop: 16 }}>History</h3>
            {data.events.length === 0 ? (
              <p className="muted">No failures recorded.</p>
            ) : (
              <ul className="timeline">
                {data.events.map((e) => (
                  <li key={e.id}>
                    <div className="row small">
                      <strong>{fmt.date(e.date)}</strong>
                      <Lozenge tone={e.status === 'open' ? 'warning' : ''}>{e.failureMode} {e.failureModeName}</Lozenge>
                      {e.mechanismName && <span className="muted">{e.mechanismName}</span>}
                      {e.issueKey && <IssueLink issueKey={e.issueKey} />}
                      <span className="muted">{fmt.num(e.downtimeHours, 1)} h down</span>
                    </div>
                    <div>{e.title}</div>
                    {e.description && <div className="small muted">{e.description}</div>}
                    {e.fix && <div className="fix small">Fix: {e.fix}{e.parts ? ` · Parts: ${e.parts}` : ''}</div>}
                  </li>
                ))}
              </ul>
            )}
            {editing && <AssetForm setup={setup} initial={data.asset} assets={[]} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onChanged(); }} />}
            {planEdit && <PlanForm initial={planEdit} assets={[data.asset]} onClose={() => setPlanEdit(null)} onSaved={() => { setPlanEdit(null); onChanged(); }} />}
          </>
        )}
      </aside>
    </div>
  );
}

// ---------------- Plans ----------------
function Plans({ version, refresh, setMsg }) {
  const plans = useLoad('listPlans', {}, [version]);
  const assets = useLoad('listAssets', {}, [version]);
  const [editing, setEditing] = useState(null);
  if ((plans.loading && !plans.data) || (assets.loading && !assets.data)) return <Loading />;
  if (plans.error || assets.error) return <Banner kind="error">{plans.error || assets.error}</Banner>;
  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 12 }}>
        <p className="muted" style={{ margin: 0 }}>Each plan raises a Jira work order a few days before it falls due, with its checklist.</p>
        <button className="btn primary" disabled={!assets.data.length} onClick={() => setEditing({ assetId: assets.data[0] && assets.data[0].id, intervalDays: 30, leadDays: 3 })}>Add plan</button>
      </div>
      {plans.data.length === 0 ? (
        <p className="muted">No preventive plans yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Asset</th><th>Plan</th><th className="num">Every</th><th>Last done</th><th>Next due</th><th>Status</th><th>Work order</th></tr>
            </thead>
            <tbody>
              {plans.data.map((p) => (
                <tr key={p.id} className="click" tabIndex={0} onClick={() => setEditing(p)} onKeyDown={(e) => e.key === 'Enter' && setEditing(p)}>
                  <td>{p.asset ? <><strong>{p.asset.tag}</strong><div className="small muted">{p.asset.name}</div></> : 'Deleted asset'}</td>
                  <td>{p.title}<div className="small muted">{(p.checklist || []).length} checklist items</div></td>
                  <td className="num">{p.intervalDays} days</td>
                  <td>{fmt.date(p.lastDone)}</td>
                  <td>{fmt.date(p.status.due)}<div className="small muted">{fmt.days(p.status.daysLeft)}</div></td>
                  <td><PlanState state={p.status.state} /></td>
                  <td onClick={(e) => e.stopPropagation()}><IssueLink issueKey={p.openIssueKey} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <PlanForm initial={editing} assets={assets.data} onClose={() => setEditing(null)} onSaved={(p) => { setEditing(null); setMsg({ kind: 'success', text: `Saved plan "${p.title}".` }); refresh(); }} onDeleted={() => { setEditing(null); refresh(); }} />}
    </div>
  );
}

function PlanForm({ initial, assets, onClose, onSaved, onDeleted }) {
  const [f, setF] = useState({ ...initial, checklist: Array.isArray(initial.checklist) ? initial.checklist.join('\n') : initial.checklist || '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      onSaved(await call('savePlan', { ...f, intervalDays: Number(f.intervalDays), leadDays: Number(f.leadDays) }));
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  const del = async () => {
    try {
      await call('deletePlan', { planId: f.id });
      onDeleted && onDeleted();
    } catch (e) {
      setErr(e.message);
    }
  };
  return (
    <Modal
      title={f.id ? 'Edit preventive plan' : 'Add a preventive plan'}
      onClose={onClose}
      footer={<>{f.id && onDeleted && <button className="btn subtle" onClick={del}>Delete</button>}<button className="btn subtle" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}
    >
      <Banner kind="error">{err}</Banner>
      <Field label="Asset">
        <select value={f.assetId || ''} onChange={set('assetId')}>
          {assets.map((a) => <option key={a.id} value={a.id}>{a.tag} {a.name}</option>)}
        </select>
      </Field>
      <Field label="What needs doing"><input value={f.title || ''} onChange={set('title')} placeholder="Monthly lubrication" /></Field>
      <div className="form-grid">
        <Field label="Every (days)"><input type="number" min="1" value={f.intervalDays} onChange={set('intervalDays')} /></Field>
        <Field label="Raise the work order (days before)"><input type="number" min="0" value={f.leadDays} onChange={set('leadDays')} /></Field>
        <Field label="Last done" hint="Leave empty for a new plan; it falls due today."><input type="date" value={f.lastDone || ''} onChange={set('lastDone')} /></Field>
      </div>
      <Field label="Checklist, one step per line"><textarea rows={5} value={f.checklist} onChange={set('checklist')} placeholder={'Check oil level\nGrease bearings\nRecord vibration'} /></Field>
      <label className="row small"><input type="checkbox" style={{ width: 'auto', minHeight: 0 }} checked={f.active !== false} onChange={set('active')} /> Active (untick to pause the plan)</label>
    </Modal>
  );
}

// ---------------- Failure log ----------------
const TEMPLATE = 'date,asset_tag,failure_mode,description,downtime_hours,repair_hours,mechanism,fix,parts\n2026-11-03,P-101A,VIB,Pump vibrating after motor change,5,4,Misalignment,Laser aligned pump and motor,Coupling insert';

function FailureLog({ version, refresh, setMsg, openAsset }) {
  const { loading, data, error } = useLoad('listEvents', { limit: 300 }, [version]);
  const [importing, setImporting] = useState(false);
  const [csv, setCsv] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const doImport = async () => {
    setBusy(true);
    try {
      const r = await call('importLog', { csv });
      setResult(r);
      if (r.imported) refresh();
    } catch (e) {
      setResult({ error: e.message });
    } finally {
      setBusy(false);
    }
  };
  const readFile = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsv(String(reader.result || ''));
    reader.readAsText(file);
  };
  if (loading && !data) return <Loading />;
  if (error) return <Banner kind="error">{error}</Banner>;
  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 12 }}>
        <p className="muted" style={{ margin: 0 }}>Every breakdown, with ISO 14224 failure mode and mechanism. Newest first.</p>
        <button className="btn" onClick={() => { setImporting(true); setResult(null); }}>Import a maintenance log</button>
      </div>
      {data.length === 0 ? (
        <p className="muted">No failures recorded yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Date</th><th>Asset</th><th>What happened</th><th>Mode</th><th>Mechanism</th><th className="num">Down</th><th>Work order</th></tr>
            </thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmt.date(e.date)}</td>
                  <td><a onClick={() => openAsset(e.assetId)}><strong>{e.assetTag}</strong></a></td>
                  <td>{e.title || e.description}{e.fix && <div className="small muted">Fix: {e.fix}</div>}</td>
                  <td><span title={e.failureModeName}>{e.failureMode}</span></td>
                  <td>{e.mechanismName || <span className="muted">{e.status === 'open' ? 'open' : '–'}</span>}</td>
                  <td className="num">{fmt.num(e.downtimeHours, 1)} h</td>
                  <td>{e.issueKey ? <IssueLink issueKey={e.issueKey} /> : <span className="small muted">{e.source === 'import' ? 'imported' : e.source === 'sample' ? 'sample' : '–'}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {importing && (
        <Modal title="Import a maintenance log" onClose={() => setImporting(false)} footer={<><button className="btn subtle" onClick={() => setImporting(false)}>Close</button><button className="btn primary" onClick={doImport} disabled={busy || !csv.trim()}>{busy ? 'Importing…' : 'Import'}</button></>}>
          <p className="small">Most teams keep a breakdown log in Excel. Save it as CSV with these columns, then choose the file or paste it below. Failure modes and mechanisms can be codes or names. Assets must exist first.</p>
          <pre className="small" style={{ background: 'var(--rw-surface-sunken)', padding: 8, borderRadius: 3, overflowX: 'auto' }}>{TEMPLATE}</pre>
          <Field label="CSV file"><input type="file" accept=".csv,text/csv" onChange={readFile} /></Field>
          <Field label="Or paste CSV"><textarea rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} /></Field>
          {result && result.error && <Banner kind="error">{result.error}</Banner>}
          {result && !result.error && (
            <Banner kind={result.errorCount ? 'info' : 'success'}>
              Imported {result.imported} of {result.rows} rows.
              {result.errorCount > 0 && (
                <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {result.errors.map((x) => <li key={x.line}>Line {x.line}: {x.error}</li>)}
                </ul>
              )}
            </Banner>
          )}
        </Modal>
      )}
    </div>
  );
}

// ---------------- Settings ----------------
function Settings({ setup, refresh, setMsg }) {
  const [projects, setProjects] = useState(null);
  const [types, setTypes] = useState([]);
  const [projectKey, setProjectKey] = useState(setup.config ? setup.config.projectKey : '');
  const [issueTypeId, setIssueTypeId] = useState(setup.config ? setup.config.issueTypeId : '');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null);
  useEffect(() => {
    call('listProjects').then(setProjects).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    if (!projectKey) return setTypes([]);
    call('listIssueTypes', { projectKey })
      .then((t) => {
        setTypes(t);
        if (!t.find((x) => String(x.id) === String(issueTypeId))) {
          const task = t.find((x) => /task|work order/i.test(x.name)) || t[0];
          setIssueTypeId(task ? task.id : '');
        }
      })
      .catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectKey]);
  const save = async () => {
    setBusy('save');
    setErr(null);
    try {
      const cfg = await call('saveConfig', { projectKey, issueTypeId });
      setMsg({ kind: 'success', text: `Work orders will be created in ${cfg.projectKey} as ${cfg.issueTypeName}.` });
      refresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };
  const run = async (what) => {
    setConfirm(null);
    setBusy(what);
    try {
      if (what === 'sample') {
        const r = await call('loadSample', { replace: true, createWorkOrders: true });
        setMsg({ kind: 'success', text: `Sample plant loaded: ${r.assets} assets, ${r.plans} plans, ${r.events} past failures.${r.workOrders.length ? ` Work orders raised: ${r.workOrders.join(', ')}.` : ''}` });
      } else {
        const r = await call('resetData');
        setMsg({ kind: 'success', text: `Cleared ${r.removed} RunWell records. Jira work items were not touched.` });
      }
      refresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };
  const hasData = setup.counts.assets + setup.counts.events > 0;
  return (
    <div className="grid two">
      <div className="card">
        <h2>Where work orders go</h2>
        <Banner kind="error">{err}</Banner>
        {!projects ? (
          <Loading text="Loading projects" />
        ) : (
          <>
            <Field label="Jira project">
              <select value={projectKey || ''} onChange={(e) => setProjectKey(e.target.value)}>
                <option value="">Choose a project</option>
                {projects.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}
              </select>
            </Field>
            <Field label="Work type for work orders">
              <select value={issueTypeId || ''} onChange={(e) => setIssueTypeId(e.target.value)} disabled={!types.length}>
                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <button className="btn primary" onClick={save} disabled={!projectKey || !issueTypeId || busy === 'save'}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
          </>
        )}
      </div>
      <div className="card">
        <h2>Data</h2>
        <p className="muted small">
          {setup.counts.assets} assets, {setup.counts.plans} plans, {setup.counts.events} failures and {setup.counts.pmOrders} preventive jobs are stored in Forge hosted storage. RunWell sends no data outside Atlassian.
        </p>
        <div className="row">
          <button className="btn" onClick={() => (hasData ? setConfirm('sample') : run('sample'))} disabled={!!busy}>{busy === 'sample' ? 'Loading…' : 'Load sample plant'}</button>
          <button className="btn subtle" onClick={() => setConfirm('reset')} disabled={!!busy || !hasData}>{busy === 'reset' ? 'Clearing…' : 'Clear all RunWell data'}</button>
        </div>
      </div>
      <div className="card">
        <h2>Ask the Reliability Engineer</h2>
        <p className="small">RunWell adds a Rovo agent and an MCP server with the same tools. In Rovo Chat, choose <strong>RunWell Reliability Engineer</strong> and try:</p>
        <ul className="small">
          <li>Which assets cost us the most downtime this year?</li>
          <li>The air compressor keeps overheating. What fixed it before?</li>
          <li>Draft a root cause analysis for G-401 fail to start.</li>
        </ul>
      </div>
      {confirm && (
        <Modal
          title={confirm === 'reset' ? 'Clear all RunWell data?' : 'Replace your data with the sample plant?'}
          onClose={() => setConfirm(null)}
          footer={<><button className="btn subtle" onClick={() => setConfirm(null)}>Cancel</button><button className="btn danger" onClick={() => run(confirm)}>{confirm === 'reset' ? 'Clear data' : 'Replace with sample'}</button></>}
        >
          <p>This deletes every RunWell asset, plan and failure record. It cannot be undone. Work items already in Jira stay as they are.</p>
        </Modal>
      )}
    </div>
  );
}

// ---------------- Report a failure ----------------
function ReportFailure({ setup, initial, onClose, onDone }) {
  const [assets, setAssets] = useState(null);
  const [f, setF] = useState({ assetTag: initial.assetTag || '', failureMode: '', title: '', description: '', downtimeHours: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [hints, setHints] = useState(null);
  useEffect(() => {
    call('listAssets').then(setAssets).catch((e) => setErr(e.message));
  }, []);
  // Show past fixes for similar symptoms while the user types.
  useEffect(() => {
    const text = `${f.title} ${f.description}`.trim();
    if (text.length < 8) return setHints(null);
    const t = setTimeout(() => {
      call('similar', { text, failureMode: f.failureMode, assetTag: f.assetTag }).then(setHints).catch(() => setHints(null));
    }, 500);
    return () => clearTimeout(t);
  }, [f.title, f.description, f.failureMode, f.assetTag]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await call('reportFailure', f);
      onDone(`Work order ${r.issueKey} raised for ${r.asset.tag} ${r.asset.name}.`);
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  const noProject = !(setup.config && setup.config.projectKey);
  return (
    <Modal title="Report a failure" onClose={onClose} footer={<><button className="btn subtle" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit} disabled={busy || noProject || !f.assetTag || !f.failureMode}>{busy ? 'Raising…' : 'Raise work order'}</button></>}>
      {noProject && <Banner kind="info">Choose a Jira project on the Settings tab first.</Banner>}
      <Banner kind="error">{err}</Banner>
      <div className="form-grid">
        <Field label="Asset">
          <select value={f.assetTag} onChange={set('assetTag')}>
            <option value="">Choose the asset</option>
            {(assets || []).map((a) => <option key={a.id} value={a.tag}>{a.tag} {a.name}</option>)}
          </select>
        </Field>
        <Field label="Failure mode (ISO 14224)">
          <select value={f.failureMode} onChange={set('failureMode')}>
            <option value="">What did it do?</option>
            {setup.reference.failureModes.map((m) => <option key={m.code} value={m.code}>{m.name} ({m.code})</option>)}
          </select>
        </Field>
      </div>
      <Field label="Summary"><input value={f.title} onChange={set('title')} placeholder="Compressor tripped on high temperature" /></Field>
      <Field label="What happened"><textarea value={f.description} onChange={set('description')} placeholder="What you saw, heard or measured" /></Field>
      <Field label="Downtime so far (hours)" hint="Optional. You can correct it when you close the job."><input type="number" min="0" step="0.5" value={f.downtimeHours} onChange={set('downtimeHours')} /></Field>
      {hints && hints.matches.length > 0 && (
        <div className="card" style={{ background: 'var(--rw-surface-sunken)', boxShadow: 'none' }}>
          <h3>This has happened before</h3>
          {hints.suggestedFixes.map((s, i) => (
            <div key={i} className="fix small">{s.assetTag}: {s.fix} <span className="muted">({s.from})</span></div>
          ))}
        </div>
      )}
    </Modal>
  );
}
