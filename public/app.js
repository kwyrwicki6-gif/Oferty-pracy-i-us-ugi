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

// Zdjęcia: wybierane w formularzu, skalowane canvasem do max 800 px
// i kompresowane JPEG (jakość ok. 0,7), wysyłane jako data URL base64.
const photoState = { 'job-form': [], 'service-form': [] };
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let maxSide = 800;
      let quality = 0.7;
      for (let attempt = 0; attempt < 4; attempt++) {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        // ok. 400 KB po dekodowaniu base64; zwykle wystarcza pierwsza próba
        if (dataUrl.length < 520000) return resolve(dataUrl);
        maxSide = Math.round(maxSide * 0.75);
        quality = Math.max(0.45, quality - 0.12);
      }
      reject(new Error('Zdjęcie jest za duże. Wybierz mniejsze zdjęcie.'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Nie udało się wczytać zdjęcia.')); };
    img.src = url;
  });
}
function renderPhotoPreview(form) {
  const box = form.querySelector('.photo-preview');
  const photos = photoState[form.id];
  box.innerHTML = photos.map((src, i) => `
    <div class="photo-thumb">
      <img src="${src}" alt="Zdjęcie ${i + 1}">
      <button type="button" data-remove="${i}" aria-label="Usuń zdjęcie ${i + 1}">×</button>
    </div>`).join('');
  box.querySelectorAll('[data-remove]').forEach((btn) => btn.addEventListener('click', () => {
    photos.splice(Number(btn.dataset.remove), 1);
    renderPhotoPreview(form);
  }));
}
function setupPhotoPicker(form) {
  const input = form.querySelector('.photo-input');
  if (!input) return;
  input.addEventListener('change', async () => {
    const photos = photoState[form.id];
    const files = [...input.files].slice(0, 3 - photos.length);
    if (input.files.length > files.length) alert('Możesz dodać maksymalnie 3 zdjęcia.');
    for (const file of files) {
      try { photos.push(await shrinkPhoto(file)); }
      catch (err) { alert(err.message); }
    }
    input.value = '';
    renderPhotoPreview(form);
  });
}
function clearPhotos(form) {
  photoState[form.id] = [];
  renderPhotoPreview(form);
}
function cardPhoto(item, alt) {
  return item.photos && item.photos[0]
    ? `<img class="card-photo" src="${item.photos[0]}" alt="${esc(alt)}" loading="lazy">` : '';
}
function starsText(rating) {
  const full = Math.round(rating);
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}
function ratingLine(s) {
  if (!s.reviews_count) return '<p class="rating"><span class="none">Brak opinii</span></p>';
  const avg = s.rating_avg.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const noun = s.reviews_count === 1 ? 'opinia' : (s.reviews_count < 5 ? 'opinie' : 'opinii');
  return `<p class="rating"><span class="stars">${starsText(s.rating_avg)}</span> ${avg} · ${s.reviews_count} ${noun}</p>`;
}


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
      ${cardPhoto(job, 'Zdjęcie zlecenia: ' + job.title)}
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
      ${job.photos && job.photos.length ? `<div class="gallery">${job.photos.map((src, i) => `<img src="${src}" alt="Zdjęcie ${i + 1} zlecenia">`).join('')}</div>` : ''}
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
  if (photoState['job-form'].length) data.photos = [...photoState['job-form']];
  ['budget_min', 'budget_max'].forEach((k) => { if (data[k] === '') delete data[k]; else data[k] = Number(data[k]); });
  try {
    const { job, manage_code } = await api('/api/jobs', { method: 'POST', body: JSON.stringify(data) });
    setMsg(form, 'Zlecenie opublikowane!', true);
    $('#manage-code').textContent = manage_code;
    $('#manage-code-box').hidden = false;
    $('#goto-job').onclick = () => { location.hash = 'job/' + job.id; };
    form.querySelectorAll('input,textarea').forEach((i) => { if (i.name === 'website') return; if (i.type === 'checkbox') i.checked = false; else i.value = ''; });
    form.querySelector('[name=region]').value = '';
    clearPhotos(form);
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
      ${cardPhoto(s, 'Zdjęcie fachowca: ' + s.name)}
      <h3>${esc(s.name)}</h3>
      ${ratingLine(s)}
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
        <button type="button" class="reviews-service" data-id="${s.id}">Opinie${s.reviews_count ? ` (${s.reviews_count})` : ''}</button>
        <button type="button" class="delete-service" data-id="${s.id}">Usuń ogłoszenie</button>
      </div>
      <div class="reviews-box" id="reviews-${s.id}" hidden></div>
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
  document.querySelectorAll('.reviews-service').forEach((btn) => btn.addEventListener('click', () => {
    toggleReviews(Number(btn.dataset.id)).catch((err) => alert(err.message));
  }));
}

