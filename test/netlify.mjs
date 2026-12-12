// Testy wersji Netlify Functions. Uruchom: npm run test:netlify
//
// Handler z netlify/functions/api.mjs jest wywoływany bezpośrednio
// (bez netlify dev), a zapytania SQL trafiają do prawdziwego Postgresa
// w pamięci (PGlite, ten sam silnik co test:worker). Sprawdzamy też
// normalizację ścieżki po przekierowaniu z netlify.toml, brak
// DATABASE_URL w handlerze produkcyjnym oraz zawartość netlify.toml.
// Prawdziwe wdrożenie na Netlify i połączenie z Neonem wymagają
// pierwszego wdrożenia (patrz TESTY.md).
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import handler, { createApiHandler, normalizeRequest } from '../netlify/functions/api.mjs';

const pg = new PGlite();
const query = async (sql, params = []) => (await pg.query(sql, params)).rows;
const api = createApiHandler({ query });

let passed = 0;
function check(name, cond, extra = '') {
  if (!cond) throw new Error(`FAIL: ${name} ${extra}`);
  passed++;
  console.log(`  ✓ ${name}`);
}
async function call(method, path, body, context = { ip: '203.0.113.9' }) {
  const res = await api(new Request('https://oferty.example' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), context);
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

try {
  console.log('Testy: wersja Netlify Functions');

  // Normalizacja ścieżki po przekierowaniu /.netlify/functions/api/*
  const rewritten = normalizeRequest(
    new Request('https://oferty.example/.netlify/functions/api/jobs?hide_expired=1'),
    { ip: '203.0.113.9' });
  check('ścieżka funkcji normalizowana do /api/jobs',
    new URL(rewritten.url).pathname === '/api/jobs'
    && new URL(rewritten.url).searchParams.get('hide_expired') === '1');
  check('IP z context.ip trafia do x-forwarded-for (rate limit)',
    rewritten.headers.get('x-forwarded-for') === '203.0.113.9');

  // netlify.toml: publish, funkcje, przekierowanie API, nagłówki, Node 24
  const toml = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
  check('netlify.toml: publish = public i katalog funkcji',
    toml.includes('publish = "public"') && toml.includes('functions = "netlify/functions"'));
  check('netlify.toml: przekierowanie /api/* do funkcji',
    toml.includes('from = "/api/*"') && toml.includes('to = "/.netlify/functions/api/:splat"'));
  check('netlify.toml: nagłówki bezpieczeństwa i NODE_VERSION=24',
    toml.includes('Content-Security-Policy') && toml.includes('NODE_VERSION = "24"'));
  check('netlify.toml: bez sekretów (brak connection stringa)',
    !/postgres(ql)?:\/\//.test(toml));

  // Brak DATABASE_URL: handler produkcyjny zwraca 500 po polsku.
  const savedUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  const noSecret = await handler(
    new Request('https://oferty.example/api/health'), { ip: '203.0.113.9' });
  const noSecretData = await noSecret.json();
  check('brak DATABASE_URL zwraca 500 po polsku',
    noSecret.status === 500 && noSecretData.error.includes('DATABASE_URL'));
  if (savedUrl !== undefined) process.env.DATABASE_URL = savedUrl;

  const health = await call('GET', '/api/health');
  check('health zgłasza bazę postgres', health.data.ok === true && health.data.database === 'postgres');

  const meta = await call('GET', '/api/meta');
  check('meta zawiera kategorie i miejscowości',
    meta.data.categories.includes('Łazienka') && meta.data.towns.includes('Szczecinek'));

  // Ścieżka po przekierowaniu Netlify też działa end-to-end.
  const viaFunction = await call('GET', '/.netlify/functions/api/jobs?hide_expired=1');
  check('lista przez ścieżkę /.netlify/functions/api/jobs działa',
    viaFunction.status === 200 && Array.isArray(viaFunction.data.jobs));

  // Dodanie zlecenia z terminem (dane wyraźnie testowe)
  const created = await call('POST', '/api/jobs', {
    title: 'TEST: Malowanie pokoju', category: 'Pokój / malowanie',
    description: 'Testowe ogłoszenie: malowanie pokoju, grunt i dwie warstwy.',
    town: 'Szczecinek', budget_min: 1000, budget_max: 1500,
    deadline: inDays(9), contact_name: 'Anna Testowa', phone: '600 100 200',
  });
  check('dodanie zlecenia zwraca 201 i kod zarządzania',
    created.status === 201 && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(created.data.manage_code),
    JSON.stringify(created.data));
  const jobId = created.data.job.id;
  const code = created.data.manage_code;
  check('telefon w odpowiedzi jest zamaskowany',
    !JSON.stringify(created.data.job).includes('600100200')
    && created.data.job.phone_masked.includes('200'));
  check('odliczanie dni do terminu = 9', created.data.job.days_left === 9);

  const bad = await call('POST', '/api/jobs', {
    title: 'x', category: 'Dach', description: 'krótki', town: 'Szczecinek',
    deadline: inDays(-1), contact_name: 'Anna', phone: '123',
  });
  check('nieprawidłowe zlecenie odrzucone (400)', bad.status === 400);
  const honeypot = await call('POST', '/api/jobs', {
    title: 'TEST spam', category: 'Inne',
    description: 'Wiadomość spamowa testowa numer jeden.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Bot',
    phone: '600100200', website: 'http://spam.example',
  });
  check('honeypot odrzuca bota (400)', honeypot.status === 400);

  const list = await call('GET', '/api/jobs?hide_expired=1&category='
    + encodeURIComponent('Pokój / malowanie'));
  check('lista z filtrem kategorii zawiera zlecenie', list.data.jobs.some((j) => j.id === jobId));

  const detail = await call('GET', `/api/jobs/${jobId}`);
  check('szczegóły bez ofert na start', detail.data.offers.length === 0 && detail.data.job.status === 'open');
  const reveal = await call('POST', `/api/jobs/${jobId}/reveal-phone`, {});
  check('pokaż telefon zwraca pełny numer', reveal.data.phone === '+48600100200');

  const offer = await call('POST', `/api/jobs/${jobId}/offers`, {
    name: 'Firma Testowa', phone: '512 345 678', price: 1200,
    start_date: inDays(3), message: 'Farba w cenie, termin 2 dni.',
  });
  check('złożenie oferty zwraca 201', offer.status === 201, JSON.stringify(offer.data));
  const offerId = offer.data.offer.id;

  const wrong = await call('POST', `/api/jobs/${jobId}/choose`,
    { offer_id: offerId, manage_code: 'ZZZZ-ZZZZ' });
  check('wybór oferty złym kodem odrzucony (403)', wrong.status === 403);
  const chosen = await call('POST', `/api/jobs/${jobId}/choose`,
    { offer_id: offerId, manage_code: code });
  check('wybór oferty dobrym kodem działa', chosen.status === 200 && chosen.data.status === 'in_progress');

  const closed = await call('POST', `/api/jobs/${jobId}/status`,
    { status: 'closed', manage_code: code });
  check('zamknięcie zlecenia kodem działa', closed.status === 200 && closed.data.status === 'closed');

  const svc = await call('POST', '/api/services', {
    name: 'TEST Malarz', category: 'Pokój / malowanie',
    description: 'Malowanie mieszkań, testowy opis usługi.',
    town: 'Szczecinek', range_km: 30, available_from: inDays(7), phone: '600 200 300',
  });
  check('dodanie usługi zwraca 201', svc.status === 201, JSON.stringify(svc.data));
  const svcReveal = await call('POST', `/api/services/${svc.data.service.id}/reveal-phone`, {});
  check('pokaż telefon fachowca działa', svcReveal.data.phone === '+48600200300');

  // Rate limit reveal: limit 30/h na IP, wykorzystano 2 — dobijamy do limitu.
  let limited = null;
  for (let i = 0; i < 40 && !limited; i++) {
    const r = await call('POST', `/api/jobs/${jobId}/reveal-phone`, {});
    if (r.status === 429) limited = r;
  }
  check('rate limit reveal telefonu zwraca 429 po przekroczeniu limitu', Boolean(limited));

  console.log(`\nWszystkie testy Netlify przeszły: ${passed}/${passed}`);
} finally {
  await pg.close();
}
