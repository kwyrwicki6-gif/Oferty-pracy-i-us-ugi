'use strict';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let currentJobId = null;
let selectedRegion = '';

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Wystąpił błąd. Spróbuj ponownie.');
  return data;
}

function showView(name) {
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  location.hash = '';
  showView(t.dataset.view);
  if (t.dataset.view === 'jobs') loadJobs();
  if (t.dataset.view === 'services') loadServices();
}));

function fmtDate(iso) {
  if (!iso) return '';
  return new Date(iso + 'T00:00:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });
}
function deadlineChip(job) {
  const d = job.days_left;
  let cls = 'deadline-ok';
  let label;
  if (d < 0) { cls = 'deadline-urgent'; label = `po terminie (${Math.abs(d)} dni temu)`; }
  else if (d === 0) { cls = 'deadline-urgent'; label = 'termin: dziś!'; }
  else if (d === 1) { cls = 'deadline-urgent'; label = 'został 1 dzień'; }
  else if (d <= 7) { cls = 'deadline-soon'; label = `zostało ${d} dni`; }
  else label = `zostało ${d} dni`;
  return `<span class="chip ${cls}">Termin: ${esc(fmtDate(job.deadline))} · ${label}</span>`;
}
function budgetText(job) {
  const fmt = (n) => n.toLocaleString('pl-PL') + ' zł';
  if (job.budget_min != null && job.budget_max != null) return fmt(job.budget_min) + ' – ' + fmt(job.budget_max);
  if (job.budget_max != null) return 'do ' + fmt(job.budget_max);
  if (job.budget_min != null) return 'od ' + fmt(job.budget_min);
  return 'budżet do ustalenia';
}
const STATUS_LABEL = { open: 'Otwarte', in_progress: 'W realizacji', closed: 'Zamknięte' };

async function loadJobs() {
  const params = new URLSearchParams();
  if ($('#f-q').value.trim()) params.set('q', $('#f-q').value.trim());
  if ($('#f-category').value) params.set('category', $('#f-category').value);
  if ($('#f-town').value.trim()) params.set('town', $('#f-town').value.trim());
  if (selectedRegion) params.set('region', selectedRegion);
  params.set('sort', $('#f-sort').value);
  if ($('#f-hide-expired').checked) params.set('hide_expired', '1');
  const { jobs } = await api('/api/jobs?' + params);
  $('#jobs-empty').hidden = jobs.length > 0;
  $('#jobs-list').innerHTML = jobs.map((job) => `
    <article class="job" data-id="${job.id}" tabindex="0">
      <h3>${esc(job.title)}</h3>
      <div class="meta">
        <span class="chip">${esc(job.category)}</span>
        <span class="chip">📍 ${esc(job.town)}</span>
        ${job.region ? `<span class="chip">woj. ${esc(job.region)}</span>` : ''}
        ${deadlineChip(job)}
        <span class="chip status-${job.status}">${STATUS_LABEL[job.status]}</span>
        <span class="chip">Ofert: ${job.offers_count}</span>
      </div>
      <p class="desc">${esc(job.description.slice(0, 180))}${job.description.length > 180 ? '…' : ''}</p>
      <p class="budget">${esc(budgetText(job))}</p>
    </article>`).join('');
  document.querySelectorAll('.job').forEach((el) => {
    const open = () => { location.hash = 'job/' + el.dataset.id; };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  });
}
['f-q', 'f-town'].forEach((id) => $('#' + id).addEventListener('input', () => loadJobs().catch(() => {})));
['f-category', 'f-sort', 'f-hide-expired'].forEach((id) => $('#' + id).addEventListener('change', () => loadJobs().catch(() => {})));

async function loadJob(id) {
  currentJobId = id;
  const { job, offers } = await api('/api/jobs/' + id);
  $('#job-detail').innerHTML = `
    <article class="job" style="cursor:default">
      <h3>${esc(job.title)}</h3>
      <div class="meta">
        <span class="chip">${esc(job.category)}</span>
        <span class="chip">📍 ${esc(job.town)}</span>
        ${job.region ? `<span class="chip">woj. ${esc(job.region)}</span>` : ''}
        ${deadlineChip(job)}
        <span class="chip status-${job.status}">${STATUS_LABEL[job.status]}</span>
      </div>
      <p class="desc">${esc(job.description)}</p>
      <p class="budget">Budżet: ${esc(budgetText(job))}</p>
      <p>Klient: <strong>${esc(job.contact_name)}</strong> · telefon: ${esc(job.phone_masked)}</p>
      <button class="phone-btn" id="reveal-job-phone" type="button">Pokaż telefon</button>
    </article>`;
  $('#reveal-job-phone').addEventListener('click', async (e) => {
    try {
      const { phone } = await api(`/api/jobs/${id}/reveal-phone`, { method: 'POST', body: '{}' });
      e.target.outerHTML = `<a href="tel:${esc(phone)}"><strong>${esc(phone)}</strong></a>`;
    } catch (err) { alert(err.message); }
  });
  $('#offer-form').hidden = job.status !== 'open';
  $('#offers-empty').hidden = offers.length > 0;
  $('#offers-list').innerHTML = offers.map((o) => `
    <article class="offer ${o.chosen ? 'chosen' : ''}">
      ${o.chosen ? '<p class="chosen-badge">✓ WYBRANA OFERTA</p>' : ''}
      <h3>${esc(o.name)}</h3>
      <p class="price">${o.price.toLocaleString('pl-PL')} zł</p>
      <div class="meta">
        <span class="chip">Start: ${esc(fmtDate(o.start_date))}</span>
        <span class="chip">Telefon: ${esc(o.phone_masked)}</span>
      </div>
      ${o.message ? `<p class="desc">${esc(o.message)}</p>` : ''}
      <div class="row">
        <button type="button" class="reveal-offer" data-id="${o.id}">Pokaż telefon</button>
        <button type="button" class="choose-offer" data-id="${o.id}">Wybierz tę ofertę</button>
      </div>
    </article>`).join('');
  document.querySelectorAll('.reveal-offer').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      const { phone } = await api(`/api/jobs/${id}/reveal-phone`, {
        method: 'POST', body: JSON.stringify({ offer_id: Number(btn.dataset.id) }),
      });
      btn.outerHTML = `<a href="tel:${esc(phone)}"><strong>${esc(phone)}</strong></a>`;
    } catch (err) { alert(err.message); }
  }));
  document.querySelectorAll('.choose-offer').forEach((btn) => btn.addEventListener('click', async () => {
    const code = document.querySelector('#manage-form [name=manage_code]').value.trim();
    const msg = document.querySelector('#manage-form .form-msg');
    if (!code) {
      msg.className = 'form-msg error';
      msg.textContent = 'Najpierw wpisz kod zarządzania w formularzu poniżej.';
      document.querySelector('#manage-form').scrollIntoView({ behavior: 'smooth' });
      return;
    }
    try {
      await api(`/api/jobs/${id}/choose`, {
        method: 'POST', body: JSON.stringify({ offer_id: Number(btn.dataset.id), manage_code: code }),
      });
      await loadJob(id);
    } catch (err) { msg.className = 'form-msg error'; msg.textContent = err.message; }
  }));
  showView('job');
}
$('#back-jobs').addEventListener('click', () => { location.hash = ''; showView('jobs'); loadJobs(); });