async function toggleReviews(serviceId) {
  const box = $('#reviews-' + serviceId);
  if (!box.hidden) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = '<p class="hint">Wczytuję opinie…</p>';
  const { reviews } = await api(`/api/services/${serviceId}/reviews`);
  const list = reviews.length
    ? reviews.map((r) => `
      <div class="review">
        <p><span class="stars">${starsText(r.rating)}</span> <strong>${esc(r.author_name)}</strong></p>
        ${r.comment ? `<p>${esc(r.comment)}</p>` : ''}
      </div>`).join('')
    : '<p class="hint">Brak opinii. Bądź pierwszy po wykonanej pracy.</p>';
  box.innerHTML = `
    ${list}
    <form class="review-form" data-service="${serviceId}">
      <h4>Dodaj opinię</h4>
      <p class="hint">Opinię wystaw po wykonanej pracy.</p>
      <label>Twoje imię *<input name="author_name" required minlength="2" maxlength="60"></label>
      <div>
        <span>Ocena *</span>
        <div class="star-picker" role="radiogroup" aria-label="Ocena od 1 do 5 gwiazdek">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-stars="${n}" aria-label="${n} gwiazdek">★</button>`).join('')}
        </div>
      </div>
      <label>Opinia (maks. 50 słów)<textarea name="comment" rows="3" maxlength="500" placeholder="Krótko: jak poszła praca?"></textarea></label>
      <p class="hint word-count">0 / 50 słów</p>
      <input name="website" class="honeypot" tabindex="-1" autocomplete="off" aria-hidden="true">
      <label class="check accept"><input name="accept_terms" type="checkbox" required> <span>Akceptuję <a href="/regulamin" target="_blank" rel="noopener">regulamin</a> i <a href="/prywatnosc" target="_blank" rel="noopener">politykę prywatności</a> *</span></label>
      <button class="primary" type="submit">Wyślij opinię</button>
      <p class="form-msg" role="status"></p>
    </form>`;
  const form = box.querySelector('.review-form');
  let rating = 0;
  form.querySelectorAll('.star-picker button').forEach((btn) => btn.addEventListener('click', () => {
    rating = Number(btn.dataset.stars);
    form.querySelectorAll('.star-picker button').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.stars) <= rating);
    });
  }));
  const commentInput = form.querySelector('[name=comment]');
  commentInput.addEventListener('input', () => {
    const words = commentInput.value.trim() ? commentInput.value.trim().split(/\s+/).length : 0;
    form.querySelector('.word-count').textContent = `${words} / 50 słów`;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!rating) { setMsg(form, 'Wybierz ocenę od 1 do 5 gwiazdek.', false); return; }
    const data = formData(form);
    data.rating = rating;
    try {
      await api(`/api/services/${serviceId}/reviews`, { method: 'POST', body: JSON.stringify(data) });
      await loadServices();
      await toggleReviews(serviceId);
    } catch (err) { setMsg(form, err.message, false); }
  });
}
$('#s-category').addEventListener('change', () => loadServices().catch(() => {}));
$('#s-town').addEventListener('input', () => loadServices().catch(() => {}));

$('#service-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const data = formData(form);
  if (photoState['service-form'].length) data.photos = [...photoState['service-form']];
  data.range_km = data.range_km === '' ? 30 : Number(data.range_km);
  if (!data.available_from) delete data.available_from;
  try {
    const { manage_code } = await api('/api/services', { method: 'POST', body: JSON.stringify(data) });
    form.reset();
    clearPhotos(form);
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

setupPhotoPicker($('#job-form'));
setupPhotoPicker($('#service-form'));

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
