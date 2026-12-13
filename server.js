'use strict';
/**
 * Oferty pracy i usługi — ogólnopolska tablica zleceń i usług.
 * Node.js >= 22.5. Baza (patrz db.js): DATABASE_URL -> Postgres (np. Neon),
 * brak DATABASE_URL -> lokalny plik SQLite (node:sqlite). Jedyna zależność
 * zewnętrzna to sterownik `pg`, używany tylko w trybie Postgres.
 * Konfiguracja wyłącznie przez zmienne środowiskowe
 * (PORT, HOST, DATABASE_URL, DATABASE_PATH).
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createDatabase } = require('./db');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_URL = process.env.DATABASE_URL || '';
const DB_PATH = process.env.DATABASE_PATH || path.join(__dirname, 'data', 'app.db');
const PUBLIC_DIR = path.join(__dirname, 'public');

const CATEGORIES = [
  'Łazienka', 'Kuchnia', 'Pokój / malowanie', 'Garaż / budowa', 'Dach',
  'Hydraulika', 'Elektryka', 'Glazura i panele', 'Mechanika samochodowa', 'Inne',
];
const TOWNS = [
  'Szczecinek', 'Borne Sulinowo', 'Barwice', 'Biały Bór', 'Grzmiąca',
  'Czaplinek', 'Parsęcko', 'Turowo', 'Jelenino', 'Krągi', 'Inna miejscowość',
];
const REGIONS = [
  'dolnośląskie', 'kujawsko-pomorskie', 'lubelskie', 'lubuskie', 'łódzkie',
  'małopolskie', 'mazowieckie', 'opolskie', 'podkarpackie', 'podlaskie',
  'pomorskie', 'śląskie', 'świętokrzyskie', 'warmińsko-mazurskie',
  'wielkopolskie', 'zachodniopomorskie',
];
const STATUSES = ['open', 'in_progress', 'closed'];

// ---------- Baza danych ----------
// Tworzona w main() przed nasłuchem: Postgres, gdy ustawione jest
// DATABASE_URL (darmowy start: Render + Neon), inaczej lokalny SQLite.
let db;

// ---------- Pomocnicze ----------
const todayISO = () => new Date().toISOString().slice(0, 10);

function daysLeft(deadline) {
  const ms = Date.parse(deadline + 'T00:00:00Z') - Date.parse(todayISO() + 'T00:00:00Z');
  return Math.round(ms / 86400000);
}

function maskPhone(phone) {
  const digits = phone.replace(/\D/g, '');
  const last = digits.slice(-3);
  return '••• ••• ' + last;
}

function publicJob(row, { allPhotos = false } = {}) {
  return {
    ...photosFields(row, allPhotos),
    id: row.id, title: row.title, category: row.category,
    description: row.description, town: row.town, region: row.region ?? null,
    budget_min: row.budget_min, budget_max: row.budget_max,
    deadline: row.deadline, days_left: daysLeft(row.deadline),
    contact_name: row.contact_name, phone_masked: maskPhone(row.phone),
    status: row.status, chosen_offer_id: row.chosen_offer_id,
    offers_count: row.offers_count == null ? undefined : Number(row.offers_count),
    created_at: row.created_at,
  };
}

function publicOffer(row, chosenId) {
  return {
    id: row.id, job_id: row.job_id, name: row.name,
    phone_masked: maskPhone(row.phone), price: row.price,
    start_date: row.start_date, message: row.message,
    chosen: chosenId === row.id, created_at: row.created_at,
  };
}

function publicService(row) {
  return {
    ...photosFields(row, false),
    id: row.id, name: row.name, category: row.category,
    description: row.description, town: row.town, region: row.region ?? null, range_km: row.range_km,
    available_from: row.available_from, phone_masked: maskPhone(row.phone),
    rating_avg: row.rating_avg == null ? null : Math.round(Number(row.rating_avg) * 10) / 10,
    reviews_count: row.reviews_count == null ? 0 : Number(row.reviews_count),
    created_at: row.created_at,
  };
}

// Kod zarządzania: pokazywany raz właścicielowi, w bazie tylko hash z solą.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function generateManageCode() {
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return code.slice(0, 4) + '-' + code.slice(4);
}
function hashCode(code, salt) {
  return crypto.createHash('sha256').update(salt + ':' + code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
}
function codeMatches(row, code) {
  if (!code || typeof code !== 'string' || !row.manage_salt || !row.manage_hash) return false;
  const a = Buffer.from(hashCode(code, row.manage_salt));
  const b = Buffer.from(row.manage_hash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireManageCode(row, code) {
  if (!row.manage_hash) {
    throw new ApiError(403, 'To ogłoszenie dodano przed wprowadzeniem kodów zarządzania, więc nie da się go usunąć kodem. Zgłoś je administratorowi strony.');
  }
  if (!codeMatches(row, code)) throw new ApiError(403, 'Nieprawidłowy kod zarządzania.');
}

// ---------- Walidacja ----------
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function reqString(body, field, label, min, max) {
  const v = typeof body[field] === 'string' ? body[field].trim() : '';
  if (v.length < min || v.length > max) {
    throw new ApiError(400, `Pole „${label}” musi mieć od ${min} do ${max} znaków.`);
  }
  return v;
}
function optInt(body, field, label, min, max) {
  const raw = body[field];
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError(400, `Pole „${label}” musi być liczbą całkowitą od ${min} do ${max}.`);
  }
  return n;
}
function reqPhone(body) {
  const raw = typeof body.phone === 'string' ? body.phone.trim() : '';
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^(\+48)?\d{9}$/.test(digits)) {
    throw new ApiError(400, 'Podaj poprawny numer telefonu (9 cyfr, opcjonalnie +48).');
  }
  return digits.startsWith('+48') ? digits : '+48' + digits;
}
function reqDate(body, field, label, { allowPast = false } = {}) {
  const v = typeof body[field] === 'string' ? body[field].trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw new ApiError(400, `Pole „${label}” musi być datą w formacie RRRR-MM-DD.`);
  }
  const d = daysLeft(v);
  if (!allowPast && d < 0) throw new ApiError(400, `Pole „${label}” nie może być datą z przeszłości.`);
  if (d > 730) throw new ApiError(400, `Pole „${label}” może być maksymalnie 2 lata do przodu.`);
  return v;
}
function reqCategory(body) {
  if (!CATEGORIES.includes(body.category)) throw new ApiError(400, 'Wybierz kategorię z listy.');
  return body.category;
}
function optRegion(body) {
  const v = body.region;
  if (v === undefined || v === null || v === '') return null;
  if (!REGIONS.includes(v)) throw new ApiError(400, 'Wybierz województwo z listy.');
  return v;
}

function checkHoneypot(body) {
  // Ukryte pole „website” wypełniają tylko boty.
  if (body.website) throw new ApiError(400, 'Nie udało się wysłać formularza.');
}

function reqAcceptTerms(body) {
  if (body.accept_terms !== true && body.accept_terms !== 'true') {
    throw new ApiError(400, 'Aby dodać ogłoszenie, zaakceptuj regulamin i politykę prywatności.');
  }
}

// Zdjęcia: do 3 miniatur JPEG (data URL base64) przechowywanych w bazie
// jako JSON. Przeglądarka skaluje je przed wysłaniem (max 800 px, jakość
// ok. 0,7); serwer pilnuje formatu i rozmiaru, żeby baza nie puchła.
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 400 * 1024;
function optPhotos(body) {
  const v = body.photos;
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.length > MAX_PHOTOS) {
    throw new ApiError(400, 'Możesz dodać maksymalnie 3 zdjęcia.');
  }
  for (const photo of v) {
    const m = typeof photo === 'string'
      && photo.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!m || !m[1].startsWith('/9j/')) {
      throw new ApiError(400, 'Zdjęcie musi być plikiem JPEG. Wybierz zdjęcie jeszcze raz.');
    }
    const b64 = m[1];
    const padding = b64.endsWith('==') ? 2 : (b64.endsWith('=') ? 1 : 0);
    const bytes = Math.floor(b64.length * 3 / 4) - padding;
    if (bytes > MAX_PHOTO_BYTES) {
      throw new ApiError(400, 'Zdjęcie jest za duże (maksymalnie 400 KB po zmniejszeniu). Wybierz mniejsze zdjęcie.');
    }
  }
  return v.length ? JSON.stringify(v) : null;
}
function storedPhotos(row) {
  try {
    const arr = JSON.parse(row.photos || '[]');
    return Array.isArray(arr)
      ? arr.filter((p) => typeof p === 'string' && p.startsWith('data:image/jpeg;base64,'))
      : [];
  } catch { return []; }
}
// Na listach zwracamy tylko pierwsze zdjęcie (oszczędność transferu),
// w szczegółach zlecenia wszystkie.
function photosFields(row, all) {
  const photos = storedPhotos(row);
  return { photos: all ? photos : photos.slice(0, 1), photos_count: photos.length };
}
function publicReview(row) {
  return {
    id: row.id, service_id: row.service_id, author_name: row.author_name,
    rating: Number(row.rating), comment: row.comment, created_at: row.created_at,
  };
}
function reqReview(body) {
  reqAcceptTerms(body);
  const authorName = reqString(body, 'author_name', 'Twoje imię', 2, 60);
  const rating = optInt(body, 'rating', 'Ocena', 1, 5);
  if (rating === null) throw new ApiError(400, 'Wybierz ocenę od 1 do 5 gwiazdek.');
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  if (comment.length > 500) throw new ApiError(400, 'Opinia może mieć maksymalnie 50 słów.');
  const words = comment ? comment.split(/\s+/).filter(Boolean).length : 0;
  if (words > 50) throw new ApiError(400, 'Opinia może mieć maksymalnie 50 słów.');
  return { authorName, rating, comment };
}


// ---------- Rate limit (w pamięci, per IP) ----------
const buckets = new Map();
function rateLimit(ip, key, limit, windowMs) {
  const now = Date.now();
  const id = key + ':' + ip;
  const arr = (buckets.get(id) || []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) throw new ApiError(429, 'Za dużo prób. Spróbuj ponownie za kilka minut.');
  arr.push(now);
  buckets.set(id, arr);
  if (buckets.size > 10000) buckets.clear();
}

// ---------- HTTP ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

// Limit treści żądania: domyślnie 64 KB, przy tworzeniu ogłoszeń ze
// zdjęciami (3 miniatury JPEG base64) do 1,5 MB.
function readBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) { reject(new ApiError(413, 'Zbyt duża treść żądania.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new ApiError(400, 'Nieprawidłowy format danych.')); }
    });
    req.on('error', reject);
  });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res, urlPath) {
  const clean = { '/regulamin': 'regulamin.html', '/prywatnosc': 'prywatnosc.html' }[urlPath];
  const rel = urlPath === '/' ? 'index.html' : (clean || urlPath.replace(/^\/+/, ''));
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    // SPA: nieznane ścieżki oddają stronę główną
    const index = path.join(PUBLIC_DIR, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    return res.end(fs.readFileSync(index));
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'public, max-age=300',
  });
  res.end(fs.readFileSync(file));
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

const getJob = (id) => db.get('SELECT * FROM jobs WHERE id = ?', [id]);

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const ip = clientIp(req);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, database: db.kind });
  }
  if (req.method === 'GET' && url.pathname === '/api/meta') {
    return sendJson(res, 200, { categories: CATEGORIES, towns: TOWNS, regions: REGIONS });
  }

  // ----- Lista zleceń -----
  if (req.method === 'GET' && url.pathname === '/api/jobs') {
    const q = url.searchParams;
    const where = [];
    const params = [];
    if (q.get('category')) { where.push('j.category = ?'); params.push(q.get('category')); }
    if (q.get('town')) { where.push('LOWER(j.town) LIKE LOWER(?)'); params.push('%' + q.get('town') + '%'); }
    if (q.get('region')) { where.push('j.region = ?'); params.push(q.get('region')); }
    if (q.get('q')) { where.push('(LOWER(j.title) LIKE LOWER(?) OR LOWER(j.description) LIKE LOWER(?))'); params.push('%' + q.get('q') + '%', '%' + q.get('q') + '%'); }
    const status = q.get('status');
    if (status && STATUSES.includes(status)) { where.push('j.status = ?'); params.push(status); }
    if (q.get('hide_expired') === '1') { where.push('j.deadline >= ?'); params.push(todayISO()); }
    const sortMap = {
      deadline: 'j.deadline ASC, j.id DESC',
      newest: 'j.id DESC',
      budget: 'COALESCE(j.budget_max, j.budget_min, 0) DESC, j.deadline ASC',
    };
    const order = sortMap[q.get('sort')] || sortMap.deadline;
    const rows = await db.all(`
      SELECT j.*, (SELECT COUNT(*) FROM offers o WHERE o.job_id = j.id) AS offers_count
      FROM jobs j ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY ${order} LIMIT 200`, params);
    return sendJson(res, 200, { jobs: rows.map(publicJob) });
  }

  // ----- Dodanie zlecenia -----
  if (req.method === 'POST' && url.pathname === '/api/jobs') {
    rateLimit(ip, 'create', 10, 10 * 60 * 1000);
    const body = await readBody(req, 1536 * 1024);
    checkHoneypot(body);
    reqAcceptTerms(body);
    const title = reqString(body, 'title', 'Tytuł', 5, 90);
    const category = reqCategory(body);
    const description = reqString(body, 'description', 'Opis', 20, 2000);
    const town = reqString(body, 'town', 'Miejscowość', 2, 60);
    const region = optRegion(body);
    const budgetMin = optInt(body, 'budget_min', 'Budżet od', 0, 10000000);
    const budgetMax = optInt(body, 'budget_max', 'Budżet do', 0, 10000000);
    if (budgetMin !== null && budgetMax !== null && budgetMin > budgetMax) {
      throw new ApiError(400, 'Budżet „od” nie może być większy niż budżet „do”.');
    }
    const deadline = reqDate(body, 'deadline', 'Termin');
    const contactName = reqString(body, 'contact_name', 'Imię', 2, 60);
    const phone = reqPhone(body);
    const photos = optPhotos(body);
    const code = generateManageCode();
    const salt = crypto.randomBytes(8).toString('hex');
    const jobId = await db.insert(`
      INSERT INTO jobs (title, category, description, town, region, photos, budget_min, budget_max,
        deadline, contact_name, phone, manage_salt, manage_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      title, category, description, town, region, photos, budgetMin, budgetMax,
      deadline, contactName, phone, salt, hashCode(code, salt)]);
    const job = await getJob(jobId);
    return sendJson(res, 201, { job: publicJob({ ...job, offers_count: 0 }), manage_code: code });
  }

  // ----- Szczegóły zlecenia + oferty -----
  const jobMatch = url.pathname.match(/^\/api\/jobs\/(\d+)$/);
  if (req.method === 'GET' && jobMatch) {
    const job = await getJob(Number(jobMatch[1]));
    if (!job) throw new ApiError(404, 'Nie znaleziono zlecenia.');
    const offers = await db.all('SELECT * FROM offers WHERE job_id = ? ORDER BY price ASC, id ASC', [job.id]);
    return sendJson(res, 200, {
      job: publicJob({ ...job, offers_count: offers.length }, { allPhotos: true }),
      offers: offers.map((o) => publicOffer(o, job.chosen_offer_id)),
    });
  }

  // ----- Pokaż telefon (klient albo fachowiec z oferty) -----
  const revealMatch = url.pathname.match(/^\/api\/jobs\/(\d+)\/reveal-phone$/);
  if (req.method === 'POST' && revealMatch) {
    rateLimit(ip, 'reveal', 30, 60 * 60 * 1000);
    const body = await readBody(req);
    const job = await getJob(Number(revealMatch[1]));
    if (!job) throw new ApiError(404, 'Nie znaleziono zlecenia.');
    if (body.offer_id) {
      const offer = await db.get('SELECT * FROM offers WHERE id = ? AND job_id = ?', [Number(body.offer_id), job.id]);
      if (!offer) throw new ApiError(404, 'Nie znaleziono oferty.');
      return sendJson(res, 200, { phone: offer.phone });
    }
    return sendJson(res, 200, { phone: job.phone });
  }

  // ----- Złożenie oferty -----
  const offerMatch = url.pathname.match(/^\/api\/jobs\/(\d+)\/offers$/);
  if (req.method === 'POST' && offerMatch) {
    rateLimit(ip, 'create', 10, 10 * 60 * 1000);
    const body = await readBody(req);
    checkHoneypot(body);
    const job = await getJob(Number(offerMatch[1]));
    if (!job) throw new ApiError(404, 'Nie znaleziono zlecenia.');
    if (job.status !== 'open') throw new ApiError(409, 'To zlecenie nie przyjmuje już ofert.');
    if (daysLeft(job.deadline) < 0) throw new ApiError(409, 'Termin tego zlecenia już minął.');
    const name = reqString(body, 'name', 'Imię / nazwa firmy', 2, 80);
    const phone = reqPhone(body);
    const price = optInt(body, 'price', 'Cena', 1, 10000000);
    if (price === null) throw new ApiError(400, 'Podaj cenę oferty.');
    const startDate = reqDate(body, 'start_date', 'Termin rozpoczęcia');
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 1000) : '';
    const offerId = await db.insert(
      'INSERT INTO offers (job_id, name, phone, price, start_date, message) VALUES (?, ?, ?, ?, ?, ?)',
      [job.id, name, phone, price, startDate, message]);
    const offer = await db.get('SELECT * FROM offers WHERE id = ?', [offerId]);
    return sendJson(res, 201, { offer: publicOffer(offer, job.chosen_offer_id) });
  }

  // ----- Wybór oferty (kod zarządzania) -----
  const chooseMatch = url.pathname.match(/^\/api\/jobs\/(\d+)\/choose$/);
  if (req.method === 'POST' && chooseMatch) {
    rateLimit(ip, 'manage', 30, 10 * 60 * 1000);
    const body = await readBody(req);
    const job = await getJob(Number(chooseMatch[1]));
    if (!job) throw new ApiError(404, 'Nie znaleziono zlecenia.');
    requireManageCode(job, body.manage_code);
    const offer = await db.get('SELECT * FROM offers WHERE id = ? AND job_id = ?', [Number(body.offer_id), job.id]);
    if (!offer) throw new ApiError(404, 'Nie znaleziono oferty.');
    await db.run("UPDATE jobs SET chosen_offer_id = ?, status = 'in_progress' WHERE id = ?", [offer.id, job.id]);
    return sendJson(res, 200, { ok: true, status: 'in_progress', chosen_offer_id: offer.id });
  }

  // ----- Zmiana statusu (kod zarządzania) -----
  const statusMatch = url.pathname.match(/^\/api\/jobs\/(\d+)\/status$/);
  if (req.method === 'POST' && statusMatch) {
    rateLimit(ip, 'manage', 30, 10 * 60 * 1000);
    const body = await readBody(req);
    const job = await getJob(Number(statusMatch[1]));
    if (!job) throw new ApiError(404, 'Nie znaleziono zlecenia.');
    requireManageCode(job, body.manage_code);
    if (!STATUSES.includes(body.status)) throw new ApiError(400, 'Nieprawidłowy status.');
    await db.run('UPDATE jobs SET status = ? WHERE id = ?', [body.status, job.id]);
    return sendJson(res, 200, { ok: true, status: body.status });
  }

  // ----- Kasowanie zlecenia (kod zarządzania) -----
  const jobDeleteMatch = url.pathname.match(/^\/api\/jobs\/(\d+)(?:\/delete)?$/);
  if ((req.method === 'POST' && url.pathname.endsWith('/delete') && jobDeleteMatch)
      || (req.method === 'DELETE' && jobDeleteMatch)) {
    rateLimit(ip, 'manage', 30, 10 * 60 * 1000);
    const body = await readBody(req);
    const job = await getJob(Number(jobDeleteMatch[1]));
    if (!job) throw new ApiError(404, 'Nie znaleziono zlecenia.');
    requireManageCode(job, body.manage_code);
    await db.run('DELETE FROM offers WHERE job_id = ?', [job.id]);
    await db.run('DELETE FROM jobs WHERE id = ?', [job.id]);
    return sendJson(res, 200, { ok: true, deleted: true });
  }

  // ----- Fachowcy: lista i dodawanie usług -----
  if (req.method === 'GET' && url.pathname === '/api/services') {
    const q = url.searchParams;
    const where = [];
    const params = [];
    if (q.get('category')) { where.push('s.category = ?'); params.push(q.get('category')); }
    if (q.get('town')) { where.push('LOWER(s.town) LIKE LOWER(?)'); params.push('%' + q.get('town') + '%'); }
    if (q.get('region')) { where.push('s.region = ?'); params.push(q.get('region')); }
    const rows = await db.all(`
      SELECT s.*,
        (SELECT AVG(r.rating) FROM reviews r WHERE r.service_id = s.id) AS rating_avg,
        (SELECT COUNT(*) FROM reviews r WHERE r.service_id = s.id) AS reviews_count
      FROM services s ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY s.id DESC LIMIT 200`, params);
    return sendJson(res, 200, { services: rows.map(publicService) });
  }
  if (req.method === 'POST' && url.pathname === '/api/services') {
    rateLimit(ip, 'create', 10, 10 * 60 * 1000);
    const body = await readBody(req, 1536 * 1024);
    checkHoneypot(body);
    reqAcceptTerms(body);
    const name = reqString(body, 'name', 'Imię / nazwa firmy', 2, 80);
    const category = reqCategory(body);
    const description = reqString(body, 'description', 'Opis usług', 10, 1000);
    const town = reqString(body, 'town', 'Miejscowość', 2, 60);
    const region = optRegion(body);
    const rangeKm = optInt(body, 'range_km', 'Zasięg dojazdu (km)', 1, 200) ?? 30;
    const availableFrom = body.available_from
      ? reqDate(body, 'available_from', 'Wolny termin', { allowPast: true }) : null;
    const phone = reqPhone(body);
    const photos = optPhotos(body);
    const code = generateManageCode();
    const salt = crypto.randomBytes(8).toString('hex');
    const serviceId = await db.insert(`
      INSERT INTO services (name, category, description, town, region, photos, range_km, available_from, phone, manage_salt, manage_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, category, description, town, region, photos, rangeKm, availableFrom, phone, salt, hashCode(code, salt)]);
    const row = await db.get('SELECT * FROM services WHERE id = ?', [serviceId]);
    return sendJson(res, 201, { service: publicService(row), manage_code: code });
  }
  const svcReveal = url.pathname.match(/^\/api\/services\/(\d+)\/reveal-phone$/);
  if (req.method === 'POST' && svcReveal) {
    rateLimit(ip, 'reveal', 30, 60 * 60 * 1000);
    await readBody(req);
    const row = await db.get('SELECT * FROM services WHERE id = ?', [Number(svcReveal[1])]);
    if (!row) throw new ApiError(404, 'Nie znaleziono usługi.');
    return sendJson(res, 200, { phone: row.phone });
  }
  // ----- Opinie o fachowcu -----
  const svcReviews = url.pathname.match(/^\/api\/services\/(\d+)\/reviews$/);
  if (req.method === 'GET' && svcReviews) {
    const svc = await db.get('SELECT id FROM services WHERE id = ?', [Number(svcReviews[1])]);
    if (!svc) throw new ApiError(404, 'Nie znaleziono usługi.');
    const rows = await db.all(
      'SELECT * FROM reviews WHERE service_id = ? ORDER BY id DESC LIMIT 100', [svc.id]);
    return sendJson(res, 200, { reviews: rows.map(publicReview) });
  }
  if (req.method === 'POST' && svcReviews) {
    rateLimit(ip, 'review', 10, 10 * 60 * 1000);
    const body = await readBody(req);
    checkHoneypot(body);
    const svc = await db.get('SELECT id FROM services WHERE id = ?', [Number(svcReviews[1])]);
    if (!svc) throw new ApiError(404, 'Nie znaleziono usługi.');
    const { authorName, rating, comment } = reqReview(body);
    const reviewId = await db.insert(
      'INSERT INTO reviews (service_id, author_name, rating, comment) VALUES (?, ?, ?, ?)',
      [svc.id, authorName, rating, comment]);
    const row = await db.get('SELECT * FROM reviews WHERE id = ?', [reviewId]);
    return sendJson(res, 201, { review: publicReview(row) });
  }
  const svcDelete = url.pathname.match(/^\/api\/services\/(\d+)(?:\/delete)?$/);
  if ((req.method === 'POST' && url.pathname.endsWith('/delete') && svcDelete)
      || (req.method === 'DELETE' && svcDelete)) {
    rateLimit(ip, 'manage', 30, 10 * 60 * 1000);
    const body = await readBody(req);
    const row = await db.get('SELECT * FROM services WHERE id = ?', [Number(svcDelete[1])]);
    if (!row) throw new ApiError(404, 'Nie znaleziono usługi.');
    requireManageCode(row, body.manage_code);
    await db.run('DELETE FROM reviews WHERE service_id = ?', [row.id]);
    await db.run('DELETE FROM services WHERE id = ?', [row.id]);
    return sendJson(res, 200, { ok: true, deleted: true });
  }

  throw new ApiError(404, 'Nie znaleziono zasobu.');
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else if (req.method === 'GET') serveStatic(req, res, url.pathname);
    else throw new ApiError(405, 'Metoda niedozwolona.');
  } catch (err) {
    if (err instanceof ApiError) sendJson(res, err.status, { error: err.message });
    else { console.error(err); sendJson(res, 500, { error: 'Błąd serwera. Spróbuj ponownie.' }); }
  }
});

async function main() {
  try {
    db = await createDatabase({ databaseUrl: DATABASE_URL, databasePath: DB_PATH });
  } catch (err) {
    // Bez wypisywania DATABASE_URL (zawiera hasło).
    console.error('Nie udało się połączyć z bazą danych:', err.message);
    if (DATABASE_URL) {
      console.error('Sprawdź zmienną DATABASE_URL (connection string z Neona, z ?sslmode=require na końcu).');
    }
    process.exit(1);
  }
  server.listen(PORT, HOST, () => {
    const baza = db.kind === 'postgres' ? 'Postgres (DATABASE_URL)' : `SQLite (${DB_PATH})`;
    console.log(`Oferty pracy i usługi: http://${HOST}:${PORT} (baza: ${baza})`);
  });
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(async () => {
      try { if (db) await db.close(); } finally { process.exit(0); }
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}

main();
