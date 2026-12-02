# Solana Pulse: pravila projekta

Projekt za CoinGecko »Long Tail« Solana hackathon, sled Analytics, Data & Media (oddaja do 15. 12. 2026, 23:59 UTC).
Ozadje, endpointi in ugotovitve so v [RESEARCH.md](RESEARCH.md).

## Ključi in skrivnosti

- Ključi (`COINGECKO_PRO_API_KEY`, `SOSOVALUE_API_KEY`) so samo v `.env`. Nikoli jih ne izpiši (ne v terminal, zapisnik,
  datoteko v `out/` ali `data/`, sporočilo commita), ne commitaj in ne pošlji nikamor drugam kot v glavo zahtevka API-ja.
- `.env` ne beri s `cat` ali podobnim; za preverbo imen uporabi npr. `sed 's/=.*/=<hidden>/' .env`.
- `.env.example` ostane brez vrednosti. »Leaked keys take an entry out of the running.«
- Pred vsakim commitom preveri `git diff --cached`, da ni ključev.

## Podatki

- `data/` (SQLite, zapisniki) in `out/` (surovi odgovori) nista v gitu in tam ostaneta (`.gitignore`).

## Izvirnost

- Vsa koda nastaja od 1. 12. 2026 naprej. Ne kopiraj kode iz starejših projektov (npr. Coinlee) ali receptov Builder
  Kita; lahko jih uporabiš kot vir informacij (poti API-ja), kodo napiši na novo.
- Aplikacija ima vizualni slog po Coinleeju (mini-crypto, Dashboards). Coinlee se sme samo pogledati (barve, razmiki,
  ploščice, stranska navigacija, merilniki), kode se ne kopira. V README: »vizualni slog po Coinleeju, vsa koda od 1. 12.«

## Git

- Commit je dovoljen; **push samo z izrecno potrditvijo uporabnika**, vsakič posebej.

## Poročila

- Poročila, RESEARCH.md in sporočila commitov v slovenščini. Imena v kodi in komentarji v kodi so lahko angleški.
- Številke samo iz resničnih klicev; kar ni preverjeno, jasno označi.

## Delo

- Skripte: TypeScript, `tsx`, Node z vgrajenim `node:sqlite` in `process.loadEnvFile`.
- CoinGecko klici gredo prek `scripts/cg.ts` (tempo, štetje porabe). Od 2. 12. je ključ hackathonski Analyst (500.000 klicev
  na mesec, samo ta projekt); dnevno mejo zajema določi `limitFromQuota` v `scripts/pulse/budget.ts`.
