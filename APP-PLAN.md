# Solana Pulse: podatkovni model, API in selitev v oblak (predlog, 2. 12. 2026)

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

## 3. Selitev v oblak do 7. 12.

**Predlog: Neon Postgres + GitHub Actions (dnevni zajem) + Vercel (aplikacija).** Vse tri imajo brezplačno raven, ki
zadošča. Računalnik potem ni več potreben.

| Dan | Korak |
|---|---|
| 4.–5. 12. | Tanka plast za bazo (`query`, `all`, `run`) z dvema izvedbama: `node:sqlite` lokalno, `pg` v oblaku. Shema kot SQL migracija v narečju Postgres (`INSERT OR REPLACE` → `ON CONFLICT … DO UPDATE`, `AUTOINCREMENT` → `GENERATED … AS IDENTITY`, `PRAGMA table_info` → migracije). |
| 6. 12. | Neon: baza in dve vlogi, `writer` za zajem in `reader` za aplikacijo. Enkratni prenos SQLite → Postgres s skripto in preverba števila vrstic po tabelah. |
| 6. 12. | GitHub Actions: `.github/workflows/daily.yml`, `cron: "0 18 * * *"` (19:00 po srednjeevropskem času), `workflow_dispatch`, `concurrency: pulse`, `timeout-minutes: 90`. Skrivnosti `COINGECKO_PRO_API_KEY`, `SOSOVALUE_API_KEY` in `DATABASE_URL` so v GitHub Secrets, ne v repozitoriju. |
| 7. 12. | Prvi zagon v oblaku ročno. Ko uspe, se Task Scheduler izklopi, da ne tečeta dva zajema (dvojna poraba). Evidenca porabe je v isti bazi, zato velja ena meja. |
| 7.–8. 12. | Vercel: Next.js z `DATABASE_URL` (vloga `reader`) in ključem CoinGecko samo za `/api/token`. |

Opombe:
- GitHub včasih zamakne ali izpusti cron v javnih repozitorijih. `daily.ts` zamujene dneve nadomesti sam (indeks jih hrani
  okoli 6 dni, SoSoValue 30 dni).
- Repozitorij bo javen (zahteva oddaje). Skripte ključev ne izpisujejo, zapisniki Actions so zato varni. Podatki ostanejo
  v Neonu, ne v gitu.
- Velikost: največja tabela je `ohlcv_minutes`. 2. 12. je bilo 70.521 minut za 2.253 poolov, cela baza 13 MB. Ob
  okoli 1.000 novih poolih na dan to do konca decembra pomeni okoli 0,2 GB, kar je v brezplačni ravni Neona (0,5 GB).
  Če bo tesno, minute starejše od 8 dni zamenjamo z izračunanim `pool_lifetimes`.
- Alternativa brez prepisa na Postgres je Turso (libSQL, narečje SQLite), vendar je njegov odjemalec asinhron. Sprememba
  kode je zato podobno velika, Vercel pa ima Neon vgrajen.