function formData(form) {
  const data = {};
  new FormData(form).forEach((v, k) => { data[k] = k === 'accept_terms' ? true : (typeof v === 'string' ? v.trim() : v); });
  return data;
}
function setMsg(form, text, ok) {
  const msg = form.querySelector('.form-msg');
  msg.className = 'form-msg ' + (ok ? 'ok' : 'error');
  msg.textContent = text;
}

$('#job-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = formData(form);
  ['budget_min', 'budget_max'].forEach((k) => { if (data[k] === '') delete data[k]; else data[k] = Number(data[k]); });
  try {
    const { job, manage_code } = await api('/api/jobs', { method: 'POST', body: JSON.stringify(data) });
    setMsg(form, 'Zlecenie opublikowane!', true);
    $('#manage-code').textContent = manage_code;
    $('#manage-code-box').hidden = false;
    $('#goto-job').onclick = () => { location.hash = 'job/' + job.id; };
    form.querySelectorAll('input,textarea').forEach((i) => { if (i.name === 'website') return; if (i.type === 'checkbox') i.checked = false; else i.value = ''; });
    form.querySelector('[name=region]').value = '';
  } catch (err) { setMsg(form, err.message, false); }
});

$('#offer-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = formData(form);
  data.price = Number(data.price);
  try {
    await api(`/api/jobs/${currentJobId}/offers`, { method: 'POST', body: JSON.stringify(data) });
    form.reset();
    await loadJob(currentJobId);
  } catch (err) { setMsg(form, err.message, false); }
});

