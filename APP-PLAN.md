> Working notes from development (dated). The app no longer shows SOL ETF data; see README for the current scope.

# Solana Pulse: podatkovni model, API in selitev v oblak (2. 12. 2026)

Jedro aplikacije je krivulja preživetja po launchpadu. Stranski panel kaže SOL ETF. Sled: Analytics.

## 1. Podatkovni model

Ostane razdelitev, ki jo imamo: **surovi podatki** (kot so bili prebrani, s časom branja) in **izpeljani podatki**
(izračunani vsak dan, da je API poceni).

| Tabela | Vrsta | Vsebina | Ključ |
|---|---|---|---|
| `pools` | surovo | vzorčeni pooli: launchpad, nastanek, kohorta, Token Info ob zajemu (GT Score, top 10, razvijalec, krivulja), preseljeni pool | `address` |
| `snapshots` | surovo | dnevni posnetek h24: volumen, posli, kupci, prodajalci, likvidnost, vir (preseljeni pool) | `address, day` |
| `ohlcv_minutes` | surovo | minute s posli (launch in preseljeni pool skupaj) | `address, t` |
| `activity` | surovo | dnevi iz urnega OHLCV (zajem za nazaj) | `address, day_index` |
| `lifetime_fetch` | surovo | kdaj in kako popolno so prebrane minute | `address` |
| `graduations` | surovo | pool po diplomi: DEX, čas nastanka (= diploma), likvidnost in posli ob branju | `address` |
| `etf_funds`, `etf_fund_days`, `etf_summary_days` | surovo | SoSoValue, zadnjih 30 dni ob vsakem zajemu | glej `db.ts` |
| `usage`, `soso_usage`, `runs` | evidenca | poraba klicev po dnevih, zagoni | |
| **`pool_lifetimes`** (novo) | izpeljano | `address, definition, hours, censored, ever_alive, computed_at` | `address, definition` |
| **`survival_points`** (novo) | izpeljano | `definition, launchpad, cohort_day` (ali `all`), `split` (npr. `gt<40`, `top10>50`, `dev>5`, `hour=14`), `hours, survival, at_risk, pools, computed_at` | vse razen vrednosti |

Pravila:
- Definiciji (`default`, `strict`) sta v kodi (`scripts/pulse/definitions.ts`), ne v bazi. Izpeljane tabele imajo stolpec
  `definition`.
- Izpeljane tabele se ob vsakem dnevnem zagonu prepišejo v celoti (koraka `lifetimes` in `survival`).
- Lastnosti ob nastanku ostanejo, kot so bile ob zajemu (`pools`). Token Info kaže samo trenutno stanje.

## 2. API (Next.js, route handlers, samo branje)

Vsi odgovori nosijo `computedAt` in oznako »Data by CoinGecko API«. Ključ CoinGecko je samo na strežniku.

| Pot | Vrne | Predpomnjenje |
|---|---|---|
| `GET /api/meta` | zadnji zagon, število poolov po launchpadu, definiciji, oznaka vira | 10 min |
| `GET /api/survival?definition=default&launchpad=pump-fun&split=gt` | točke krivulje (ure 0–24, nato dnevi 2–7), `at_risk` za vsako točko | do naslednjega zagona |
| `GET /api/launchpads?definition=default` | po launchpadu: n, delež kdaj živih, mediani, % živih po 1 h, 6 h, 24 h, 3 d, 7 d | do naslednjega zagona |
| `GET /api/cohorts?launchpad=pump-fun` | po dnevu nastanka: iste točke (ali se krivulja s časom spreminja) | do naslednjega zagona |
| `GET /api/token/{address}` | **preverba v živo**: Token Info in minutni OHLCV (2–4 klici), življenjska doba do zdaj, mesto žetona na krivulji njegovega launchpada in razdelitve | 5 min po naslovu; omejitev na IP |
| `GET /api/etf` | stranski panel: dnevni pretoki in neto sredstva, skupaj in po skladu, z oznako »ni objavljeno« (`etfPanel`) | do naslednjega zagona |

