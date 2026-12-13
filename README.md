# Oferty pracy i usługi

Publiczna aplikacja webowa (mobile-first, po polsku): klienci dodają zlecenia
z terminem (łazienka, kuchnia, pokój, garaż, dach, hydraulika, elektryka,
glazura/panele, mechanika), fachowcy składają oferty z ceną i terminem startu,
klient wybiera ofertę kodem zarządzania. Serwis działa na całą Polskę —
ogłoszenia mają województwo, a nad listą zleceń jest klikalna mapka Polski.

**Start publiczny kosztuje 0 zł i nie wymaga karty płatniczej** — patrz
sekcja [Darmowy start: Netlify + Neon](#darmowy-start-netlify--neon-0-zł-bez-karty)
poniżej. Render okazał się wymagać karty do weryfikacji nawet na planie
free, a Cloudflare potrafi blokować logowanie weryfikacją antybotową,
dlatego zalecana droga to Netlify; instrukcje Cloudflare i Rendera
zostały jako alternatywy, a wersja na własnym serwerze (VPS) jest opisana
na końcu jako opcja na później, gdy aplikacja urośnie.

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
- **Kasowanie ogłoszeń kodem zarządzania**: przy dodaniu zlecenia i usługi
  fachowca strona pokazuje raz kod (np. `AB3D-EF5G`) — trzeba go zapisać
  (zrzut ekranu). W bazie jest tylko hash kodu z solą. Zlecenie usuwa się
  przyciskiem „Usuń ogłoszenie” w jego szczegółach (formularz właściciela),
  a usługę przyciskiem „Usuń ogłoszenie” przy ogłoszeniu w zakładce
  Fachowcy; w obu przypadkach trzeba wpisać kod. Kasowanie jest trwałe
  (zlecenie znika razem z ofertami). **Stare ogłoszenia** dodane przed
  wprowadzeniem kodów dla usług nie mają kodu i nie da się ich usunąć
  samodzielnie — takie ogłoszenie trzeba zgłosić administratorowi strony,
  który usunie je bezpośrednio z bazy danych.
- Walidacja formularzy (też po stronie serwera), honeypot antyspamowy,
  rate limit per IP, nagłówki bezpieczeństwa, limit rozmiaru żądań.
  Brak sekretów w kodzie — konfiguracja tylko ze zmiennych środowiskowych.
- Baza startuje **pusta** (żadnych przykładowych ogłoszeń). Tabele tworzą się
  same przy pierwszym uruchomieniu — nic nie trzeba zakładać ręcznie.

## Województwa i mapka Polski

Każde zlecenie i usługa fachowca ma województwo (jedno z 16, lista w
`/api/meta` jako `regions`; formularze wymagają wyboru, API odrzuca
nieprawidłową wartość błędem 400, a ogłoszenia dodane przed tą zmianą mają
puste województwo i działają dalej). Nad listą zleceń jest interaktywna
mapa Polski (SVG wbudowane w stronę, bez bibliotek i bez pobierania danych
z sieci): kliknięcie województwa filtruje zlecenia i fachowców
(`?region=...` w API), ponowne kliknięcie albo przycisk „Cała Polska”
czyści filtr. Obok mapy jest lista województw jako alternatywa na telefon.
Kolumna `region` dokłada się do istniejącej bazy automatycznie przy
starcie (migracja `ADD COLUMN IF NOT EXISTS` / `PRAGMA` dla SQLite).

## Zdjęcia ogłoszeń i opinie o fachowcach

Do zlecenia i usługi fachowca można dodać do 3 zdjęć. Bez zewnętrznego
storage: przeglądarka skaluje zdjęcia canvasem do max 800 px dłuższego boku
i kompresuje JPEG (jakość ok. 0,7), a serwer przechowuje miniatury w bazie
(kolumna `photos`, JSON z data URL base64; walidacja: tylko JPEG, max
400 KB na zdjęcie po dekodowaniu, limit żądania przy tworzeniu ogłoszeń
1,5 MB). Na listach API zwraca tylko pierwsze zdjęcie i `photos_count`
(oszczędność transferu), w szczegółach zlecenia wszystkie zdjęcia — karty
pokazują miniaturę, szczegóły galerię. Zdjęcia usuwają się razem
z ogłoszeniem.

Klienci mogą wystawiać opinie o fachowcach po wykonanej pracy: ocena
1–5 gwiazdek i komentarz do 50 słów (walidacja serwerowa, akceptacja
regulaminu, rate limit). Tabela `reviews` (kasowanie usługi usuwa opinie);
`POST /api/services/:id/reviews` dodaje opinię, `GET` zwraca listę, a lista
usług zawiera `rating_avg` i `reviews_count` — przy fachowcu widać średnią
gwiazdkami albo „Brak opinii”, przycisk „Opinie” rozwija listę i formularz.
Kolumny `photos` i tabela `reviews` dokładają się do istniejącej bazy
automatycznie przy starcie, tak jak `region`.

## Regulamin i polityka prywatności

Strona ma regulamin (`/regulamin`, plik `public/regulamin.html`) i politykę
prywatności (`/prywatnosc`, plik `public/prywatnosc.html`) po polsku, prostym
językiem — linki są w stopce strony głównej. Przy dodawaniu zlecenia i usługi
wymagany jest checkbox „Akceptuję regulamin i politykę prywatności”;
serwer odrzuca ogłoszenie bez pola `accept_terms: true` (błąd 400) we
wszystkich trybach (Node, Workers, Netlify). Dokumenty mają charakter
informacyjny; administratorem jest właściciel strony („administrator strony”,
kontakt przez jego ogłoszenie w zakładce Fachowcy). Strona nie używa cookies
śledzących ani analityki.

## Darmowy start: Netlify + Neon (0 zł, bez karty)

To jest **zalecana droga startu**. Render wymaga karty płatniczej do
weryfikacji konta nawet na darmowym planie, a Cloudflare potrafi
blokować logowanie weryfikacją antybotową („Potwierdź, że jesteś
człowiekiem”). Netlify na darmowym planie karty nie wymaga, a konto
zakłada się przez GitHuba. Baza w Neonie (Postgres, Frankfurt)
zostaje ta sama.

| Część | Gdzie | Za co odpowiada |
|---|---|---|
| Sama aplikacja (strona) | **Netlify**, darmowy plan | Daje publiczny adres `*.netlify.app`, HTTPS w cenie, nie usypia |
| Baza danych (ogłoszenia, oferty) | **Neon**, darmowy Postgres | Trzyma dane na stałe — nie znikają przy restartach |

Jak to działa technicznie: pliki z `public/` serwuje CDN Netlify,
a zapytania `/api/*` obsługuje funkcja `netlify/functions/api.mjs`,
która reużywa handlera z `worker.mjs` (te same endpointy co
`server.js`). Do Neona łączy się sterownik HTTP
`@neondatabase/serverless`. Connection string bazy jest **zmienną
środowiskową** Netlify (`DATABASE_URL`) — nie ma go w kodzie ani
w repozytorium. Cała konfiguracja wdrożenia jest w pliku
`netlify.toml` (publish `public`, katalog funkcji, przekierowanie
`/api/*`, nagłówki bezpieczeństwa, Node 24).

### Ograniczenia darmowej wersji (uczciwie, zanim zaczniesz)

- **300 kredytów miesięcznie** na darmowym planie Netlify (twardy
  limit, bez karty i bez możliwości dokupienia — po wyczerpaniu
  strona pauzuje do następnego cyklu). Orientacyjne koszty: wdrożenie
  produkcyjne 15 kredytów, transfer 20 kredytów/GB, zapytania
  2 kredyty/10 tys., praca funkcji 10 kredytów/GB-godzinę.
  Dla lokalnej tablicy z ogłoszeniami tekstowymi to wystarcza
  z zapasem; uważaj tylko, żeby nie wdrażać produkcyjnie
  kilkanaście razy dziennie.
- **Strona nie usypia** — w przeciwieństwie do Rendera nie ma minuty
  budzenia. Baza w Neonie usypia po ok. 5 minutach bezczynności, ale
  budzi się sama przy pierwszym zapytaniu i **dane nie znikają**
  (pierwsze zapytanie po przerwie może potrwać kilka sekund).
- Funkcja API ma limit 60 sekund na zapytanie — dla tej aplikacji
  to bardzo dużo, nawet z budzeniem bazy.
- Adres strony to `https://<nazwa-strony>.netlify.app` (nazwę
  wybierasz przy tworzeniu strony, możesz ją później zmienić
  w panelu). Własna domena to osobny zakup na później — na start
  nie trzeba.
- Rate limit antyspamowy działa w pamięci funkcji (per IP), ale
  Netlify może uruchamiać kilka kopii funkcji naraz, więc limit
  jest przybliżony, nie globalny. Na start to wystarczy.
- Limit Neona to ok. 1 GB danych — na ogłoszenia tekstowe to bardzo dużo.
- Nie ma kopii zapasowych „jednym kliknięciem” ani gwarancji dostępności.
  Na start i do zebrania pierwszych użytkowników to wystarczy.

### Krok 0: konto GitHub i wgranie kodu

Netlify pobiera kod aplikacji z GitHuba, więc najpierw trzeba go tam
umieścić — tak jak w instrukcji Rendera poniżej. Pliki `netlify.toml`
i folder `netlify/` muszą leżeć w głównym katalogu repozytorium.
Nie wgrywaj folderów `node_modules/` i `data/`.

### Krok 1: darmowa baza w Neonie

Tak jak w instrukcji Rendera poniżej (konto bez karty, projekt
w regionie **Europe (Frankfurt)**, connection string **pooled**
z `?sslmode=require`). Jeśli projekt Neona już istnieje, użyj tego
samego — tabele utworzą się same przy pierwszym zapytaniu,
a istniejące dane zostaną.

**Connection string to hasło do bazy** — nie wysyłaj go nikomu, nie
wklejaj do kodu ani na GitHuba. Jedynym miejscem, gdzie go wkleisz,
jest panel Netlify (zmienna środowiskowa).

### Krok 2: darmowa strona na Netlify (panel + GitHub)

1. Wejdź na [app.netlify.com](https://app.netlify.com) i załóż
   darmowe konto — najwygodniej przez GitHub (**Sign up with GitHub**),
   tym samym kontem, na którym jest repozytorium. Karta płatnicza
   nie jest potrzebna.
2. W panelu kliknij **Add new site** → **Import an existing project**.
3. Wybierz **GitHub** jako źródło i zezwól Netlify na dostęp do
   repozytorium z aplikacją (przy pierwszym razie).
4. Wybierz repozytorium `oferty-pracy-i-uslugi`. Netlify sam odczyta
   plik `netlify.toml`, więc ustawienia budowania są już gotowe:

   | Pole | Wartość (z `netlify.toml`) |
   |---|---|
   | Branch to deploy | `main` |
   | Base directory | *(puste — katalog główny repozytorium)* |
   | Build command | `npm ci --omit=dev` |
   | Publish directory | `public` |
   | Functions directory | `netlify/functions` |

   Jeśli panel pokaże inne wartości, popraw je na powyższe.
5. **Zanim klikniesz Deploy**, dodaj zmienną środowiskową z adresem
   bazy — jeśli panel pokazuje sekcję **Environment variables**
   już na tym ekranie, dodaj tam; jeśli nie, dodasz ją w kroku 3
   i wdrożysz ponownie.
6. Kliknij **Deploy** (albo **Deploy site**). Pierwsze budowanie
   trwa kilka minut. Strona wstanie pod adresem
   `https://<losowa-nazwa>.netlify.app` — nazwę możesz zmienić
   w **Site configuration** → **General** → **Change site name**,
   np. na `oferty-pracy-i-uslugi` (jeśli wolna).

### Krok 3: zmienna DATABASE_URL

1. W panelu Netlify otwórz swoją stronę → **Site configuration**
   → **Environment variables** → **Add a variable**.
2. Nazwa: `DATABASE_URL`, wartość: cały connection string z Neona
   (razem z `?sslmode=require`, bez spacji i cudzysłowów).
   Zakres (scopes) musi obejmować **Functions** — najprościej zostaw
   domyślny zakres „All scopes”.
3. Zapisz i **wdroż ponownie** (zakładka **Deploys** → **Trigger
   deploy** → **Deploy site**), bo zmienne środowiskowe funkcji
   obowiązują od wdrożenia. Uwaga: każde wdrożenie produkcyjne
   kosztuje 15 kredytów z darmowej puli, więc dodaj zmienną przed
   pierwszym deployem, jeśli panel na to pozwala (krok 2.5).

> Uwaga: nie wpisuj `DATABASE_URL` do pliku `netlify.toml` — zmienne
> z tego pliku nie są dostępne w funkcjach, a plik trafia do
> repozytorium na GitHubie.

### Krok 4: sprawdzenie, czy działa

1. Otwórz adres strony — powinna pokazać się tablica zleceń po polsku.
2. Otwórz `https://<nazwa-strony>.netlify.app/api/health`
   — powinno pokazać `{"ok":true,"database":"postgres"}`.
   Jeśli pokazuje błąd o braku `DATABASE_URL`, wróć do kroku 3
   i pamiętaj o ponownym wdrożeniu. Pierwsze zapytanie po dłuższej
   przerwie może potrwać kilka sekund (budzenie bazy w Neonie)
   — to normalne.
3. Dodaj jedno testowe zlecenie oznaczone jako TEST z krótkim
   terminem i odśwież stronę — ogłoszenie ma nadal być na liście.

### Aktualizacje aplikacji

Wystarczy wgrać zmienione pliki na GitHuba (commit na gałąź `main`) —
Netlify sam przebuduje i zaktualizuje stronę. Dane w Neonie
i zmienna `DATABASE_URL` zostają nietknięte. Pamiętaj, że każde
wdrożenie produkcyjne kosztuje 15 kredytów z miesięcznej puli 300.

### Typowe problemy

- **`/api/health` zwraca błąd o braku `DATABASE_URL`** — zmienna nie
  jest ustawiona, ma inną nazwę, zakres bez Functions albo strona
  nie została wdrożona ponownie po jej dodaniu (krok 3).
- **`/api/health` zwraca „Błąd serwera”** — najczęstsza przyczyna to
  niepełny connection string: skopiuj cały adres z Neona, razem
  z `?sslmode=require`, bez spacji. Logi funkcji: panel Netlify →
  strona → **Logs** → **Functions**.
- **Strona działa, ale ogłoszeń nie widać** — sprawdź `/api/health`;
  musi być `{"ok":true,"database":"postgres"}`.
- **Pierwsze wejście po przerwie jest wolne** — budzi się baza
  w Neonie (kilka sekund). Sama strona na Netlify nie usypia.
- **Strona przestała działać pod koniec miesiąca** — prawdopodobnie
  wyczerpana pula 300 kredytów; sprawdź zużycie w panelu Netlify
  (Usage). Strona wróci w następnym cyklu rozliczeniowym.

## Alternatywa: Cloudflare Workers + Neon (0 zł, bez karty)

Alternatywa bez karty, gdyby Netlify nie zadziałał. Render wymaga
karty płatniczej do weryfikacji konta nawet na darmowym planie,
a Cloudflare Workers na darmowym planie karty nie wymaga — ale
logowanie do panelu Cloudflare potrafi blokować weryfikacja
antybotowa. Baza w Neonie (Postgres, Frankfurt) zostaje ta sama.

| Część | Gdzie | Za co odpowiada |
|---|---|---|
| Sama aplikacja (strona) | **Cloudflare Workers**, darmowy plan | Daje publiczny adres `*.workers.dev`, HTTPS w cenie, nie usypia |
| Baza danych (ogłoszenia, oferty) | **Neon**, darmowy Postgres | Trzyma dane na stałe — nie znikają przy restartach |

Jak to działa technicznie: plik `worker.mjs` obsługuje te same endpointy
API co `server.js`, pliki z `public/` serwuje Cloudflare jako Static
Assets, a do Neona łączy się sterownik HTTP `@neondatabase/serverless`.
Connection string bazy jest **secretem** Workera (`DATABASE_URL`) —
nie ma go w kodzie ani w repozytorium.

### Ograniczenia darmowej wersji (uczciwie, zanim zaczniesz)

- **Limit 100 tys. zapytań dziennie** do Workera (darmowy plan). Pliki
  statyczne (strona, style, skrypty) serwuje Cloudflare bezpośrednio
  i nie zużywają tego limitu; liczą się głównie zapytania do `/api/*`.
  Dla lokalnej tablicy to bardzo dużo.
- **Strona nie usypia** — w przeciwieństwie do Rendera nie ma minuty
  budzenia. Baza w Neonie usypia po ok. 5 minutach bezczynności, ale
  budzi się sama przy pierwszym zapytaniu i **dane nie znikają**
  (pierwsze zapytanie po przerwie może potrwać kilka sekund).
- Adres strony to `https://oferty-pracy-i-uslugi.<subdomena-konta>.workers.dev`
  (subdomenę konta wybierasz przy zakładaniu konta Cloudflare).
  Własna domena to osobny zakup na później — na start nie trzeba.
- Rate limit antyspamowy działa w pamięci Workera (per IP), ale Workers
  może uruchamiać kilka kopii aplikacji naraz, więc limit jest
  przybliżony, nie globalny. Twardsze limity można włączyć w panelu
  Cloudflare (Security → Rate Limiting) — na start nie trzeba.
- Limit Neona to ok. 1 GB danych — na ogłoszenia tekstowe to bardzo dużo.
- Nie ma kopii zapasowych „jednym kliknięciem” ani gwarancji dostępności.
  Na start i do zebrania pierwszych użytkowników to wystarczy.

### Krok 0: konto GitHub i wgranie kodu

Cloudflare pobiera kod aplikacji z GitHuba (Workers Builds), więc najpierw
trzeba go tam umieścić — tak jak w instrukcji Rendera poniżej. Pliki
`wrangler.jsonc` i `worker.mjs` muszą leżeć w głównym katalogu
repozytorium. Nie wgrywaj folderów `node_modules/` i `data/`.

### Krok 1: darmowa baza w Neonie

Tak jak w instrukcji Rendera poniżej (konto bez karty, projekt w regionie
**Europe (Frankfurt)**, connection string **pooled** z `?sslmode=require`).
Jeśli projekt Neona już istnieje, użyj tego samego — tabele utworzą się
same przy pierwszym zapytaniu, a istniejące dane zostaną.

**Connection string to hasło do bazy** — nie wysyłaj go nikomu, nie wklejaj
do kodu ani na GitHuba. Jedynym miejscem, gdzie go wkleisz, jest panel
Cloudflare (secret) albo terminal przy `wrangler secret put`.

### Krok 2: darmowa strona na Cloudflare Workers (panel + GitHub)

1. Wejdź na [dash.cloudflare.com](https://dash.cloudflare.com) i załóż
   darmowe konto (**Sign up**). Karta płatnicza nie jest potrzebna.
   Przy pierwszym wejściu Cloudflare może poprosić o wybór subdomeny
   `workers.dev` dla konta — to ona pojawi się w adresie strony.
2. W panelu wybierz **Workers & Pages** → **Create** → **Import a repository**
   (połączenie z GitHubem; przy pierwszym razie zezwól Cloudflare na dostęp
   do repozytorium `oferty-pracy-i-uslugi`).
3. Wybierz repozytorium i ustawienia budowania (**Workers Builds**):

   | Pole | Wartość |
   |---|---|
   | Worker name | `oferty-pracy-i-uslugi` |
   | Production branch | `main` |
   | Root directory | `/` (katalog główny repozytorium) |
   | Build command | `npm ci` |
   | Deploy command | `npx wrangler deploy` |

   Nazwa Workera i reszta konfiguracji (assets z `public/`, binding,
   observability) biorą się z pliku `wrangler.jsonc` w repozytorium.
4. Kliknij **Save and Deploy** / **Deploy**. Pierwsze budowanie trwa
   kilka minut. Strona wstanie pod adresem
   `https://oferty-pracy-i-uslugi.<subdomena-konta>.workers.dev`,
   ale API jeszcze nie zadziała — brakuje secretu z adresem bazy (krok 3).

### Krok 3: secret DATABASE_URL

1. W panelu Cloudflare: **Workers & Pages** → **oferty-pracy-i-uslugi**
   → **Settings** → **Variables and Secrets** → **Add**.
2. Typ: **Secret**, nazwa: `DATABASE_URL`, wartość: cały connection
   string z Neona (razem z `?sslmode=require`, bez spacji i cudzysłowów).
3. Zapisz (**Deploy** / **Save**). Secret działa od razu, bez przebudowy.

> Uwaga: secret dodany w panelu zostaje przy Workerze także po kolejnych
> wdrożeniach z GitHuba. Nie dodawaj go jako zwykłej zmiennej (Variable)
> ani do pliku `wrangler.jsonc` — secret jest szyfrowany i niewidoczny
> po zapisaniu.

### Krok 4: sprawdzenie, czy działa

1. Otwórz adres strony — powinna pokazać się tablica zleceń po polsku.
2. Otwórz `https://oferty-pracy-i-uslugi.<subdomena-konta>.workers.dev/api/health`
   — powinno pokazać `{"ok":true,"database":"postgres"}`.
   Jeśli pokazuje błąd o braku `DATABASE_URL`, wróć do kroku 3.
   Pierwsze zapytanie po dłuższej przerwie może potrwać kilka sekund
   (budzenie bazy w Neonie) — to normalne.
3. Dodaj jedno testowe zlecenie oznaczone jako TEST z krótkim terminem
   i odśwież stronę — ogłoszenie ma nadal być na liście.

### Alternatywa: wdrożenie z komputera (Wrangler)

Gdy masz Node.js na własnym komputerze, możesz wdrożyć bez panelu:

```bash
npm install
npx wrangler login          # logowanie do Cloudflare w przeglądarce
npm run deploy:worker       # wrangler deploy
npx wrangler secret put DATABASE_URL   # wklej connection string z Neona
```

Lokalny podgląd wersji Workers: `npm run dev:worker` (wrangler dev).
Do lokalnych testów z prawdziwą bazą utwórz plik `.dev.vars` z linią
`DATABASE_URL=...` — plik jest w `.gitignore`, nie commituj go.

### Aktualizacje aplikacji

Wystarczy wgrać zmienione pliki na GitHuba (commit na gałąź `main`) —
Workers Builds sam przebuduje i zaktualizuje stronę. Dane w Neonie
i secret `DATABASE_URL` zostają nietknięte.

### Typowe problemy

- **`/api/health` zwraca błąd o braku `DATABASE_URL`** — secret nie jest
  ustawiony albo ma inną nazwę. Nazwa musi być dokładnie `DATABASE_URL`,
  typ **Secret** (krok 3).
- **`/api/health` zwraca „Błąd serwera”** — najczęstsza przyczyna to
  niepełny connection string: skopiuj cały adres z Neona, razem
  z `?sslmode=require`, bez spacji. Logi: panel Cloudflare →
  Worker → **Logs** (observability jest włączona w `wrangler.jsonc`).
- **Strona działa, ale ogłoszeń nie widać** — sprawdź `/api/health`;
  musi być `{"ok":true,"database":"postgres"}`.
- **Pierwsze wejście po przerwie jest wolne** — budzi się baza w Neonie
  (kilka sekund). Sama strona na Cloudflare nie usypia.

## Alternatywa: Render + Neon (wymaga karty do weryfikacji)

> **Uwaga:** przy zakładaniu konta Render poprosił o kartę płatniczą do
> weryfikacji, nawet na darmowym planie. Jeśli nie chcesz podawać karty,
> użyj drogi Netlify opisanej wyżej. Instrukcja Rendera zostaje
> dla osób, którym karta nie przeszkadza.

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
   w kroku 0. Render może poprosić o kartę płatniczą do weryfikacji konta.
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
npm run test:worker   # testy handlera Workers na Postgresie w pamięci (PGlite)
npm run test:netlify  # testy funkcji Netlify na Postgresie w pamięci (PGlite)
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
  tylko do zmiennych środowiskowych w panelu Rendera albo secretów
  Cloudflare Workers.
- **Wersja Cloudflare Workers** (`worker.mjs`) używa sterownika HTTP
  `@neondatabase/serverless`, bo Workers nie trzyma długich połączeń TCP
  jak serwer Node. Ten sam schemat i te same zapytania SQL; różni się
  tylko transport do bazy.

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

Dla porównania darmowy start (Cloudflare Workers free + Neon free) to **0 zł**,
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
server.js            # serwer API + statyczne pliki (Node: lokalnie/Render/VPS)
db.js                # wybór bazy: DATABASE_URL -> Postgres (pg), inaczej SQLite
worker.mjs           # wersja Cloudflare Workers: to samo API, Neon przez HTTP
wrangler.jsonc       # konfiguracja Workers (assets z public/, nazwa, observability)
netlify.toml         # konfiguracja Netlify (publish public, funkcje, przekierowania)
netlify/functions/   # funkcja API Netlify (reużywa handlera z worker.mjs)
public/              # interfejs: index.html, styles.css, app.js, _headers
render.yaml          # alternatywa: wdrożenie na Renderze (Blueprint, plan free)
test/smoke.mjs       # testy przepływów przez HTTP (SQLite albo Postgres)
test/postgres.mjs    # smoke na Postgresie przez PGlite (bez konta)
test/worker.mjs      # testy handlera Workers na Postgresie w pamięci (PGlite)
test/netlify.mjs     # testy funkcji Netlify na Postgresie w pamięci (PGlite)
test/db-unit.mjs     # testy jednostkowe warstwy bazy
Dockerfile           # obraz aplikacji (opcja VPS)
docker-compose.yml   # aplikacja + Caddy (HTTPS) na VPS
Caddyfile            # reverse proxy z automatycznym certyfikatem
.env.example         # opis zmiennych środowiskowych
TESTY.md             # wyniki ostatnich testów
data/                # lokalny plik bazy SQLite (nie commitować)
```
