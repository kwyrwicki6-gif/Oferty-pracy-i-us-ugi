# Wyniki testów — 12 grudnia 2026 (po dodaniu wersji Cloudflare Workers)

Aplikacja działa w trzech wariantach: Node z `DATABASE_URL` → Postgres
(Neon), Node bez `DATABASE_URL` → lokalny SQLite oraz Cloudflare Workers
(`worker.mjs`) → Neon przez sterownik HTTP. Wszystkie przetestowano
lokalnie. Dane w testach są wyraźnie oznaczone jako testowe i nie trafiają
do bazy produkcyjnej. Wersja Workers powstała, bo Render wymaga karty
płatniczej do weryfikacji nawet na planie free, a Cloudflare Workers
free karty nie wymaga.

## 1. Tryb SQLite (lokalnie): `npm test`

Wynik: **6/6 testów jednostkowych + 22/22 testów smoke**.

Testy jednostkowe warstwy bazy (`test/db-unit.mjs`):

- ✓ placeholdery `?` zamieniane na `$1, $2, …` dla Postgresa
- ✓ zapytanie bez placeholderów bez zmian
- ✓ schemat Postgres: identity + 3× `CREATE TABLE IF NOT EXISTS`
- ✓ schemat SQLite: AUTOINCREMENT + 3 tabele
- ✓ nieprawidłowy `DATABASE_URL` odrzucony bez ujawnienia wartości (×2)

Testy smoke (`test/smoke.mjs`, serwer na wolnym porcie, tymczasowa baza):

- ✓ strona główna zwraca HTML
- ✓ health zgłasza bazę: sqlite
- ✓ meta zawiera kategorie i miejscowości
- ✓ dodanie zlecenia zwraca 201 i kod zarządzania
- ✓ telefon w odpowiedzi jest zamaskowany
- ✓ odliczanie dni do terminu = 9
- ✓ nieprawidłowe zlecenie odrzucone (400)
- ✓ honeypot odrzuca bota (400)
- ✓ lista z filtrem kategorii zawiera zlecenie
- ✓ wyszukiwanie ignoruje wielkość liter
- ✓ filtr innej kategorii nie zwraca zlecenia
- ✓ szczegóły bez ofert na start
- ✓ pokaż telefon zwraca pełny numer
- ✓ złożenie oferty zwraca 201
- ✓ wybór oferty złym kodem odrzucony (403)
- ✓ wybór oferty dobrym kodem działa
- ✓ zlecenie w realizacji, oferta oznaczona jako wybrana
- ✓ oferta do zlecenia w realizacji odrzucona (409)
- ✓ zamknięcie zlecenia kodem działa
- ✓ dodanie usługi zwraca 201
- ✓ lista fachowców zawiera usługę z zamaskowanym telefonem
- ✓ pokaż telefon fachowca działa

## 2. Tryb Postgres: `npm run test:postgres`

Bez konta i bez serwera Postgres: **PGlite** (prawdziwy Postgres
skompilowany do WebAssembly) wystawiony przez `pglite-socket` jako serwer
TCP, do którego aplikacja łączy się normalnym sterownikiem `pg` — dokładnie
tym samym kodem co przy Neonie (`DATABASE_URL` wskazuje lokalny adres).

Wynik: **22/22** — ten sam zestaw co wyżej, z `health zgłasza bazę: postgres`.
Potwierdza to m.in.: automatyczne utworzenie schematu w Postgresie
(`CREATE TABLE IF NOT EXISTS`, klucze identity), `RETURNING id` przy
wstawianiu, placeholdery `$1…`, wyszukiwanie `LOWER(...) LIKE`, konwersję
`COUNT(*)` (Postgres zwraca string) na liczbę w API.

Dodatkowo ręcznie zweryfikowano na PGlite:

- **Trwałość po restarcie aplikacji**: zlecenie dodane, serwer zatrzymany
  (SIGTERM) i uruchomiony ponownie na tej samej bazie — zlecenie nadal
  na liście, `offers_count` jako liczba.
- **Parametr `channel_binding=require`** (występuje w connection stringach
  z Neona) nie przeszkadza sterownikowi `pg`.
- **Zły `DATABASE_URL`** (nieistniejący host, `sslmode=require`): aplikacja
  kończy się kodem 1 z czytelnym komunikatem, **bez wypisania hasła**
  ani całego connection stringa do logów. W logach pojawia się tylko
  ostrzeżenie sterownika o trybie SSL — nieszkodliwe.
- **Symulacja builda Rendera** w czystej kopii projektu:
  `npm ci --omit=dev` instaluje tylko zależności produkcyjne (`pg`),
  aplikacja wstaje i odpowiada na `/api/health` oraz `/api/jobs`.