Strani: `/` (krivulje po launchpadih, preklop default/strict), `/launchpad/[id]`, `/token/[address]`, ETF panel ob
strani. Solana: povezava denarnice ni nujna; za zahtevo »Solana je uporabljena« zadoščajo on-chain podatki. Po želji
pozneje Blink »preveri žeton«.

## 3. Selitev v oblak (cilj 4. 12. 2026)

**Neon Postgres + GitHub Actions (dnevni zajem) + Vercel (aplikacija).** Zajem ne bo več odvisen od tvojega računalnika.

### Kaj je pripravljeno (2. 12.)

- `scripts/pulse/store.ts`: ena asinhrona plast za bazo. Brez `PULSE_DATABASE_URL` uporablja lokalni SQLite, z njim
  Postgres. Vsa opravila (`capture`, `refresh`, `graduated`, `graduations`, `lifetimes`, `survival`, `insights`, `etf`,
  `status`, `daily`) tečejo na obeh.
- Shema za obe narečji v `scripts/pulse/db.ts`. `REAL` je v Postgresu `DOUBLE PRECISION`, ker je `REAL` tam 4-bajten.
- `scripts/pulse/migrate-to-postgres.ts`: enkratni prenos SQLite → Postgres s preverbo števila vrstic. V neprazno bazo
  prenosa ne naredi.
- `scripts/pulse/store.test.ts`: isti zapisi in branja na SQLite in na Postgresu v procesu (`pglite`), brez klicev
  API-ja.
- `.github/workflows/daily.yml`: vsak dan ob 18:00 UTC in ročno (`workflow_dispatch`); zapisnik in krivulje kot
  artefakt (14 dni). Če kateri korak pade, je zagon rdeč.
- `daily.ts` ne ponovi zajema, ki se je začel pred manj kot 20 urami. Ročni ponovni zagon zato ne podvoji vzorca.
- **Preverjeno na Postgresu (pglite) s pravimi podatki:**
  - prenos vseh 12 tabel, število vrstic se ujema;
  - `status`, `survival` in `etf-panel` dajo enak izpis kot na SQLite;
  - `refresh`, `capture`, `graduated` in `etf` so na kopiji tekli s pravimi klici.

### Kaj moraš narediti sam