async function changeStatus(status) {
  const form = $('#manage-form');
  const code = form.querySelector('[name=manage_code]').value.trim();
  if (!code) { setMsg(form, 'Wpisz kod zarządzania.', false); return; }
  try {
    await api(`/api/jobs/${currentJobId}/status`, {
      method: 'POST', body: JSON.stringify({ status, manage_code: code }),
    });
    await loadJob(currentJobId);
  } catch (err) { setMsg(form, err.message, false); }
}
$('#btn-close-job').addEventListener('click', () => changeStatus('closed'));
$('#btn-reopen-job').addEventListener('click', () => changeStatus('open'));
$('#btn-delete-job').addEventListener('click', async () => {
  const form = $('#manage-form');
  const code = form.querySelector('[name=manage_code]').value.trim();
  if (!code) { setMsg(form, 'Wpisz kod zarządzania.', false); return; }
  if (!confirm('Na pewno usunąć to ogłoszenie? Tej operacji nie da się cofnąć.')) return;
  try {
    await api(`/api/jobs/${currentJobId}/delete`, {
      method: 'POST', body: JSON.stringify({ manage_code: code }),
    });
    location.hash = '';
    showView('jobs');
    await loadJobs();
  } catch (err) { setMsg(form, err.message, false); }
});

async function loadServices() {
  const params = new URLSearchParams();
  if ($('#s-category').value) params.set('category', $('#s-category').value);
  if ($('#s-town').value.trim()) params.set('town', $('#s-town').value.trim());
  if (selectedRegion) params.set('region', selectedRegion);
  const { services } = await api('/api/services?' + params);
  $('#services-empty').hidden = services.length > 0;
  $('#services-list').innerHTML = services.map((s) => `
    <article class="service">
      <h3>${esc(s.name)}</h3>
      <div class="meta">
        <span class="chip">${esc(s.category)}</span>
        <span class="chip">📍 ${esc(s.town)} · dojazd do ${s.range_km} km</span>
        ${s.region ? `<span class="chip">woj. ${esc(s.region)}</span>` : ''}
        ${s.available_from ? `<span class="chip deadline-ok">Wolny termin od ${esc(fmtDate(s.available_from))}</span>` : ''}
        <span class="chip">Telefon: ${esc(s.phone_masked)}</span>
      </div>
      <p class="desc">${esc(s.description)}</p>
      <div class="row">
        <button type="button" class="phone-btn reveal-service" data-id="${s.id}">Pokaż telefon</button>
        <button type="button" class="delete-service" data-id="${s.id}">Usuń ogłoszenie</button>
      </div>
    </article>`).join('');
  document.querySelectorAll('.reveal-service').forEach((btn) => btn.addEventListener('click', async () => {
    try {
      const { phone } = await api(`/api/services/${btn.dataset.id}/reveal-phone`, { method: 'POST', body: '{}' });
      btn.outerHTML = `<a href="tel:${esc(phone)}"><strong>${esc(phone)}</strong></a>`;
    } catch (err) { alert(err.message); }
  }));
  document.querySelectorAll('.delete-service').forEach((btn) => btn.addEventListener('click', async () => {
    const code = prompt('Wpisz kod zarządzania otrzymany przy dodawaniu ogłoszenia:');
    if (!code) return;
    if (!confirm('Na pewno usunąć to ogłoszenie? Tej operacji nie da się cofnąć.')) return;
    try {
      await api(`/api/services/${btn.dataset.id}/delete`, {
        method: 'POST', body: JSON.stringify({ manage_code: code.trim() }),
      });
      await loadServices();
    } catch (err) { alert(err.message); }
  }));
}
$('#s-category').addEventListener('change', () => loadServices().catch(() => {}));
$('#s-town').addEventListener('input', () => loadServices().catch(() => {}));

