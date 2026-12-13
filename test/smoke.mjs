// Testy dymne kluczowych przepływów. Uruchom: npm test
// Startuje serwer na wolnym porcie i sprawdza API przez HTTP.
// Domyślnie: tymczasowa baza SQLite. Gdy ustawione jest TEST_DATABASE_URL,
// ten sam zestaw testów biegnie na Postgresie (patrz test/postgres.mjs).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 3100 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
const tmp = mkdtempSync(join(tmpdir(), 'oferty-test-'));

const pgUrl = process.env.TEST_DATABASE_URL || '';
const server = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: {
    ...process.env, PORT: String(port), HOST: '127.0.0.1',
    DATABASE_PATH: join(tmp, 'test.db'),
    DATABASE_URL: pgUrl, // puste = SQLite; ustawione = Postgres
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

let passed = 0;
function check(name, cond, extra = '') {
  if (!cond) throw new Error(`FAIL: ${name} ${extra}`);
  passed++;
  console.log(`  ✓ ${name}`);
}
async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

try {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  console.log('Testy: Oferty pracy i usługi');

  const home = await fetch(base + '/');
  check('strona główna zwraca HTML', home.status === 200 && (await home.text()).includes('Oferty pracy i usługi'));

  const health = await call('GET', '/api/health');
  check(`health zgłasza bazę: ${pgUrl ? 'postgres' : 'sqlite'}`,
    health.data.ok === true && health.data.database === (pgUrl ? 'postgres' : 'sqlite'));

  const meta = await call('GET', '/api/meta');
  check('meta zawiera kategorie i miejscowości', meta.data.categories.includes('Łazienka') && meta.data.towns.includes('Szczecinek')
    && meta.data.regions.length === 16 && meta.data.regions.includes('zachodniopomorskie') && meta.data.regions.includes('mazowieckie'));

  // Dodanie zlecenia z terminem (dane wyraźnie testowe)
  const created = await call('POST', '/api/jobs', {
    accept_terms: true,
    title: 'TEST: Remont łazienki', category: 'Łazienka',
    description: 'Testowe ogłoszenie: glazura, hydraulika, montaż kabiny.',
    town: 'Szczecinek', region: 'zachodniopomorskie', budget_min: 8000, budget_max: 12000,
    deadline: inDays(9), contact_name: 'Jan Testowy', phone: '600 100 200',
  });
  check('dodanie zlecenia zwraca 201 i kod zarządzania', created.status === 201 && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(created.data.manage_code), JSON.stringify(created.data));
  const jobId = created.data.job.id;
  const code = created.data.manage_code;
  check('telefon w odpowiedzi jest zamaskowany', !JSON.stringify(created.data.job).includes('600100200') && created.data.job.phone_masked.includes('200'));
  check('odliczanie dni do terminu = 9', created.data.job.days_left === 9);
  check('zlecenie zwraca województwo', created.data.job.region === 'zachodniopomorskie');

  // Walidacja
  const bad = await call('POST', '/api/jobs', { title: 'x', category: 'Łazienka', description: 'krótki', town: 'Szczecinek', deadline: inDays(-1), contact_name: 'Jan', phone: '123' });
  check('nieprawidłowe zlecenie odrzucone (400)', bad.status === 400);
  const honeypot = await call('POST', '/api/jobs', {
    title: 'TEST spam', category: 'Inne', description: 'Wiadomość spamowa testowa numer jeden.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Bot', phone: '600100200', website: 'http://spam.example',
  });
  check('honeypot odrzuca bota (400)', honeypot.status === 400);
  const noTerms = await call('POST', '/api/jobs', {
    title: 'TEST bez regulaminu', category: 'Inne',
    description: 'Testowe ogłoszenie bez akceptacji regulaminu.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Jan Testowy', phone: '600100200',
  });
  check('zlecenie bez akceptacji regulaminu odrzucone (400)', noTerms.status === 400);
  const svcNoTerms = await call('POST', '/api/services', {
    name: 'TEST Bez Regulaminu', category: 'Inne',
    description: 'Testowa usługa bez akceptacji regulaminu.',
    town: 'Szczecinek', range_km: 30, phone: '600 200 300',
  });
  check('usługa bez akceptacji regulaminu odrzucona (400)', svcNoTerms.status === 400);
  const badRegion = await call('POST', '/api/jobs', {
    accept_terms: true, title: 'TEST złe województwo', category: 'Inne', region: 'nibylandia',
    description: 'Testowe ogłoszenie z nieprawidłowym województwem.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Jan Testowy', phone: '600100200',
  });
  check('zlecenie z błędnym województwem odrzucone (400)', badRegion.status === 400);

  // Lista + filtry
  const list = await call('GET', '/api/jobs?hide_expired=1&category=' + encodeURIComponent('Łazienka'));
  check('lista z filtrem kategorii zawiera zlecenie', list.data.jobs.some((j) => j.id === jobId));
  const listSearch = await call('GET', '/api/jobs?q=' + encodeURIComponent('REMONT'));
  check('wyszukiwanie ignoruje wielkość liter', listSearch.data.jobs.some((j) => j.id === jobId));
  const listOther = await call('GET', '/api/jobs?category=Dach');
  check('filtr innej kategorii nie zwraca zlecenia', !listOther.data.jobs.some((j) => j.id === jobId));
  const listRegion = await call('GET', '/api/jobs?region=' + encodeURIComponent('zachodniopomorskie'));
  check('filtr województwa zwraca zlecenie z regionem', listRegion.data.jobs.some((j) => j.id === jobId && j.region === 'zachodniopomorskie'));
  const listRegionOther = await call('GET', '/api/jobs?region=mazowieckie');
  check('filtr innego województwa nie zwraca zlecenia', !listRegionOther.data.jobs.some((j) => j.id === jobId));

  // Szczegóły + pokaż telefon
  const detail = await call('GET', `/api/jobs/${jobId}`);
  check('szczegóły bez ofert na start', detail.data.offers.length === 0 && detail.data.job.status === 'open');
  const reveal = await call('POST', `/api/jobs/${jobId}/reveal-phone`, {});
  check('pokaż telefon zwraca pełny numer', reveal.data.phone === '+48600100200');

  // Oferta fachowca
  const offer = await call('POST', `/api/jobs/${jobId}/offers`, {
    name: 'Firma Testowa', phone: '512 345 678', price: 9500,
    start_date: inDays(3), message: 'Cena z materiałem, gwarancja 2 lata.',
  });
  check('złożenie oferty zwraca 201', offer.status === 201, JSON.stringify(offer.data));
  const offerId = offer.data.offer.id;

  // Wybór oferty: zły kod, potem dobry
  const wrong = await call('POST', `/api/jobs/${jobId}/choose`, { offer_id: offerId, manage_code: 'ZZZZ-ZZZZ' });
  check('wybór oferty złym kodem odrzucony (403)', wrong.status === 403);
  const chosen = await call('POST', `/api/jobs/${jobId}/choose`, { offer_id: offerId, manage_code: code });
  check('wybór oferty dobrym kodem działa', chosen.status === 200 && chosen.data.status === 'in_progress');
  const after = await call('GET', `/api/jobs/${jobId}`);
  check('zlecenie w realizacji, oferta oznaczona jako wybrana',
    after.data.job.status === 'in_progress' && after.data.offers[0].chosen === true);

  const lateOffer = await call('POST', `/api/jobs/${jobId}/offers`, {
    name: 'Spóźniony', phone: '512345678', price: 9000, start_date: inDays(2), message: '',
  });
  check('oferta do zlecenia w realizacji odrzucona (409)', lateOffer.status === 409);

  // Zamknięcie kodem
  const closed = await call('POST', `/api/jobs/${jobId}/status`, { status: 'closed', manage_code: code });
  check('zamknięcie zlecenia kodem działa', closed.status === 200 && closed.data.status === 'closed');

  // Fachowcy: dodanie usługi + lista + telefon
  const svc = await call('POST', '/api/services', {
    accept_terms: true,
    name: 'TEST Glazurnik', category: 'Glazura i panele',
    description: 'Układanie płytek i paneli, testowy opis usługi.',
    town: 'Szczecinek', region: 'zachodniopomorskie', range_km: 30, available_from: inDays(7), phone: '600 200 300',
  });
  check('dodanie usługi zwraca 201 i kod zarządzania', svc.status === 201 && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(svc.data.manage_code), JSON.stringify(svc.data));
  const svcList = await call('GET', '/api/services?town=Szczecinek');
  check('lista fachowców zawiera usługę z zamaskowanym telefonem',
    svcList.data.services.some((s) => s.id === svc.data.service.id && s.phone_masked.includes('300')));
  const svcReveal = await call('POST', `/api/services/${svc.data.service.id}/reveal-phone`, {});
  check('pokaż telefon fachowca działa', svcReveal.data.phone === '+48600200300');
  check('usługa zwraca województwo', svc.data.service.region === 'zachodniopomorskie');
  const svcRegion = await call('GET', '/api/services?region=' + encodeURIComponent('zachodniopomorskie'));
  check('filtr województwa zwraca usługę', svcRegion.data.services.some((x) => x.id === svc.data.service.id));
  const svcRegionOther = await call('GET', '/api/services?region=mazowieckie');
  check('filtr innego województwa nie zwraca usługi', !svcRegionOther.data.services.some((x) => x.id === svc.data.service.id));


  // Kasowanie ogłoszeń kodem zarządzania
  const svcWrongDelete = await call('POST', `/api/services/${svc.data.service.id}/delete`, { manage_code: 'ZZZZ-ZZZZ' });
  check('kasowanie usługi złym kodem odrzucone (403)', svcWrongDelete.status === 403);
  const svcDelete = await call('POST', `/api/services/${svc.data.service.id}/delete`, { manage_code: svc.data.manage_code.toLowerCase() });
  check('kasowanie usługi dobrym kodem działa', svcDelete.status === 200 && svcDelete.data.deleted === true);
  const svcAfterDelete = await call('GET', '/api/services?town=Szczecinek');
  check('usunięta usługa nie widnieje na liście', !svcAfterDelete.data.services.some((s) => s.id === svc.data.service.id));

  const job2 = await call('POST', '/api/jobs', {
    accept_terms: true,
    title: 'TEST: Ogłoszenie do usunięcia', category: 'Inne',
    description: 'Testowe ogłoszenie przeznaczone do skasowania kodem.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Jan Testowy', phone: '600 100 200',
  });
  const jobWrongDelete = await call('POST', `/api/jobs/${job2.data.job.id}/delete`, { manage_code: 'ZZZZ-ZZZZ' });
  check('kasowanie zlecenia złym kodem odrzucone (403)', jobWrongDelete.status === 403);
  const jobDelete = await call('DELETE', `/api/jobs/${job2.data.job.id}`, { manage_code: job2.data.manage_code });
  check('kasowanie zlecenia dobrym kodem działa (DELETE)', jobDelete.status === 200 && jobDelete.data.deleted === true);
  const jobAfterDelete = await call('GET', `/api/jobs/${job2.data.job.id}`);
  check('usunięte zlecenie zwraca 404', jobAfterDelete.status === 404);

  console.log(`\nWszystkie testy przeszły: ${passed}/${passed}`);
} finally {
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
  if (process.exitCode) console.error(serverLog);
}