1. **Neon** (https://neon.tech, prijava z GitHubom):
   - nov projekt `solana-pulse`, regija `AWS Europe Central (Frankfurt)`, Postgres 17;
   - v *Connection Details* izberi vlogo `neondb_owner` in kopiraj connection string (`postgresql://…?sslmode=require`);
   - kasneje za aplikacijo naredimo še vlogo samo za branje. To lahko naredim jaz s SQL, ko bo baza tekla.
2. **GitHub repozitorij, zaseben:**
   - na github.com → *New repository* → ime npr. `solana-pulse`, **Private**, brez README, `.gitignore` in licence;
   - pošlji mi URL. Remote dodam jaz, **push pa naredim samo s tvojo potrditvijo**. `data/`, `out/` in `.env` niso v
     gitu.
3. **Secrets** (repozitorij → *Settings* → *Secrets and variables* → *Actions* → *New repository secret*), tri vrednosti:
   - `COINGECKO_PRO_API_KEY`: ista vrednost kot v `.env`;
   - `SOSOVALUE_API_KEY`: ista vrednost kot v `.env`;
   - `PULSE_DATABASE_URL`: connection string iz Neona.

   Vrednosti vpiši sam neposredno v GitHub, ne v klepet in ne v datoteke.
4. **Prenos podatkov.** Enkrat, na tvojem računalniku, v PowerShellu v mapi projekta:
   ```powershell
   $env:PULSE_DATABASE_URL = Read-Host "Neon connection string"
   npx tsx scripts/pulse/migrate-to-postgres.ts
   Remove-Item Env:PULSE_DATABASE_URL
   ```
   `Read-Host` vrednosti ne shrani v zgodovino ukazov. `PULSE_DATABASE_URL` **ne dodaj v `.env`**, sicer bi lokalni
   zajem pisal v oblak. Prenos naj teče, ko se lokalni zajem ne izvaja (ne okoli 19:00).
5. **Prvi zagon:** GitHub → *Actions* → *Solana Pulse daily* → *Run workflow*. Zagon traja 20–40 minut. Zeleno
   pomeni, da so vsi koraki uspeli. Če bo rdeče, mi pošlji ime koraka, ki je padel.

### Časovnica

| Dan | Kdo | Korak |
|---|---|---|
| 2.–3. 12. | ti | Neon, repozitorij, secrets (koraki 1–3) |
| 3. 12. | jaz in ti | remote in push (s tvojo potrditvijo), prenos podatkov (korak 4), prvi ročni zagon (korak 5) |
| 3.–4. 12. | GitHub | prva zagona po urniku |
| ko oblak 2 dni zapored teče brez napak | ti | izklop Task Schedulerja (`schtasks /Change /TN "Solana Pulse" /DISABLE`) |

### Med vzporednim tekom

- **Oblak je glavna baza od prenosa naprej.** Lokalni SQLite je samo rezerva. Vsak zajem vzame svoj naključni vzorec,
  zato baz ne združujemo. Če oblak kateri dan izpade, lahko manjkajoči dan iz lokalne baze prenesemo ročno.
- **Poraba se podvoji.** Dva zajema na dan pomenita do okoli 2 × 2.500 klicev CoinGecko (vsak ima svojo dnevno mejo
  4.500) in 2 × 11 klicev SoSoValue. Ključ CoinGecko si deli s Coinleejem (500.000 na mesec), SoSoValue pa ima
  10.000 na mesec. Za 2–3 dni je to sprejemljivo, dlje ne.
- GitHub včasih zamakne ali izpusti cron. `daily.ts` zamujene dneve nadomesti sam (indeks jih hrani okoli 6 dni,
  SoSoValue 30 dni).

### Opombe

- Velikost: 2. 12. je bilo 70.521 minut za 2.253 poolov, cela baza 13 MB. Do konca decembra okoli 0,2 GB, kar je v
  brezplačni ravni Neona (0,5 GB).
- Repozitorij ostane zaseben do oddaje. Pred javno objavo še enkrat preverimo zgodovino gita, da v njej ni ključev.
- Vercel (aplikacija) pride po tem, ko zajem v oblaku teče. Za aplikacijo potrebuje bazo in vlogo samo za branje.

## 4. Delovni prostor: strani in podatkovni API (predlog, 2. 12. 2026)

Številke in omejitve so v RESEARCH.md 9.8. Vse strani berejo **vnaprej izračunane podatke**. Dnevni zagon jih po koraku
`survival` zapiše v novo tabelo `workspace_cache (page, params, payload, computed_at)`, zato je API samo branje.

**Odločitve (Matej, 2. 12. 2026):**
- toplotna karta samo po uri (24 stolpcev);
- Degen Index, kot je predlagan: do 14 dni samo sestavine, nato »začasno«;
- teme s ključnimi besedami, »neuvrščeno« vedno vidno;
- loterija z izhodiščem VWAP minut 5–15 in »1 od N« z intervalom zaupanja.

### Strani in API

Vsak odgovor ima `definition` (`default` | `strict`), `n` pri vsaki vrednosti, `computedAt`, `limitations[]` (besedilo
omejitev za stran) in oznako »Data by CoinGecko API«.

| Stran | Pot | Vrne |
|---|---|---|
| Lijak | `GET /api/funnel?definition=&launchpad=&from=&to=` | po launchpadu: izidi na dan, vzorec, trgovani, kdaj živi, živi 1 h, 24 h, 7 d (KM z `atRisk`), diplomirani (Wilson, `n`) |
| Kill zone | `GET /api/killzone?definition=&launchpad=` | predali časa smrti, Q1, mediana, Q3, tabela »živ 24 h, če živ po X h« (X = 1, 3, 6, 12) z `atRisk` |
| Loterija | `GET /api/lottery?launchpad=&baseline=5-15` | za 2x/10x/100x/1000x: `k`, `n`, »1 od N« z intervalom; izločeni pooli in razlog; občutljivost za izhodišča 1–5 in 15–30 min |
| Toplotna karta | `GET /api/heatmap?definition=&launchpad=&by=hour\|weekday` | celice s `k`, `n`, intervalom; `sufficient: false` pri n < 50; `by=weekday` vrne 404 z razlogom, dokler ni ≥ 3 tednov |
| Degen Index | `GET /api/degen-index?days=30` | po dnevih: sestavine (surove in percentil), indeks ali `null`, `calibrationDays` |
| Teme | `GET /api/themes?definition=` | tema, n, delež kdaj živih z intervalom, delež neuvrščenih, metoda (`keywords` ali `model`) |
| Krivulje | `GET /api/survival?…` (že predlagano) | nespremenjeno |

### Solana Degen Index (0–100)

Ena številka na dan izida (UTC), samo iz dnevnega zajema od 1. 12. 2026 (dnevi za nazaj so pristranski).

| Sestavina | Mera | Zakaj ta |
|---|---|---|
| Izidi | ocena izidov na dan, vsi launchpadi | aktivnost |
| Preživetje | tehtan delež živih po **1 h** (privzeta) | pri 24 h je živih premalo (1–3 %), da bi bil dnevni delež stabilen |
| Diplome | delež diplomiranih na pump.fun, iz posnetkov pri starosti ≥ 24 h (zamik 1 dan) | ali dobi kaj trg |
| Volumen | **mediana** volumna v prvih 24 h na nov pool, tehtana po launchpadih | vsota je nestabilna (en pool = 47 mio $) |

- **Normalizacija:** vsaka sestavina se pretvori v percentilni rang med zadnjimi 30 dnevi (drseče okno).
  Indeks = povprečje štirih percentilov × 100. Vrednost 50 pomeni tipičen dan zadnjih 30 dni. Rang je odporen na
  izstopajoče dni in ne potrebuje predpostavk o porazdelitvi.
- **Dokler ni 30 dni zgodovine:**
  - pod 14 dni: brez številke 0–100. Prikažemo sestavine (surove vrednosti s trendom) in oznako »kalibracija: N od
    30 dni«;
  - 14–29 dni: indeks z oznako »začasno«, rang je izračunan med N razpoložljivimi dnevi, kar je izrecno navedeno;
  - od 30 dni naprej: polni indeks.
- Do roka oddaje (15. 12.) bo dnevnega zajema 15 dni, zato bo indeks takrat »začasen«. To je pošteno in na strani
  jasno označeno.

### Teme

- **Od zdaj shranjujemo ime in opis žetona** iz Token Info ob zajemu (isti klic, brez dodatnih stroškov).
- Razvrščanje v dveh korakih:
  1. ključne besede na imenu, simbolu in opisu;
  2. za ostale, po želji, model (npr. Claude Haiku) z zaprtim seznamom tem in možnostjo »drugo«.
- Preverba: 200 ročno označenih žetonov, poročamo natančnost po temi.
- Na strani je **»neuvrščeno« vedno vidno kot svoj stolpec**. Brez tega bi bil vtis, da je razvrščenih veliko več.
- Dokler ni preverbe, je stran označena kot poskusna.

## 5. Aplikacija: tržni del in struktura (predlog, 2. 12. 2026)

Vizualni slog po Coinleeju (pogledano, koda ni kopirana; v README: »vizualni slog po Coinleeju, vsa koda od 1. 12.«):
- topla svetlo siva stran, bele ploščice z mehko obrobo, en oranžen poudarek, zelena in rdeča za rast in padec;
- zaobljenja v štirih stopnjah, svetla in temna tema;
- stranska navigacija, aktivna postavka z oranžnim robom;
- ploščice s KPI zgoraj, grafi pod njimi.

Barve in razmike določimo na novo kot lastne spremenljivke CSS.

### Overview

- **Ploščice (KPI):**
  - cena SOL in 24 h;
  - kapitalizacija SOL;
  - Solana memecoini (kapitalizacija, 24 h);
  - razmerje memecoini / SOL;
  - stablecoini na Solani (USDC + USDT ponudba);
  - SOL ETF: neto sredstva in zadnji dnevni pretok (»ni objavljeno«, kjer velja);
  - Pulse: izidi na dan in delež živih po 1 h;
  - Degen Index: sestavine ali »kalibracija N od 30 dni«.
- **Grafi:**
  - cena SOL (1 d / 90 d / 1 l / vse);
  - memecoini za nazaj, z oznako »rekonstrukcija iz top 50«;
  - stablecoini na Solani od 2. 12.
- **Vir in osveževanje:** trg v živo prek strežnika s predpomnilnikom 5–10 min, Pulse iz baze.

### Highlights

- **Gibalci:**
  - top gainers in losers med žetoni Solane (`top_gainers_losers`, kategorija Solana), filter: volumen 24 h ≥ 100 k$;
  - ločeno memecoini (`coins/markets`, `solana-meme-coins`, po 24 h spremembi, kapitalizacija ≥ 1 mio $).
- **Pooli:**
  - trending pooli na Solani;
  - pooli z največjim volumnom, z oznako »tokenizirana delnica«, kjer velja.
- **Iz Pulsa:**
  - najdlje živ žeton današnje kohorte;
  - launchpad dneva (največji delež živih po 1 h);
  - najhitrejša smrt dneva.

### Struktura (Next.js, App Router)

```
core/                      skupna logika za zajem in aplikacijo (prestavljeno iz scripts/pulse):
                           definitions, lifetime, kaplanMeier, wilson, etfPanel, themes, lottery
jobs/                      dnevni zajem (današnji scripts/pulse), piše v Postgres in workspace_cache
app/
  layout.tsx               tema, pisave, ogrodje s stransko navigacijo, »Data by CoinGecko API«
  page.tsx                 Overview
  highlights/page.tsx
  survival/page.tsx        krivulje po launchpadu, default/strict, lijak, kill zone
  odds/page.tsx            loterija (1 od N), »če preživi X ur«, toplotna karta po uri
  launchpads/page.tsx      primerjava; launchpads/[id]/page.tsx: en launchpad, diplomiranje
  etf/page.tsx             SOL ETF panel (pretoki, neto sredstva, »ni objavljeno«)
  news/page.tsx            /news in /insights za Solano; memecoini iz top 20 coin_id (redke)
  token/[address]/page.tsx Token report: preverba žetona v živo in njegovo mesto na krivuljah
  method/page.tsx          docs/kako-merimo.md
  api/…                    route handlers iz razdelkov 2 in 4, plus /api/market/overview in /api/market/highlights
lib/db.ts                  bralni dostop (vloga reader)
lib/coingecko.ts           strežniški odjemalec s predpomnilnikom (ključ nikoli v brskalniku)
```

- **Stran in podatki:**
  - Survival, Odds, Launchpads: `workspace_cache`, enkrat na dan;
  - Overview, Highlights, News: CoinGecko v živo s predpomnilnikom;
  - ETF: baza;
  - Token report: v živo, 3–6 klicev na žeton, predpomnilnik 5 min, omejitev na IP.
- **Poraba v živo:** ob predpomnilniku 10 min okoli 6 klicev na osvežitev Overviewa in 5 Highlightsa, torej največ okoli
  1.600 na dan, ne glede na število obiskovalcev. To je v okviru plana Analyst.