$('#service-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = formData(form);
  data.range_km = data.range_km === '' ? 30 : Number(data.range_km);
  if (!data.available_from) delete data.available_from;
  try {
    const { manage_code } = await api('/api/services', { method: 'POST', body: JSON.stringify(data) });
    form.reset();
    setMsg(form, 'Usługa opublikowana! Zobaczysz ją w zakładce Fachowcy.', true);
    $('#service-manage-code').textContent = manage_code;
    $('#service-code-box').hidden = false;
  } catch (err) { setMsg(form, err.message, false); }
});

function setRegion(region) {
  selectedRegion = region || '';
  document.querySelectorAll('#poland-map .region').forEach((el) => {
    const active = el.dataset.region === selectedRegion;
    el.classList.toggle('selected', active);
    el.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const sel = $('#region-filter');
  if (sel) sel.value = selectedRegion;
  $('#region-status').textContent = selectedRegion
    ? `Pokazuję ogłoszenia: województwo ${selectedRegion}.`
    : 'Pokazuję ogłoszenia z całej Polski.';
  loadJobs().catch(() => {});
  loadServices().catch(() => {});
}
document.querySelectorAll('#poland-map .region').forEach((el) => {
  const toggle = () => setRegion(el.dataset.region === selectedRegion ? '' : el.dataset.region);
  el.addEventListener('click', toggle);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
  });
});
$('#region-filter').addEventListener('change', (e) => setRegion(e.target.value));
$('#region-clear').addEventListener('click', () => setRegion(''));

function route() {
  const m = location.hash.match(/^#job\/(\d+)$/);
  if (m) loadJob(Number(m[1])).catch((err) => alert(err.message));
}
window.addEventListener('hashchange', route);

(async function init() {
  const today = new Date().toISOString().slice(0, 10);
  document.querySelector('#job-form [name=deadline]').min = today;
  document.querySelector('#offer-form [name=start_date]').min = today;
  const meta = await api('/api/meta');
  const fill = (sel, withAll) => {
    sel.innerHTML = (withAll ? '<option value="">Wszystkie kategorie</option>' : '') +
      meta.categories.map((c) => `<option>${esc(c)}</option>`).join('');
  };
  fill($('#f-category'), true); fill($('#s-category'), true);
  fill(document.querySelector('#job-form [name=category]'), false);
  fill(document.querySelector('#service-form [name=category]'), false);
  $('#towns').innerHTML = meta.towns.map((t) => `<option value="${esc(t)}">`).join('');
  const regionOptions = (meta.regions || []).map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join('');
  $('#region-filter').innerHTML = '<option value="">Cała Polska</option>' + regionOptions;
  document.querySelectorAll('[name=region]').forEach((sel) => {
    sel.innerHTML = '<option value="">Wybierz województwo</option>' + regionOptions;
  });
  await loadJobs();
  route();
})().catch((err) => console.error(err));
