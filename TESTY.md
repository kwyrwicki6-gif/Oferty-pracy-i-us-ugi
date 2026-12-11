# Wyniki testów — 11 grudnia 2026 (po przeróbce na Render + Neon)

Aplikacja działa teraz w dwóch trybach bazy: `DATABASE_URL` ustawione →
Postgres (Neon), brak → lokalny SQLite. Oba tryby przetestowano tym samym
zestawem testów przepływów przez HTTP. Dane w testach są wyraźnie oznaczone
jako testowe i nie trafiają do bazy produkcyjnej.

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
- Obrazu **Dockera** nie zbudowano (brak Dockera w środowisku
  deweloperskim); `Dockerfile` zaktualizowano o instalację zależności
  (`npm ci --omit=dev`) i plik `db.js`, ale pierwsze uruchomienie na VPS
  warto wykonać zgodnie z README i sprawdzić `docker compose logs`.
