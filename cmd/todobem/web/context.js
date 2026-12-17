'use strict';

function usageTable(headers, rows) {
  return `<div class="usage-scroll"><table class="usage-table"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function usageMean(values, format = fmtTok) {
  return values.length ? format(Math.round(values.reduce((sum, n) => sum + n, 0) / values.length)) : '—';
}

function usageJump(t) {
  return `<button class="text-btn" data-action="jump" data-t="${Number(t)}">${stampS(t)}</button>`;
}

function usagePlot(calls, label = 'Input and cached tokens per call') {
  if (!calls.length || calls.some(c => !c.input)) return '—';
  const peak = calls.reduce((n, c) => Math.max(n, c.input), 1);
  if (calls.length === 1) return `<span class="muted-note">${fmtTok(calls[0].input)} · ${fmtTok(calls[0].cached)} cached</span>`;
  const line = key => calls.map((c, i) => `${(300 * i / Math.max(1, calls.length - 1)).toFixed(1)},${(39 - 36 * c[key] / peak).toFixed(1)}`).join(' ');
  return `<svg class="usage-plot" viewBox="0 0 300 42" role="img" aria-label="${esc(label)}"><polyline points="${line('input')}" stroke="#78c8ee"/><polyline points="${line('cached')}" stroke="#57c398"/></svg>`;
}

function laneHistory(lane) {
  const events = [...(lane.context_events || [])];
  for (const mk of lane.markers || []) {
    if (mk.kind === 'agent_started') events.push({ t: mk.t, kind: 'Agent launched', names: [mk.ref, mk.spawn_model, mk.spawn_effort].filter(Boolean) });
    if (mk.kind === 'skill') events.push({ t: mk.t, kind: 'Skill invoked', names: [mk.ref] });
  }
  for (const op of lane.ops || []) {
    for (const e of op.evidence || []) events.push({ ...e, status: op.status });
    if (op.phase === 'compaction') events.push({ t: op.start, kind: 'Compaction' });
  }
  const calls = lane.calls || [];
  let largest = 0;
  let at = 0;
  for (const [i, c] of calls.entries()) {
    const prev = calls[i - 1];
    const delta = prev?.input && c.input ? c.input - prev.input : 0;
    if (delta > largest) {
      largest = delta;
      at = c.t;
    }
    events.push({ ...c, kind: prev?.model && c.model && prev.model !== c.model ? 'Model switch' : 'Response', delta });
  }
  events.sort((a, b) => a.t - b.t);
  const rows = events.map(e => {
    const labels = (e.names || []).map(esc);
    const names = labels.length > 3 ? `<details><summary>${labels.length} names</summary>${labels.join(' · ')}</details>` : labels.join(' · ');
    const item = e.total ? esc((e.model || 'Unknown') + (e.skill ? ' · attributed to ' + e.skill : '')) : names;
    const delta = e.delta ? `<span class="${e.delta === largest ? 'usage-rise' : ''}">${e.delta > 0 ? '+' : ''}${e.delta.toLocaleString()}</span>` : '';
    return [usageJump(e.t), esc(e.kind), item, e.bytes ? e.bytes.toLocaleString() + ' B' : esc(e.status || ''), e.input ? e.input.toLocaleString() : '', delta, e.input ? e.cached.toLocaleString() : '', e.total ? e.output.toLocaleString() : ''];
  });
  const reads = usageGroups(events.filter(e => e.kind === 'Skill read' || e.kind === 'Document read'), e => e.names?.[0]);
  const repeated = [...reads].filter(([, list]) => list.length > 1).map(([name, list]) => `${esc(name)} × ${list.length}`);
  const summary = repeated.length ? `<p>Repeated read attempts by filename · ${repeated.join(' · ')}</p>` : '';
  const growth = largest ? `Largest input increase <b class="usage-rise">+${largest.toLocaleString()}</b> at ${usageJump(at)}` : '';
  return `<div>${summary}${growth}${usageTable(['Time', 'Event', 'Model or source', 'Text or status', 'Input', 'Change', 'Cached', 'Output'], rows)}</div>`;
}

// Build the potentially long event table only for lanes the reader opens.
function openUsageLane(el) {
  if (!el.open || !el.dataset.laneHistory || el.childElementCount > 1) return;
  const lane = current()?.laneById.get(el.dataset.laneHistory);
  if (lane) el.insertAdjacentHTML('beforeend', laneHistory(lane));
}

document.addEventListener('toggle', e => {
  if (e.target?.dataset?.laneHistory) openUsageLane(e.target);
}, true);

function preserveUsage() {
  const keys = new Map($$('details[data-usage][open]').map(el => {
    const box = el.querySelector('.usage-scroll');
    return [el.dataset.usage, [box?.scrollTop, box?.scrollLeft]];
  }));
  return () => {
    for (const el of $$('details[data-usage]')) {
      const pos = keys.get(el.dataset.usage);
      if (!pos) continue;
      el.open = true;
      openUsageLane(el);
      const box = el.querySelector('.usage-scroll');
      if (box) {
        box.scrollTop = pos[0] || 0;
        box.scrollLeft = pos[1] || 0;
      }
    }
  };
}

function contextHTML(m) {
  if (!m.lanes.some(l => l.calls?.length || l.context_events?.length || l.ops?.some(o => o.evidence?.length) || l.markers?.some(k => k.kind === 'skill'))) return '';
  const starts = m.lanes.slice(1).map(l => l.calls?.[0]?.input).filter(Boolean);
  const lanes = m.lanes.map((l, i) => {
    const calls = l.calls || [];
    const first = calls[0];
    const cat = l.context_events?.find(e => e.kind === 'Skill catalog');
    const start = m.agentMarks?.get(l.id)?.find(k => k.kind === 'agent_started')?.t || l.started;
    const name = i ? l.nickname || l.role || l.path || l.id : 'Main thread';
    const peak = calls.reduce((n, c) => Math.max(n, c.input), 0);
    const label = cat ? ` · ${cat.names?.length || 0} ${cat.names?.length === 1 ? 'skill' : 'skills'} listed (${cat.bytes || 0} B)` : '';
    const models = calls.filter((c, j) => !j || calls[j - 1].model !== c.model).map(c => esc(c.model || '?')).join(' → ');
    return `<div class="usage-lane"><div><button class="text-btn" data-action="zoom-lane" data-lane="${esc(l.id)}">${esc(name)}</button>${l.replayed_history ? ' · recorded history replay' : ''} · ${usageJump(start)} · ${models}<p>First input <b>${first?.input ? first.input.toLocaleString() : '—'}</b> · cached ${first?.input ? first.cached.toLocaleString() : '—'} · peak ${peak ? fmtTok(peak) : '—'} · total ${l.tokens ? fmtTok(l.tokens.total) : '—'}${label}</p></div>${usagePlot(calls)}<details data-usage="lane-${esc(l.id)}" data-lane-history="${esc(l.id)}"><summary>${calls.length} ${calls.length === 1 ? 'response' : 'responses'} · inspect events</summary></details></div>`;
  });
  return `<details class="card usage" data-usage="context"><summary>Context &amp; agents · ${m.lanes.length - 1} ${m.lanes.length === 2 ? 'sub-agent' : 'sub-agents'} · ${usageMean(starts)} mean first input (${starts.length} measured)</summary><p>Blue shows input per response, green its cached part. Each lane scales to its peak. First input includes the task and inherited history. A listing shows availability. Read attempts and CLI calls do not prove injection or review. Text sizes in bytes can overlap. Timing alone cannot assign token growth to an event.</p>${lanes.join('')}</details>`;
}

function usageGroups(items, key) {
  const groups = new Map();
  for (const item of items) {
    const k = key(item);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return groups;
}

function usageInstallation(s) {
  return (s.source || '?') + ' · ' + (s.id.split('@')[1] || 'local');
}

function usageGrowth(now, before) {
  if (!before) return '—';
  const delta = Math.round((now / before - 1) * 100);
  return `<span class="${delta > 0 ? 'usage-rise' : ''}">${delta > 0 ? '+' : ''}${delta}%</span>`;
}

function trendHTML(trends) {
  const T = INSIGHT_TEXT.usage;
  const data = (trends || []).filter(s => s.tokens.total > 0).sort((a, b) => a.started - b.started);
  if (!data.length) return '';
  const sections = [];
  for (const [host, sessions] of usageGroups(data, usageInstallation)) {
    const totals = sessions.map(s => s.tokens.total);
    const half = Math.floor(totals.length / 2);
    const sum = numbers => numbers.reduce((a, b) => a + b, 0);
    const growth = half ? usageGrowth(sum(totals.slice(-half)), sum(totals.slice(0, half))) : '—';
    const max = totals.reduce((a, b) => Math.max(a, b), 1);
    const model = a => a?.models?.join(' → ') || a?.model || '?';
    const agents = sessions.flatMap(s => (s.agents || []).slice(1));
    const starts = list => list.map(a => a.first?.input).filter(Boolean);
    const rows = sessions.map((s, i) => {
      const root = s.agents?.[0];
      const children = (s.agents || []).slice(1);
      const link = `<a class="text-btn" href="#session/${encodeURIComponent(s.id)}">${stamp(s.started)} · ${esc(s.id.slice(0, 6))}</a>`;
      const bar = `<div class="usage-bar" style="--width:${100 * s.tokens.total / max}%">${fmtTok(s.tokens.total)}</div>`;
      const previous = model(sessions[i - 1]?.agents?.[0]);
      const changed = i && model(root) !== '?' && previous !== '?' && model(root) !== previous;
      return [link, esc(s.cli || '?'), (changed ? '↗ ' : '') + esc(model(root)), bar, usageGrowth(s.tokens.total, totals[i - 1]), fmtTok(s.tokens.total - s.tokens.cached), fmt(s.time), children.length, usageMean(starts(children)), root?.first?.input ? fmtTok(root.first.input) : '—', root?.catalog_bytes || '—', sum((s.agents || []).map(a => a.invocations || 0)), sum((s.agents || []).map(a => a.cross_calls || 0)), s.changes, s.pushes];
    });
    const cohorts = [];
    for (const [key, list] of usageGroups(sessions, s => model(s.agents?.[0]))) {
      const changes = list.filter(s => s.changes);
      cohorts.push([esc(key), list.length, usageMean(list.map(s => s.tokens.total)), usageMean(list.map(s => s.time), fmt), usageMean(starts(list.map(s => s.agents?.[0]).filter(Boolean))), changes.length, changes.filter(s => s.verified).length, sum(list.map(s => s.pushes))]);
    }
    const history = [];
    if (sessions[0].source === 'codex') {
      for (const [label, list] of usageGroups(agents, a => a.replayed_history ? T.replay : T.unmarked)) {
        const measured = list.filter(a => a.first?.input);
        const mean = metric => usageMean(measured.map(a => metric(a.first)), n => n.toLocaleString());
        history.push([label, list.length, measured.length, mean(u => u.input), mean(u => u.cached), mean(u => u.input - u.cached)]);
      }
    }
    const roles = [];
    for (const [key, list] of usageGroups(agents, a => (a.role || a.kind) + ' · ' + model(a))) {
      roles.push([esc(key), list.length, starts(list).length, usageMean(starts(list)), usageMean(list.filter(a => a.first?.input).map(a => a.first.cached)), usageMean(list.map(a => a.tokens?.total).filter(Boolean)), usageMean(list.map(a => a.in_turn_ms), fmt), usagePlot(list.filter(a => a.tokens?.total).map(a => ({input:a.tokens.total, cached:a.tokens.cached})), 'Total and cached tokens per agent in session order')]);
    }
    sections.push(`<div class="usage-block"><h3>${esc(host)} · ${sessions.length} ${sessions.length === 1 ? T.session : T.sessions} · ${fmtTok(sum(totals))} ${T.total} · ${usageMean(totals)} ${T.average} · ${growth}</h3><p>${agents.length} ${agents.length === 1 ? T.agent : T.agents} · ${usageMean(starts(agents))} ${T.start} (${starts(agents).length}) · ${usageMean(agents.filter(a => a.first?.input).map(a => a.first.input - a.first.cached))} ${T.uncached}</p>${history.length ? usageTable(T.historyHead, history) : ''}${usageTable(T.sessionsHead, rows)}<details><summary>${T.models}</summary>${usageTable(T.modelsHead, cohorts)}${roles.length ? usageTable(T.rolesHead, roles) : ''}</details></div>`);
  }
  return `<section class="card usage"><h2>${T.title}</h2><p>${data.length}/${trends.length} ${T.note}</p>${sections.join('')}</section>`;
}

function fmtTok(n) {
  n = Number(n) || 0;
  return n >= 1e9 ? (n / 1e9).toFixed(2) + ' B' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? (n / 1e3).toFixed(0) + ' k' : String(n);
}
