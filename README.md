# Oferty pracy i usługi — Szczecinek i okolice

Publiczna aplikacja webowa (mobile-first, po polsku): klienci dodają zlecenia
z terminem (łazienka, kuchnia, pokój, garaż, dach, hydraulika, elektryka,
glazura/panele, mechanika), fachowcy składają oferty z ceną i terminem startu,
klient wybiera ofertę kodem zarządzania. Obszar: Szczecinek i okolice do 30 km.

**Start publiczny kosztuje 0 zł i nie wymaga karty płatniczej** — patrz
sekcja [Darmowy start: Render + Neon](#darmowy-start-render--neon-0-zł-bez-karty)
poniżej. Wersja na własnym serwerze (VPS) jest opisana na końcu jako opcja
na później, gdy aplikacja urośnie.

## Co potrafi MVP

- Lista zleceń: kategoria, miejscowość, budżet, termin z odliczaniem dni
  i kolorem pilności, sortowanie (najbliższy termin / najnowsze / budżet),
  filtrowanie (szukaj, kategoria, miejscowość), ukrywanie ogłoszeń po terminie.
- Dodawanie zlecenia: tytuł, kategoria, opis, miejscowość, budżet od–do,
  termin, imię i telefon. Telefon jest zamaskowany; pełny numer pokazuje się
  dopiero po kliknięciu „Pokaż telefon” (z limitem zapytań).
- Oferty fachowców: imię/firma, telefon (też zamaskowany), cena, termin
  rozpoczęcia, wiadomość.
- Wybór oferty przez właściciela prostym **kodem zarządzania** (np. `AB3D-EF5G`)
  generowanym przy dodaniu zlecenia — bez kont na start. W bazie zapisany jest
  tylko hash kodu. Statusy: otwarte / w realizacji / zamknięte.
- Zakładka **Fachowcy**: dodawanie i lista usług wykonawców z zasięgiem
  dojazdu i wolnym terminem.
- Walidacja formularzy (też po stronie serwera), honeypot antyspamowy,
  rate limit per IP, nagłówki bezpieczeństwa, limit rozmiaru żądań.
  Brak sekretów w kodzie — konfiguracja tylko ze zmiennych środowiskowych.
- Baza startuje **pusta** (żadnych przykładowych ogłoszeń). Tabele tworzą się
  same przy pierwszym uruchomieniu — nic nie trzeba zakładać ręcznie.

## Darmowy start: Render + Neon (0 zł, bez karty)

Aplikacja składa się z dwóch darmowych części:

| Część | Gdzie | Za co odpowiada |
|---|---|---|
| Sama aplikacja (strona) | **Render**, darmowy plan | Daje publiczny adres `*.onrender.com`, HTTPS w cenie |
| Baza danych (ogłoszenia, oferty) | **Neon**, darmowy Postgres | Trzyma dane na stałe — nie znikają przy restartach |

> **Ważne:** nie używaj darmowej bazy Postgres od Rendera — wygasa po 30 dniach
> i dane przepadają. Dlatego baza jest w Neonie, a Render tylko uruchamia stronę.

### Ograniczenia darmowej wersji (uczciwie, zanim zaczniesz)

- **Strona usypia po 15 minutach bez odwiedzin.** Pierwsza osoba po przerwie
  poczeka około minuty, aż się obudzi (zobaczy ekran ładowania Rendera).
  Kolejne wejścia działają normalnie. To główna cena darmowego planu.
- Baza w Neonie też usypia (po ok. 5 minutach), ale budzi się sama przy
  pierwszym zapytaniu i **dane nie znikają**.
- Limit Rendera to 750 godzin pracy miesięcznie — dla jednej aplikacji
  wystarcza na cały miesiąc.
- Limit Neona to ok. 1 GB danych — na ogłoszenia tekstowe to bardzo dużo
  (dziesiątki tysięcy ogłoszeń).
- Adres strony to `https://oferty-pracy-i-uslugi.onrender.com`
  (jeśli nazwa będzie zajęta, Render doda dopisek). Własna domena,
  np. `oferty-szczecinek.pl`, to osobny zakup na później — na start nie trzeba.
- Nie ma kopii zapasowych „jednym kliknięciem” ani gwarancji dostępności.
  Na start i do zebrania pierwszych użytkowników to wystarczy.

### Krok 0: konto GitHub i wgranie kodu

Render pobiera kod aplikacji z GitHuba, więc najpierw trzeba go tam umieścić.

1. Załóż darmowe konto na [github.com](https://github.com) (jeśli nie masz).
2. Utwórz nowe repozytorium, np. o nazwie `oferty-pracy-i-uslugi`
   (przycisk **New repository**). Może być publiczne albo prywatne —
   w kodzie nie ma żadnych haseł.
3. Wgraj do repozytorium **zawartość tego folderu** (pliki `server.js`,
   `db.js`, `package.json`, `package-lock.json`, `render.yaml`, folder
   `public/` itd.). Najprościej przez stronę GitHuba: w pustym repozytorium
   kliknij **uploading an existing file** i przeciągnij pliki.
   **Ważne:** plik `render.yaml` musi leżeć w głównym katalogu repozytorium,
   a nie w podfolderze — inaczej Render go nie znajdzie.
   Nie wgrywaj folderów `node_modules/` i `data/` (nie są potrzebne).

### Krok 1: darmowa baza w Neonie (ok. 5 minut)

1. Wejdź na [neon.tech](https://neon.tech) i załóż konto (**Sign up**) —
   najwygodniej tym samym kontem GitHub. Karta płatnicza nie jest potrzebna.
2. Utwórz nowy projekt (**New Project** / **Create project**):
   - nazwa: np. `oferty-pracy-i-uslugi`,
   - region: **Europe (Frankfurt)** `eu-central-1` — najbliżej Polski
     i tego samego regionu używa aplikacja na Renderze,
   - wersja Postgresa: zostaw domyślną.
3. Po utworzeniu projektu Neon pokaże **connection string** — długi adres
   zaczynający się od `postgresql://`, z hasłem w środku i `?sslmode=require`
   na końcu. Jeśli go nie widać, znajdziesz go pod przyciskiem **Connect**
   w panelu projektu. Wybierz połączenie **pooled** (adres zawiera `-pooler`),
   jeśli jest taki wybór.
4. Skopiuj cały connection string i trzymaj go pod ręką do następnego kroku.
   **To jest hasło do Twojej bazy** — nie wysyłaj go nikomu, nie wklejaj
   do kodu ani na GitHuba. Jedynym miejscem, gdzie go wkleisz, jest panel Rendera.

### Krok 2: darmowa strona na Renderze (ok. 5 minut + budowanie)

1. Wejdź na [render.com](https://render.com) i załóż konto (**Get Started**),
   najlepiej przez GitHub (**Sign up with GitHub**) — tym samym kontem co
   w kroku 0. Karta płatnicza nie jest potrzebna na darmowy plan.
2. Zezwól Renderowi na dostęp do repozytorium z aplikacją, gdy o to poprosi.
3. W panelu Rendera kliknij **New +** → **Blueprint**.
4. Wybierz repozytorium `oferty-pracy-i-uslugi`. Render sam odczyta plik
   `render.yaml` z tego projektu (darmowy plan, region Frankfurt, komendy
   budowania i startu są już ustawione).
5. Render zapyta o zmienną **`DATABASE_URL`** — wklej connection string
   skopiowany z Neona w kroku 1.
6. Kliknij **Apply** / **Deploy**. Pierwsze budowanie trwa kilka minut.
7. Gdy status zmieni się na **Live**, Render pokaże publiczny adres strony,
   np. `https://oferty-pracy-i-uslugi.onrender.com`. To jest link, który
   możesz wysyłać ludziom. Pierwsze otwarcie może potrwać około minuty
   (budzenie darmowej usługi).

#### Gdyby Blueprint nie zadziałał — ustawienia ręczne

**New +** → **Web Service** → wybierz repozytorium i wpisz:

| Pole | Wartość |
|---|---|
| Name | `oferty-pracy-i-uslugi` |
| Region | Frankfurt |
| Branch | `main` |
| Runtime | Node |
| Build Command | `npm ci --omit=dev` |
| Start Command | `node server.js` |
| Instance Type | **Free** |

Potem w sekcji **Environment Variables** dodaj `DATABASE_URL` (connection
string z Neona) oraz `NODE_VERSION` = `24`, a w ustawieniach usługi
(**Settings**) ustaw **Health Check Path** na `/api/health`. Kliknij
**Create Web Service**.

### Krok 3: sprawdzenie, czy działa

1. Otwórz adres strony — powinna pokazać się pusta tablica zleceń.
2. Otwórz adres `https://TWOJA-NAZWA.onrender.com/api/health` — powinno
   pokazać `{"ok":true,"database":"postgres"}`. Słowo `postgres` oznacza,
   że aplikacja korzysta z bazy w Neonie i dane są bezpieczne.
   Gdyby pisało `sqlite`, znaczy to, że brakuje zmiennej `DATABASE_URL`
   na Renderze — bez niej dane zniknęłyby przy restarcie.
3. Dodaj jedno testowe zlecenie i odśwież stronę po kilku minutach —
   ogłoszenie ma nadal być na liście. Pamiętaj, że testowe ogłoszenie
   zostanie widoczne dla wszystkich, więc oznacz je wyraźnie jako TEST
   i ustaw krótki termin (po terminie samo zniknie z listy).

### Aktualizacje aplikacji

Wystarczy wgrać zmienione pliki na GitHuba (commit na gałąź `main`) —
Render sam przebuduje i zaktualizuje stronę. Dane w Neonie zostają nietknięte.

### Typowe problemy

- **Strona otwiera się około minuty** — to budzenie darmowej usługi po
  15 minutach bez ruchu. Normalne na darmowym planie.
- **Deploy kończy się błędem** — otwórz **Logs** usługi na Renderze.
  Najczęstsza przyczyna to niepełny `DATABASE_URL`: sprawdź, czy wkleiłeś
  cały connection string z Neona, razem z `?sslmode=require` na końcu,
  bez spacji i cudzysłowów.
- **W logach jest ostrzeżenie o SSL** (`SECURITY WARNING: The SSL modes…`) —
  to tylko informacja sterownika bazy, połączenie działa poprawnie.
- **Ogłoszenia znikają** — sprawdź `/api/health`: musi być `postgres`.
  `sqlite` oznacza brak `DATABASE_URL` na Renderze (patrz krok 3).
- **Nazwa `oferty-pracy-i-uslugi.onrender.com` zajęta** — Render doda dopisek
  do adresu albo zmień `name` w `render.yaml` na inną nazwę i wgraj ponownie.

### Kiedy warto przejść na płatną wersję

Gdy zaczną przychodzić prawdziwi klienci i minuta budzenia zacznie ich
odstraszać, albo gdy zechcesz własną domenę. Najprostszy krok to płatny plan
Rendera (bez usypiania) przy tej samej darmowej bazie Neona — bez zmiany kodu.
Później można przenieść wszystko na własny serwer (VPS), opisany na końcu.

## Uruchomienie lokalnie (na własnym komputerze)

Wymagany Node.js ≥ 22.5 (zalecany 24 LTS). Lokalnie aplikacja używa pliku
SQLite i nie potrzebuje żadnej konfiguracji:

```bash
cd oferty-pracy-i-uslugi-app
npm install   # jednorazowo: sterownik pg + narzędzia testowe
npm start
# Otwórz http://localhost:3000
```

Zmienne środowiskowe (patrz `.env.example`):

| Zmienna | Domyślnie | Opis |
|---|---|---|
| `DATABASE_URL` | — | Connection string Postgresa (Neon). Ustawione = Postgres, brak = SQLite |
| `DATABASE_PATH` | `./data/app.db` | Plik bazy SQLite (tylko tryb bez `DATABASE_URL`) |
| `PORT` | `3000` | Port aplikacji (Render ustawia go sam) |
| `HOST` | `0.0.0.0` | Adres nasłuchu |
| `DOMAIN` | — | Domena dla Caddy w docker-compose (tylko VPS) |

Testy kluczowych przepływów:

```bash
npm test              # testy jednostkowe + smoke na SQLite (wynik w TESTY.md)
npm run test:postgres # ten sam smoke na prawdziwym Postgresie (PGlite, bez konta)
```

## Jak działa wybór bazy (dla ciekawych)

Cała logika jest w `db.js`, zapytania w `server.js` pisane są raz:

- **`DATABASE_URL` ustawione → Postgres** przez sterownik `pg`.
  Wybrany świadomie zamiast neonowego sterownika HTTP: `pg` to standard,
  działa z każdym Postgresem (nie tylko Neonem), trzyma pulę połączeń,
  a aplikacja i tak jest długodziałającym serwerem na Renderze, nie funkcją
  serverless. Usypianie Neona obsługuje samo połączenie (limit czasu
  połączenia ustawiony na 30 s, żeby baza zdążyła się obudzić).
- **Brak `DATABASE_URL` → SQLite** (wbudowane `node:sqlite`) — zero
  konfiguracji lokalnie i na VPS z trwałym wolumenem.
- Schemat (3 tabele + indeksy) tworzy się automatycznie przy starcie
  w obu trybach (`CREATE TABLE IF NOT EXISTS`).
- `DATABASE_URL` zawiera hasło, dlatego nigdy nie trafia do logów ani kodu —
  tylko do zmiennych środowiskowych w panelu Rendera.

Frontend: czysty HTML/CSS/JS (`public/`), bez frameworka i builda.

## Opcja na później: własny serwer (VPS + Docker + Caddy)

Gdy aplikacja urośnie i będzie na nią budżet: mały VPS w Europie
(np. Hetzner Cloud, najmniejszy plan — orientacyjnie ok. 4–6 €/mies. + VAT,
ceny sprawdź przed zakupem) + domena (np. `.pl`, orientacyjnie 50–100 zł/rok).
Caddy automatycznie wystawia certyfikat HTTPS (Let's Encrypt) za darmo.
Na VPS aplikacja może dalej korzystać z bazy w Neonie (wystarczy ustawić
`DATABASE_URL`) albo z lokalnego pliku SQLite na trwałym wolumenie.

Potrzebne konta: **dostawca VPS** (np. Hetzner) i **rejestrator domeny**.
Karta płatnicza do obu.

Krok po kroku:

1. Kup domenę, np. `oferty-szczecinek.pl` (nazwa do decyzji właściciela).
2. Załóż konto u dostawcy VPS i utwórz serwer z Ubuntu 24.04 (najmniejszy plan
   wystarczy). Zapisz adres IP serwera.
3. U rejestratora domeny ustaw rekord DNS **A**: `@` → IP serwera
   (i opcjonalnie `www` → IP serwera). Propagacja może potrwać do kilku godzin,
   zwykle minuty.
4. Zaloguj się na serwer przez SSH i zainstaluj Dockera:
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```
5. Wgraj kod aplikacji na serwer, np.:
   ```bash
   git clone <adres-repozytorium> app && cd app
   # albo: scp -r oferty-pracy-i-uslugi-app root@IP_SERWERA:/opt/app
   ```
6. Utwórz plik `.env` obok `docker-compose.yml`:
   ```bash
   echo "DOMAIN=oferty-szczecinek.pl" > .env
   ```
7. Uruchom:
   ```bash
   docker compose up -d --build
   docker compose logs -f   # sprawdź, czy app i caddy wstają bez błędów
   ```
8. Otwórz `https://oferty-szczecinek.pl` — aplikacja działa publicznie,
   baza SQLite zapisuje się w wolumenie `app-data` i przetrwa restarty
   (albo ustaw `DATABASE_URL`, żeby dalej używać Neona).

Aktualizacja po zmianie kodu: `git pull && docker compose up -d --build`.
Baza w wolumenie zostaje nietknięta.

Kopia zapasowa bazy SQLite:

```bash
docker compose stop app
docker compose exec app sh -c 'cat /data/app.db' > backup-$(date +%F).db
docker compose start app
```

Warto robić to np. raz w tygodniu i trzymać kopię poza serwerem.
Przy bazie w Neonie kopię robi się z panelu Neona (branch/restore)
albo narzędziem `pg_dump`.

### Szacunkowe koszty wersji VPS

| Pozycja | Koszt orientacyjny |
|---|---|
| VPS (najmniejszy, Europa) | ok. 4–6 €/mies. + VAT |
| Domena .pl | ok. 50–100 zł/rok |
| Certyfikat HTTPS (Let's Encrypt przez Caddy) | 0 zł |
| Baza danych (SQLite albo darmowy Neon) | 0 zł |
| **Razem** | **ok. 25–35 zł/mies. + domena raz w roku** |

Dla porównania darmowy start (Render free + Neon free) to **0 zł**,
z ograniczeniami opisanymi wyżej.

## Ograniczenia MVP i następne kroki

Świadomie poza MVP — do dodania przed lub zaraz po starcie publicznym:

1. **Regulamin i polityka prywatności (RODO)** — aplikacja zbiera imiona
   i numery telefonów; przed publicznym startem potrzebne są dokumenty
   i informacja, kto jest administratorem danych. To decyzja i odpowiedzialność
   właściciela serwisu.
2. **Konta użytkowników** (logowanie telefonem/e-mailem) — zastąpią kod
   zarządzania, dadzą historię zleceń i opinie o fachowcach.
3. **Zdjęcia** do ogłoszeń (wymaga przechowywania plików i moderacji).
4. **Powiadomienia** (SMS/e-mail/push) o nowych zleceniach i ofertach.
5. **Moderacja i zgłaszanie nadużyć** — na start honeypot + rate limit;
   przy większym ruchu przyda się panel administratora i captcha.
6. **Monetyzacja** — np. darmowe pierwsze kontakty, potem płatne wyróżnienia;
   płatności wymagają działalności gospodarczej i bramki płatniczej.

## Struktura projektu

```
server.js            # serwer API + statyczne pliki
db.js                # wybór bazy: DATABASE_URL -> Postgres (pg), inaczej SQLite
public/              # interfejs: index.html, styles.css, app.js
render.yaml          # darmowe wdrożenie na Renderze (Blueprint, plan free)
test/smoke.mjs       # testy przepływów przez HTTP (SQLite albo Postgres)
test/postgres.mjs    # smoke na Postgresie przez PGlite (bez konta)
test/db-unit.mjs     # testy jednostkowe warstwy bazy
Dockerfile           # obraz aplikacji (opcja VPS)
docker-compose.yml   # aplikacja + Caddy (HTTPS) na VPS
Caddyfile            # reverse proxy z automatycznym certyfikatem
.env.example         # opis zmiennych środowiskowych
TESTY.md             # wyniki ostatnich testów
data/                # lokalny plik bazy SQLite (nie commitować)
```