## 3. Wersja Cloudflare Workers: `npm run test:worker`

Handler z `worker.mjs` wywoływany bezpośrednio w Node (bez `wrangler dev`),
zapytania SQL trafiają do prawdziwego Postgresa w pamięci (**PGlite** —
ten sam silnik co w `test:postgres`), pliki statyczne zastępuje mock
bindingu `ASSETS`. Sprawdzana jest więc prawdziwa składnia Postgresa,
a nie zachowanie mocka bazy.

Wynik: **25/25**:

- ✓ strona główna z assets zwraca HTML, nieznana ścieżka oddaje stronę główną (SPA)
- ✓ health zgłasza bazę postgres, meta zawiera kategorie i miejscowości
- ✓ brak secretu `DATABASE_URL` zwraca 500 z komunikatem po polsku
- ✓ dodanie zlecenia 201 + kod zarządzania, telefon zamaskowany, odliczanie dni = 9
- ✓ walidacja (400) i honeypot (400)
- ✓ lista z filtrami kategorii i wyszukiwania (ignoruje wielkość liter)
- ✓ szczegóły, pokaż telefon klienta
- ✓ złożenie oferty 201, wybór złym kodem 403, dobrym kodem działa
  (hash kodu liczony Web Crypto — zgodny format z `server.js`)
- ✓ oferta do zlecenia w realizacji odrzucona (409), zamknięcie kodem działa
- ✓ dodanie usługi fachowca, lista z zamaskowanym telefonem, pokaż telefon
- ✓ rate limit reveal telefonu zwraca 429 po przekroczeniu limitu 30/h na IP

Dodatkowo zweryfikowano narzędziami Cloudflare, bez konta i bez publikacji:

- **`npx wrangler deploy --dry-run`** — konfiguracja `wrangler.jsonc`
  poprawna, Worker bundluje się (ok. 222 KiB, gzip ok. 60 KiB), binding
  `ASSETS` rozpoznany, 4 pliki assets z `public/` (w tym `_headers`).
- **`wrangler dev` lokalnie** — strona główna 200 po polsku z nagłówkami
  bezpieczeństwa z `public/_headers`, nieznana ścieżka 200 (SPA),
  `/api/meta` 200 z kategoriami i miejscowościami; przy niedostępnej bazie
  `/api/health` zwraca 500 z komunikatem „Błąd serwera. Spróbuj ponownie.”
  po polsku, bez wypisywania connection stringa.
- **Brak regresji**: po dodaniu wersji Workers `npm test` nadal
  6/6 + 22/22, a `npm run test:postgres` nadal 22/22.

## Czego NIE zweryfikowano (wymaga pierwszego prawdziwego wdrożenia)

- Połączenie z prawdziwym **Neonem**: SSL (`sslmode=require`), pooler
  (`-pooler` w adresie), usypianie compute po ~5 min i budzenie przy
  zapytaniu, limity darmowego planu. Kod używa standardowego `pg`
  i 30-sekundowego limitu czasu połączenia na obudzenie bazy, ale
  potwierdzi to dopiero wdrożenie na koncie użytkownika.
- Sam **Render**: odczyt `render.yaml` jako Blueprint, plan free
  w regionie Frankfurt, health check `/api/health`, usypianie usługi
  po 15 min i czas budzenia (~minuta wg dokumentacji/researchu).
  `render.yaml` zwalidowano jako poprawny YAML o oczekiwanej strukturze.
  Przy zakładaniu konta Render zażądał karty płatniczej do weryfikacji —
  dlatego zalecaną drogą jest Cloudflare Workers.
- **Cloudflare Workers na prawdziwym koncie**: połączenie repozytorium
  GitHub przez Workers Builds (build `npm ci`, deploy `npx wrangler deploy`,
  root directory `/`), ustawienie secretu `DATABASE_URL` w panelu,
  adres `*.workers.dev`, limit 100 tys. zapytań dziennie oraz połączenie
  sterownika HTTP `@neondatabase/serverless` z prawdziwym Neonem
  (SSL, pooler, budzenie uśpionej bazy). Lokalnie zweryfikowano handler,
  bundlowanie (`--dry-run`) i `wrangler dev`; resztę potwierdzi pierwsze
  wdrożenie. Rate limit w Workers jest per isolate (przybliżony), co jest
  opisane w README.
- Obrazu **Dockera** nie zbudowano (brak Dockera w środowisku
  deweloperskim); `Dockerfile` zaktualizowano o instalację zależności
  (`npm ci --omit=dev`) i plik `db.js`, ale pierwsze uruchomienie na VPS
  warto wykonać zgodnie z README i sprawdzić `docker compose logs`.
