import React, { useCallback, useEffect, useState } from 'react';
import { call, fmt } from './api.js';
import { Banner, Crit, Field, IssueLink, Loading, Lozenge } from './ui.jsx';

// The RunWell panel on a Jira work item: link it to an asset, see what fixed
// this before, and close it out with failure data.
export default function IssuePanel() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState(null);
  const load = useCallback(() => {
    call('getIssueContext').then(setData).catch((e) => setErr(e.message));
  }, []);
  useEffect(load, [load]);
  if (err) return <div className="panel"><Banner kind="error">{err}</Banner></div>;
  if (!data) return <Loading />;
  return (
    <div className="panel">
      <Banner kind={note && note.kind} onClose={() => setNote(null)}>{note && note.text}</Banner>
      {!data.linked ? (
        <LinkForm data={data} onLinked={() => { setNote({ kind: 'success', text: 'Linked. RunWell now tracks this as a corrective work order.' }); load(); }} />
      ) : (
        <>
          <AssetHeader data={data} />
          {data.kind === 'event' ? <Corrective data={data} onSaved={(t) => { setNote({ kind: 'success', text: t }); load(); }} /> : <Preventive data={data} onSaved={(t) => { setNote({ kind: 'success', text: t }); load(); }} />}
        </>
      )}
    </div>
  );
}

function AssetHeader({ data }) {
  const r = data.reliability;
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="row">
        <Crit level={data.asset.criticality} />
        <strong>{data.asset.tag}</strong>
        <span>{data.asset.name}</span>
        <Lozenge tone={data.kind === 'event' ? 'warning' : 'success'}>{data.kind === 'event' ? 'Corrective' : 'Preventive'}</Lozenge>
      </div>
      <div className="stats">
        <div className="stat"><div className="v">{r.failures}</div><div className="l">Failures, 12 months</div></div>
        <div className="stat"><div className="v">{r.mtbfHours !== null ? fmt.hours(r.mtbfHours) : '–'}</div><div className="l">MTBF</div></div>
        <div className="stat"><div className="v">{fmt.pct(r.availability, 2)}</div><div className="l">Availability</div></div>
      </div>
      {data.insights.map((i, n) => (
        <div className="insight small" key={n}><span className={`dot ${i.severity}`} aria-hidden="true" /><div>{i.text}</div></div>
      ))}
    </div>
  );
}

