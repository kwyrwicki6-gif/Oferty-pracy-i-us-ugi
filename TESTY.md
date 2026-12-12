# Wyniki testów — 12 grudnia 2026 (po dodaniu kasowania ogłoszeń)

Aplikacja działa w czterech wariantach: Node z `DATABASE_URL` → Postgres
(Neon), Node bez `DATABASE_URL` → lokalny SQLite, Cloudflare Workers
(`worker.mjs`) → Neon przez sterownik HTTP oraz Netlify Functions
(`netlify/functions/api.mjs`, reużywa handlera z `worker.mjs`) → Neon
przez sterownik HTTP. Wszystkie przetestowano lokalnie. Dane w testach
są wyraźnie oznaczone jako testowe i nie trafiają do bazy produkcyjnej.
Wersja Netlify powstała, bo Render wymaga karty płatniczej do
weryfikacji nawet na planie free, a Cloudflare blokuje logowanie
weryfikacją antybotową; Netlify free karty nie wymaga.

## 1. Tryb SQLite (lokalnie): `npm test`

Wynik: **8/8 testów jednostkowych + 28/28 testów smoke**.

Testy jednostkowe warstwy bazy (`test/db-unit.mjs`):

- ✓ placeholdery `?` zamieniane na `$1, $2, …` dla Postgresa
- ✓ zapytanie bez placeholderów bez zmian
- ✓ schemat Postgres: identity + 3× `CREATE TABLE IF NOT EXISTS`
- ✓ schemat SQLite: AUTOINCREMENT + 3 tabele
- ✓ nieprawidłowy `DATABASE_URL` odrzucony bez ujawnienia wartości (×2)
- ✓ schemat Postgres: migracja kolumn kodu usług (`ADD COLUMN IF NOT EXISTS`)
- ✓ migracja istniejącej bazy SQLite dokłada kolumny kodu, stare ogłoszenie ma NULL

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
- ✓ dodanie usługi zwraca 201 i kod zarządzania
- ✓ lista fachowców zawiera usługę z zamaskowanym telefonem
- ✓ pokaż telefon fachowca działa
- ✓ kasowanie usługi złym kodem odrzucone (403), dobrym działa, znika z listy
- ✓ kasowanie zlecenia złym kodem odrzucone (403), dobrym działa (DELETE), potem 404

## 2. Tryb Postgres: `npm run test:postgres`

Bez konta i bez serwera Postgres: **PGlite** (prawdziwy Postgres
skompilowany do WebAssembly) wystawiony przez `pglite-socket` jako serwer
TCP, do którego aplikacja łączy się normalnym sterownikiem `pg` — dokładnie
tym samym kodem co przy Neonie (`DATABASE_URL` wskazuje lokalny adres).

Wynik: **28/28** — ten sam zestaw co wyżej, z `health zgłasza bazę: postgres`.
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

Wynik: **32/32**:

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
- ✓ dodanie usługi fachowca 201 + kod zarządzania, lista z zamaskowanym telefonem, pokaż telefon
- ✓ kasowanie usługi i zlecenia: zły kod 403, dobry działa, ogłoszenie znika
- ✓ starej usługi bez kodu nie da się usunąć (403 + komunikat o administratorze)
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
  8/8 + 28/28, a `npm run test:postgres` nadal 28/28.

## 4. Wersja Netlify Functions: `npm run test:netlify`

Handler z `netlify/functions/api.mjs` wywoływany bezpośrednio w Node
(bez `netlify dev`), zapytania SQL trafiają do prawdziwego Postgresa
w pamięci (**PGlite** — ten sam silnik co w `test:worker`), bo funkcja
reużywa handlera `createApp` z `worker.mjs`. Składnia funkcji zgodna
z aktualną dokumentacją Netlify (default export `(Request, context)
=> Response`, katalog `netlify/functions/`, `Netlify.env.get()`).

Wynik: **32/32**:

- ✓ normalizacja ścieżki `/.netlify/functions/api/jobs` → `/api/jobs`
  (po przekierowaniu z `netlify.toml`), IP z `context.ip` trafia do
  `x-forwarded-for` na potrzeby rate limitu
- ✓ `netlify.toml`: publish `public`, katalog funkcji, przekierowanie
  `/api/*` do funkcji, nagłówki bezpieczeństwa, `NODE_VERSION=24`,
  brak connection stringa w pliku
- ✓ brak `DATABASE_URL` w handlerze produkcyjnym zwraca 500
  z komunikatem po polsku
- ✓ health zgłasza bazę postgres, meta zawiera kategorie i miejscowości
- ✓ lista zleceń działa też przez ścieżkę `/.netlify/functions/api/jobs`
- ✓ dodanie zlecenia 201 + kod zarządzania, telefon zamaskowany,
  odliczanie dni = 9
- ✓ walidacja (400) i honeypot (400)
- ✓ lista z filtrem kategorii, szczegóły, pokaż telefon klienta
- ✓ złożenie oferty 201, wybór złym kodem 403, dobrym kodem działa
- ✓ zamknięcie zlecenia kodem działa
- ✓ dodanie usługi fachowca 201 + kod zarządzania, pokaż telefon fachowca
- ✓ kasowanie usługi i zlecenia: zły kod 403, dobry działa, ogłoszenie znika
- ✓ starej usługi bez kodu nie da się usunąć (403 + komunikat o administratorze)
- ✓ rate limit reveal telefonu zwraca 429 po przekroczeniu limitu 30/h na IP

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
- **Netlify na prawdziwym koncie**: import repozytorium GitHub
  (Add new site → Import an existing project), odczyt `netlify.toml`
  (publish `public`, build `npm ci --omit=dev`, przekierowanie
  `/api/*` do funkcji, nagłówki, Node 24), ustawienie zmiennej
  `DATABASE_URL` z zakresem Functions w panelu, adres `*.netlify.app`,
  pula 300 kredytów miesięcznie oraz połączenie sterownika HTTP
  `@neondatabase/serverless` z prawdziwym Neonem z funkcji Netlify
  (SSL, pooler, budzenie uśpionej bazy, limit 60 s na zapytanie).
  Lokalnie zweryfikowano handler, normalizację ścieżki i zawartość
  `netlify.toml`; resztę potwierdzi pierwsze wdrożenie. Rate limit
  w funkcji Netlify jest per instancja (przybliżony), co jest opisane
  w README.
- Obrazu **Dockera** nie zbudowano (brak Dockera w środowisku
  deweloperskim); `Dockerfile` zaktualizowano o instalację zależności
  (`npm ci --omit=dev`) i plik `db.js`, ale pierwsze uruchomienie na VPS
  warto wykonać zgodnie z README i sprawdzić `docker compose logs`.
