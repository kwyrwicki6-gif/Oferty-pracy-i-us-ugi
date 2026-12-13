// Testy wersji Cloudflare Workers. Uruchom: npm run test:worker
//
// Handler z worker.mjs jest wywoływany bezpośrednio (bez wrangler dev),
// a zapytania SQL trafiają do prawdziwego Postgresa w pamięci (PGlite,
// ten sam silnik co test:postgres). Dzięki temu sprawdzamy prawdziwą
// składnię Postgresa, RETURNING id, LOWER() LIKE i COUNT(*), a nie mock.
// Pliki statyczne zastępuje prosty mock bindingu ASSETS.
// Prawdziwe połączenie z Neonem i wdrożenie na Cloudflare wymagają
// pierwszego wdrożenia (patrz TESTY.md).
import { PGlite } from '@electric-sql/pglite';
import worker, { createApp } from '../worker.mjs';

const pg = new PGlite();
const query = async (sql, params = []) => (await pg.query(sql, params)).rows;

const app = createApp({ query });
const env = {
  ASSETS: {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === '/' || pathname === '/index.html') {
        return new Response('<html lang="pl"><title>Oferty pracy i usługi</title></html>', {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return new Response('Not found', { status: 404 });
    },
  },
};

let passed = 0;
function check(name, cond, extra = '') {
  if (!cond) throw new Error(`FAIL: ${name} ${extra}`);
  passed++;
  console.log(`  ✓ ${name}`);
}
async function call(method, path, body, ip = '203.0.113.7') {
  const res = await app(new Request('https://oferty.example' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const TEST_PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvwH/2Q==';


try {
  console.log('Testy: wersja Cloudflare Workers');

  const home = await app(new Request('https://oferty.example/'), env);
  check('strona główna z assets zwraca HTML', home.status === 200
    && (await home.text()).includes('Oferty pracy i usługi'));

  const spa = await app(new Request('https://oferty.example/zlecenie/1'), env);
  check('nieznana ścieżka oddaje stronę główną (SPA)', spa.status === 200);

  const health = await call('GET', '/api/health');
  check('health zgłasza bazę postgres', health.data.ok === true && health.data.database === 'postgres');

  const meta = await call('GET', '/api/meta');
  check('meta zawiera kategorie i miejscowości',
    meta.data.categories.includes('Łazienka') && meta.data.towns.includes('Szczecinek')
    && meta.data.regions.length === 16 && meta.data.regions.includes('zachodniopomorskie') && meta.data.regions.includes('mazowieckie'));

  // Brak secretu DATABASE_URL: czytelny błąd po polsku, bez wycieku sekretów.
  const noSecret = await worker.fetch(
    new Request('https://oferty.example/api/health'), {}, {});
  const noSecretData = await noSecret.json();
  check('brak DATABASE_URL zwraca 500 po polsku',
    noSecret.status === 500 && noSecretData.error.includes('DATABASE_URL'));

  // Dodanie zlecenia z terminem (dane wyraźnie testowe)
  const created = await call('POST', '/api/jobs', {
    accept_terms: true,
    title: 'TEST: Remont łazienki', category: 'Łazienka',
    description: 'Testowe ogłoszenie: glazura, hydraulika, montaż kabiny.',
    town: 'Szczecinek', region: 'zachodniopomorskie', budget_min: 8000, budget_max: 12000,
    deadline: inDays(9), contact_name: 'Jan Testowy', phone: '600 100 200',
    photos: [TEST_PHOTO, TEST_PHOTO],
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
  check('zlecenie zwraca województwo', created.data.job.region === 'zachodniopomorskie');
  check('zlecenie ze zdjęciami: lista zwraca 1 zdjęcie i liczbę 2',
    created.data.job.photos.length === 1 && created.data.job.photos_count === 2
    && created.data.job.photos[0].startsWith('data:image/jpeg;base64,'));

  // Walidacja + honeypot
  const bad = await call('POST', '/api/jobs', {
    title: 'x', category: 'Łazienka', description: 'krótki', town: 'Szczecinek',
    deadline: inDays(-1), contact_name: 'Jan', phone: '123',
  });
  check('nieprawidłowe zlecenie odrzucone (400)', bad.status === 400);
  const honeypot = await call('POST', '/api/jobs', {
    title: 'TEST spam', category: 'Inne',
    description: 'Wiadomość spamowa testowa numer jeden.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Bot',
    phone: '600100200', website: 'http://spam.example',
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
  const badPhoto = await call('POST', '/api/jobs', {
    accept_terms: true, title: 'TEST złe zdjęcie', category: 'Inne',
    description: 'Testowe ogłoszenie z nieprawidłowym zdjęciem.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Jan Testowy', phone: '600100200',
    photos: ['data:image/png;base64,iVBORw0KGgo='],
  }, '198.51.100.10');
  check('zlecenie ze zdjęciem innym niż JPEG odrzucone (400)', badPhoto.status === 400);
  const bigPhoto = await call('POST', '/api/jobs', {
    accept_terms: true, title: 'TEST za duże zdjęcie', category: 'Inne',
    description: 'Testowe ogłoszenie z za dużym zdjęciem.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Jan Testowy', phone: '600100200',
    photos: ['data:image/jpeg;base64,/9j/' + 'A'.repeat(600000)],
  }, '198.51.100.11');
  check('zlecenie z za dużym zdjęciem odrzucone (400)', bigPhoto.status === 400);
  const manyPhotos = await call('POST', '/api/jobs', {
    accept_terms: true, title: 'TEST za dużo zdjęć', category: 'Inne',
    description: 'Testowe ogłoszenie z czterema zdjęciami.',
    town: 'Szczecinek', deadline: inDays(5), contact_name: 'Jan Testowy', phone: '600100200',
    photos: [TEST_PHOTO, TEST_PHOTO, TEST_PHOTO, TEST_PHOTO],
  }, '198.51.100.12');
  check('zlecenie z więcej niż 3 zdjęciami odrzucone (400)', manyPhotos.status === 400);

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
  check('szczegóły zlecenia zwracają wszystkie zdjęcia', detail.data.job.photos.length === 2);
  const reveal = await call('POST', `/api/jobs/${jobId}/reveal-phone`, {});
  check('pokaż telefon zwraca pełny numer', reveal.data.phone === '+48600100200');

  // Oferta fachowca
  const offer = await call('POST', `/api/jobs/${jobId}/offers`, {
    name: 'Firma Testowa', phone: '512 345 678', price: 9500,
    start_date: inDays(3), message: 'Cena z materiałem, gwarancja 2 lata.',
  });
  check('złożenie oferty zwraca 201', offer.status === 201, JSON.stringify(offer.data));
  const offerId = offer.data.offer.id;

  // Wybór oferty: zły kod, potem dobry (hash Web Crypto zgodny z server.js)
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

  const closed = await call('POST', `/api/jobs/${jobId}/status`, { status: 'closed', manage_code: code });
  check('zamknięcie zlecenia kodem działa', closed.status === 200 && closed.data.status === 'closed');

  // Fachowcy: dodanie usługi + lista + telefon
  const svc = await call('POST', '/api/services', {
    accept_terms: true,
    name: 'TEST Glazurnik', category: 'Glazura i panele',
    description: 'Układanie płytek i paneli, testowy opis usługi.',
    town: 'Szczecinek', region: 'zachodniopomorskie', range_km: 30, available_from: inDays(7), phone: '600 200 300',
    photos: [TEST_PHOTO],
  });
  check('dodanie usługi zwraca 201 i kod zarządzania', svc.status === 201 && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(svc.data.manage_code), JSON.stringify(svc.data));
  const svcList = await call('GET', '/api/services?town=Szczecinek');
  check('lista fachowców zawiera usługę z zamaskowanym telefonem',
    svcList.data.services.some((s) => s.id === svc.data.service.id && s.phone_masked.includes('300')));
  const svcReveal = await call('POST', `/api/services/${svc.data.service.id}/reveal-phone`, {});
  check('pokaż telefon fachowca działa', svcReveal.data.phone === '+48600200300');
  check('usługa zwraca województwo', svc.data.service.region === 'zachodniopomorskie');
  check('usługa ze zdjęciem i bez opinii na start',
    svc.data.service.photos.length === 1 && svc.data.service.photos_count === 1
    && svc.data.service.rating_avg === null && svc.data.service.reviews_count === 0);
  const svcRegion = await call('GET', '/api/services?region=' + encodeURIComponent('zachodniopomorskie'));
  check('filtr województwa zwraca usługę', svcRegion.data.services.some((x) => x.id === svc.data.service.id));
  const svcRegionOther = await call('GET', '/api/services?region=mazowieckie');
  check('filtr innego województwa nie zwraca usługi', !svcRegionOther.data.services.some((x) => x.id === svc.data.service.id));


  // Opinie o fachowcu
  const review1 = await call('POST', `/api/services/${svc.data.service.id}/reviews`, {
    accept_terms: true, author_name: 'Anna Testowa', rating: 5,
    comment: 'Szybko, czysto i zgodnie z ustaleniami. Polecam!',
  });
  check('dodanie opinii zwraca 201', review1.status === 201 && review1.data.review.rating === 5, JSON.stringify(review1.data));
  const review2 = await call('POST', `/api/services/${svc.data.service.id}/reviews`, {
    accept_terms: true, author_name: 'Piotr Testowy', rating: 4, comment: 'Dobra robota, drobne opóźnienie.',
  });
  check('druga opinia zwraca 201', review2.status === 201);
  const longReview = await call('POST', `/api/services/${svc.data.service.id}/reviews`, {
    accept_terms: true, author_name: 'Anna Testowa', rating: 5, comment: 'słowo '.repeat(51).trim(),
  });
  check('opinia powyżej 50 słów odrzucona (400)', longReview.status === 400);
  const badRating = await call('POST', `/api/services/${svc.data.service.id}/reviews`, {
    accept_terms: true, author_name: 'Anna Testowa', rating: 6, comment: 'Za wysoka ocena.',
  });
  check('ocena poza skalą 1-5 odrzucona (400)', badRating.status === 400);
  const reviewList = await call('GET', `/api/services/${svc.data.service.id}/reviews`);
  check('lista opinii zwraca 2 opinie', reviewList.data.reviews.length === 2
    && reviewList.data.reviews[0].author_name === 'Piotr Testowy');
  const svcRated = await call('GET', '/api/services?town=Szczecinek');
  const rated = svcRated.data.services.find((s) => s.id === svc.data.service.id);
  check('lista usług zwraca średnią ocenę 4,5 i liczbę opinii',
    rated && rated.rating_avg === 4.5 && rated.reviews_count === 2, JSON.stringify(rated));

  // Kasowanie ogłoszeń kodem zarządzania
  const svcWrongDelete = await call('POST', `/api/services/${svc.data.service.id}/delete`, { manage_code: 'ZZZZ-ZZZZ' });
  check('kasowanie usługi złym kodem odrzucone (403)', svcWrongDelete.status === 403);
  const svcDelete = await call('POST', `/api/services/${svc.data.service.id}/delete`, { manage_code: svc.data.manage_code.toLowerCase() });
  check('kasowanie usługi dobrym kodem działa', svcDelete.status === 200 && svcDelete.data.deleted === true);
  const svcAfterDelete = await call('GET', '/api/services?town=Szczecinek');
  check('usunięta usługa nie widnieje na liście', !svcAfterDelete.data.services.some((s) => s.id === svc.data.service.id));
  const reviewsAfterDelete = await call('GET', `/api/services/${svc.data.service.id}/reviews`);
  check('opinie usuniętej usługi zwracają 404', reviewsAfterDelete.status === 404);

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


  // Stara usługa bez kodu zarządzania (sprzed migracji): kasowanie niemożliwe
  const oldSvc = await query(
    `INSERT INTO services (name, category, description, town, range_km, phone)
     VALUES ('TEST Stary Fachowiec', 'Inne', 'Ogłoszenie sprzed kodów zarządzania.', 'Szczecinek', 30, '+48600200300')
     RETURNING id`, []);
  const oldSvcDelete = await call('POST', `/api/services/${oldSvc[0].id}/delete`, { manage_code: 'ABCD-EFGH' });
  check('starej usługi bez kodu nie da się usunąć (403 + komunikat o administratorze)',
    oldSvcDelete.status === 403 && oldSvcDelete.data.error.includes('administratorowi'));

  // Rate limit reveal: limit 30/h na IP, wykorzystano 2 — dobijamy do limitu.
  let limited = null;
  for (let i = 0; i < 40 && !limited; i++) {
    const r = await call('POST', `/api/jobs/${jobId}/reveal-phone`, {});
    if (r.status === 429) limited = r;
  }
  check('rate limit reveal telefonu zwraca 429 po przekroczeniu limitu', Boolean(limited));

  console.log(`\nWszystkie testy Workers przeszły: ${passed}/${passed}`);
} finally {
  await pg.close();
}