function Corrective({ data, onSaved }) {
  const ev = data.record;
  const ref = data.reference;
  const [f, setF] = useState({
    failureMode: ev.failureMode,
    mechanism: ev.mechanism || (data.similar.likelyMechanisms[0] && data.similar.likelyMechanisms[0].code) || '',
    cause: ev.cause || '',
    downtimeHours: ev.downtimeHours || '',
    repairHours: ev.repairHours || '',
    fix: ev.fix || '',
    parts: ev.parts || '',
  });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(ev.status !== 'closed');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await call('closeOutEvent', f);
      setEditing(false);
      onSaved('Close-out saved. The failure data is now part of this asset\'s history.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const s = data.similar;
  return (
    <div className="stack">
      <div className="card">
        <h3>What fixed this before</h3>
        {s.matches.length === 0 ? (
          <p className="small muted">No similar failures on record yet. The fix you record here will help the next person.</p>
        ) : (
          <>
            {s.likelyMechanisms.length > 0 && (
              <p className="small">
                Likely mechanism: {s.likelyMechanisms.map((m, i) => <span key={m.code}>{i > 0 && ', '}<strong>{m.name}</strong> ({m.share}%)</span>)}
              </p>
            )}
            {s.matches.slice(0, 3).map((m) => (
              <div className="match small" key={m.id}>
                <div className="row between">
                  <span><strong>{m.assetTag}</strong> {fmt.date(m.date)} {m.issueKey && <IssueLink issueKey={m.issueKey} />}</span>
                  <span className="score">{m.score}% match</span>
                </div>
                <div>{m.title}</div>
                {m.fix && <div className="fix">Fix: {m.fix}{m.parts ? ` · Parts: ${m.parts}` : ''}</div>}
              </div>
            ))}
          </>
        )}
      </div>
      <div className="card">
        <div className="row between">
          <h3 style={{ margin: 0 }}>Close-out</h3>
          {ev.status === 'closed' && !editing && <button className="btn subtle" onClick={() => setEditing(true)}>Edit</button>}
        </div>
        {ev.status === 'closed' && !editing ? (
          <div className="small" style={{ marginTop: 8 }}>
            <div>{ev.failureMode} {ref.failureModes.find((m) => m.code === ev.failureMode)?.name} · {ref.mechanisms.find((m) => m.code === ev.mechanism)?.name || 'mechanism not recorded'}</div>
            <div>{fmt.num(ev.downtimeHours, 1)} h down, {fmt.num(ev.repairHours, 1)} h repair</div>
            <div className="fix">Fix: {ev.fix}{ev.parts ? ` · Parts: ${ev.parts}` : ''}</div>
          </div>
        ) : (
          <div style={{ marginTop: 8 }}>
            <Banner kind="error">{err}</Banner>
            <div className="form-grid">
              <Field label="Failure mode">
                <select value={f.failureMode} onChange={set('failureMode')}>
                  {ref.failureModes.map((m) => <option key={m.code} value={m.code}>{m.name} ({m.code})</option>)}
                </select>
              </Field>
              <Field label="Mechanism">
                <select value={f.mechanism} onChange={set('mechanism')}>
                  <option value="">Choose</option>
                  {ref.mechanisms.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
                </select>
              </Field>
              <Field label="Cause">
                <select value={f.cause} onChange={set('cause')}>
                  <option value="">Choose</option>
                  {ref.causes.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}
                </select>
              </Field>
              <Field label="Downtime (hours)"><input type="number" min="0" step="0.5" value={f.downtimeHours} onChange={set('downtimeHours')} /></Field>
              <Field label="Repair time (hours)"><input type="number" min="0" step="0.5" value={f.repairHours} onChange={set('repairHours')} /></Field>
            </div>
            <Field label="What fixed it"><textarea value={f.fix} onChange={set('fix')} placeholder="Cleaned the oil cooler and replaced the intake filter" /></Field>
            <Field label="Parts used"><input value={f.parts} onChange={set('parts')} placeholder="Optional" /></Field>
            <button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save close-out'}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function Preventive({ data, onSaved }) {
  const o = data.record;
  const plan = data.plan || { checklist: [] };
  const [ticks, setTicks] = useState({});
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const done = async () => {
    setBusy(true);
    setErr(null);
    try {
      await call('completePm', { notes });
      onSaved('Recorded as done. The next one is scheduled from today.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <h3>{plan.title || 'Preventive work'}</h3>
      <p className="small muted">Due {fmt.date(o.dueDate)}, every {plan.intervalDays} days.</p>
      {o.completedDate ? (
        <Banner kind="success">Done on {fmt.date(o.completedDate)}.{o.notes ? ` Notes: ${o.notes}` : ''}</Banner>
      ) : (
        <>
          <div className="checklist">
            {(plan.checklist || []).map((c, i) => (
              <label key={i}>
                <input type="checkbox" checked={!!ticks[i]} onChange={(e) => setTicks({ ...ticks, [i]: e.target.checked })} />
                <span>{c}</span>
              </label>
            ))}
          </div>
          <Banner kind="error">{err}</Banner>
          <Field label="Notes"><textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Readings, findings, anything to follow up" /></Field>
          <button className="btn primary" onClick={done} disabled={busy}>{busy ? 'Saving…' : 'Mark as done'}</button>
          <p className="small muted">Moving the work item to Done does the same.</p>
        </>
      )}
    </div>
  );
}

function LinkForm({ data, onLinked }) {
  const [f, setF] = useState({ assetId: '', failureMode: '', description: '', downtimeHours: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (data.broken) return <Banner kind="error">This work item points to a RunWell record that was cleared.</Banner>;
  if (!data.assets.length) return <p className="small muted">Add assets in RunWell (Apps menu) to track maintenance on work items.</p>;
  const link = async () => {
    setBusy(true);
    setErr(null);
    try {
      await call('linkExistingIssue', f);
      onLinked();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  };
  return (
    <div>
      <p className="small">Is this a breakdown? Link it to an asset so RunWell can learn from it.</p>
      <Banner kind="error">{err}</Banner>
      <div className="form-grid">
        <Field label="Asset">
          <select value={f.assetId} onChange={set('assetId')}>
            <option value="">Choose the asset</option>
            {data.assets.map((a) => <option key={a.id} value={a.id}>{a.tag} {a.name}</option>)}
          </select>
        </Field>
        <Field label="Failure mode">
          <select value={f.failureMode} onChange={set('failureMode')}>
            <option value="">What did it do?</option>
            {data.reference.failureModes.map((m) => <option key={m.code} value={m.code}>{m.name} ({m.code})</option>)}
          </select>
        </Field>
      </div>
      <button className="btn primary" onClick={link} disabled={busy || !f.assetId || !f.failureMode}>{busy ? 'Linking…' : 'Link to asset'}</button>
    </div>
  );
}
