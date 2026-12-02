const FIT_RANK = { Strong: 0, Good: 1, 'Early-careers (other field)': 2, Low: 3 };
const DEFAULTS = { fit: 'relevant', sen: '', fn: '', city: '', emp: '', permit: '', days: '', newOnly: false, q: '' };
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
};

let jobs = [];
let sponsors = [];
let meta = {};
let filters = { ...DEFAULTS, ...store.get('filters', {}) };
let tracker = store.get('tracker', {});

const daysAgo = (iso) => (Date.now() - Date.parse(iso + 'T00:00:00Z')) / 864e5;
const isNew = (j) => j['First Seen'] && daysAgo(j['First Seen']) <= 7;
const safeUrl = (u) => (/^https?:\/\//.test(u || '') ? u : null);
const fmtDate = (iso) => (iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

async function load(force = false) {
  const btn = $('#refresh');
  btn.classList.add('spin');
  const opts = force ? { cache: 'no-store' } : {};
  try {
    const [j, s, m] = await Promise.all(['jobs', 'sponsors', 'meta'].map((n) => fetch(`data/${n}.json`, opts).then((r) => r.json())));
    jobs = j; sponsors = s; meta = m;
    renderMeta();
    fillOptions();
    render();
    renderSponsors();
  } catch (e) {
    $('#updated').textContent = 'Could not load data. You may be offline.';
  } finally {
    btn.classList.remove('spin');
  }
}

function renderMeta() {
  const when = meta.updated_at ? new Date(meta.updated_at) : null;
  $('#updated').textContent = when
    ? `Updated ${when.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · register ${fmtDate(meta.register_date)}`
    : '';
  const failed = (meta.sources_failed || []).length;
  $('#meta-detail').textContent = `Last run: ${meta.sources_ok ?? '?'} boards OK${failed ? `, ${failed} failed (${meta.sources_failed.join(', ')})` : ''}. ${meta.closed_since_last_run ?? 0} roles closed since the previous run.`;
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  const repo = location.pathname.split('/').filter(Boolean)[0];
  if (m && repo) {
    const a = document.createElement('a');
    a.href = `https://github.com/${m[1]}/${repo}/actions/workflows/update.yml`;
    a.target = '_blank'; a.rel = 'noopener';
    a.textContent = 'Open "Update jobs" on GitHub and press Run workflow';
    $('#actions-link').replaceChildren(a, document.createTextNode('. It takes about 5 minutes, then tap ⟳ here.'));
  }
}

function fillOptions() {
  $$('select[data-opts]').forEach((sel) => {
    const field = sel.dataset.opts;
    const label = { Function: 'Any function', 'City Group': 'Any city', Employer: 'Any employer' }[field];
    const vals = [...new Set(jobs.map((j) => j[field]).filter(Boolean))].sort();
    sel.replaceChildren(new Option(label, ''), ...vals.map((v) => new Option(v, v)));
  });
  syncControls();
}

function syncControls() {
  $$('[data-f]').forEach((el) => {
    if (el.type === 'checkbox') el.checked = !!filters[el.dataset.f];
    else el.value = filters[el.dataset.f] ?? '';
  });
  $('#q').value = filters.q;
}

function matches(j) {
  const f = filters;
  if (f.fit === 'relevant' && j['CV Fit'] === 'Low') return false;
  if (f.fit && f.fit !== 'relevant' && j['CV Fit'] !== f.fit) return false;
  if (f.sen === 'early' && !['Graduate / Junior', 'Intern'].includes(j.Seniority)) return false;
  if (f.sen && f.sen !== 'early' && j.Seniority !== f.sen) return false;
  if (f.fn && j.Function !== f.fn) return false;
  if (f.city && j['City Group'] !== f.city) return false;
  if (f.emp && j.Employer !== f.emp) return false;
  if (f.permit && j['Permit Signal'] !== f.permit) return false;
  if (f.days && !(j['Date Posted'] && daysAgo(j['Date Posted']) <= Number(f.days))) return false;
  if (f.newOnly && !isNew(j)) return false;
  if (f.q) {
    const hay = [j.Title, j.Employer, j['Matched Keyword'], j['JD Snippet'], j.Function, j.City].join(' ').toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}

const sortJobs = (list) => list.sort((a, b) =>
  (isNew(b) - isNew(a)) ||
  (FIT_RANK[a['CV Fit']] ?? 9) - (FIT_RANK[b['CV Fit']] ?? 9) ||
  String(b['Date Posted'] || '').localeCompare(String(a['Date Posted'] || '')));

function badge(text, cls = '') {
  const b = document.createElement('span');
  b.className = 'badge ' + cls;
  b.textContent = text;
  return b;
}

function card(j) {
  const li = $('#card-tpl').content.firstElementChild.cloneNode(true);
  const t = tracker[j['Job ID']] || {};
  $('.title', li).textContent = j.Title;
  $('.org', li).textContent = `${j.Employer} · ${j.City || j['City Group'] || 'UK'}`;
  const badges = $('.badges', li);
  if (isNew(j)) badges.append(badge('New', 'new'));
  badges.append(badge(j['CV Fit'], j['CV Fit'] === 'Strong' ? 'strong' : j['CV Fit'] === 'Good' ? 'good' : ''));
  badges.append(badge(j.Seniority));
  const p = j['Permit Signal'];
  badges.append(badge(p === 'Licensed sponsor (not stated in ad)' ? 'Licensed sponsor' : p, p === 'Sponsorship mentioned' ? 'spons' : p === 'No sponsorship stated' ? 'nospons' : ''));
  if (j['Matched Keyword']) badges.append(badge(j['Matched Keyword']));
  if (j.Stale) badges.append(badge(`Not re-checked since ${fmtDate(j['Last Seen'])}`, 'stale'));
  $('.snippet', li).textContent = (j['JD Snippet'] || '').slice(0, 220) + ((j['JD Snippet'] || '').length > 220 ? '…' : '');
  $('.meta', li).textContent = [j['Salary (GBP)'], j['Date Posted'] ? `Posted ${fmtDate(j['Date Posted'])}` : ''].filter(Boolean).join(' · ') || ' ';
  const apply = $('.apply', li);
  const url = safeUrl(j['Apply URL']);
  if (url) apply.href = url; else apply.remove();
  const star = $('.star', li);
  star.textContent = t.saved ? '★' : '☆';
  star.classList.toggle('on', !!t.saved);
  star.setAttribute('aria-pressed', String(!!t.saved));
  star.onclick = () => toggle(j, 'saved');
  const ab = $('.applied-btn', li);
  ab.textContent = t.applied ? `Applied ${fmtDate(t.applied)}` : 'Mark applied';
  ab.classList.toggle('done', !!t.applied);
  ab.onclick = () => toggle(j, 'applied');
  return li;
}

function toggle(j, key) {
  const id = j['Job ID'];
  const t = { ...(tracker[id] || {}) };
  if (key === 'saved') t.saved = !t.saved;
  else t.applied = t.applied ? null : new Date().toISOString().slice(0, 10);
  if (!t.saved && !t.applied) delete tracker[id];
  else tracker[id] = { ...t, snapshot: { Title: j.Title, Employer: j.Employer, 'Apply URL': j['Apply URL'], City: j.City } };
  store.set('tracker', tracker);
  render();
}

function render() {
  const list = sortJobs(jobs.filter(matches));
  const cards = $('#cards');
  cards.replaceChildren(...list.map(card));
  if (!list.length) cards.innerHTML = '<li class="empty">No roles match these filters.</li>';
  $('#result-line').textContent = `${list.length} of ${jobs.length} roles`;

  const early = jobs.filter((j) => ['Graduate / Junior', 'Intern'].includes(j.Seniority)).length;
  const fit = jobs.filter((j) => j['CV Fit'] === 'Strong' || j['CV Fit'] === 'Good').length;
  const fresh = jobs.filter(isNew).length;
  $('#stats').replaceChildren(...[
    [jobs.length, 'UK roles'], [fit, 'Fit my CV'], [early, 'Grad / junior / intern'], [fresh, 'New this week'],
  ].map(([n, l]) => { const d = document.createElement('div'); d.className = 'stat'; d.innerHTML = '<b></b><span></span>'; d.firstChild.textContent = n; d.lastChild.textContent = l; return d; }));

  const byId = Object.fromEntries(jobs.map((j) => [j['Job ID'], j]));
  const tracked = Object.entries(tracker).map(([id, t]) => byId[id] || { ...t.snapshot, 'Job ID': id, 'CV Fit': 'Closed', Seniority: '', 'Permit Signal': '', 'JD Snippet': 'No longer listed on the employer’s board.' });
  $('#tracker-cards').replaceChildren(...tracked.map(card));
  if (!tracked.length) $('#tracker-cards').innerHTML = '<li class="empty">Tap ☆ on a role to save it here.</li>';
  $('#tracker-count').textContent = tracked.length ? `(${tracked.length})` : '';
}

function renderSponsors() {
  const scope = $('#scope').value;
  const list = sponsors.filter((s) => !scope || s['In scope'] === scope)
    .sort((a, b) => (b['UK jobs'] || 0) - (a['UK jobs'] || 0) || a.Sponsor.localeCompare(b.Sponsor));
  $('#sponsors').replaceChildren(...list.map((s) => {
    const li = document.createElement('li');
    li.className = 'sponsor';
    const h = document.createElement('h3'); h.textContent = s.Sponsor;
    const p1 = document.createElement('p'); p1.textContent = `${s.Sector} · ${s['Town/City']} · ${s.ATS} · ${s['UK jobs'] || 0} UK roles`;
    const p2 = document.createElement('p'); p2.textContent = s.Notes || '';
    li.append(h, p1, p2);
    const url = safeUrl(s['Careers URL']);
    if (url) {
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Careers page ↗';
      const p3 = document.createElement('p'); p3.append(a); li.append(p3);
    }
    return li;
  }));
  if (!list.length) $('#sponsors').innerHTML = '<li class="empty">No sponsors in this group.</li>';
}

function exportCsv() {
  const cols = ['Job ID', 'Title', 'Employer', 'City', 'Salary (GBP)', 'Date Posted', 'First Seen', 'Apply URL', 'JD Snippet', 'Matched Keyword', 'Function', 'Seniority', 'CV Fit', 'Permit Signal', 'ATS', 'Sector'];
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = sortJobs(jobs.filter(matches));
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `scaleup-uk-roles-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function setFilter(key, value) {
  filters = { ...filters, [key]: value };
  store.set('filters', filters);
  render();
}

$$('[data-f]').forEach((el) => el.addEventListener('change', () => setFilter(el.dataset.f, el.type === 'checkbox' ? el.checked : el.value)));
let qt;
$('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => setFilter('q', e.target.value.trim()), 200); });
$('#reset').onclick = () => { filters = { ...DEFAULTS }; store.set('filters', filters); syncControls(); render(); };
$('#export').onclick = exportCsv;
$('#refresh').onclick = () => load(true);
$('#scope').onchange = renderSponsors;
$('#toggle-filters').onclick = (e) => {
  const f = $('#filters');
  f.hidden = !f.hidden;
  e.currentTarget.setAttribute('aria-expanded', String(!f.hidden));
};
$$('.tab').forEach((t) => t.addEventListener('click', () => {
  $$('.tab').forEach((x) => { x.classList.toggle('active', x === t); x.setAttribute('aria-selected', String(x === t)); });
  $$('.panel').forEach((p) => { p.hidden = p.id !== `tab-${t.dataset.tab}`; });
}));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
load();
