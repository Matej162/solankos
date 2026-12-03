# Revizija podatkov Solana Pulse

Stanje 3. 12. 2026. Lokalna baza (`data/pulse.sqlite`) ima 3.266 poolov: 1.240 iz enkratne obnove 23.–30. 11. in 2.026 iz
dveh dnevnih zajemov (1. in 2. 12.). Številke spodaj so iz predpomnilnika (`workspace_cache`), ki ga zgradi
`scripts/pulse/cache.ts`. Neodvisna preverba je `scripts/pulse/audit.ts` (izpis na koncu).

## Skupna pravila (veljajo za vse plošče)

| Pojem | Definicija |
|---|---|
| **Lansiranje** | Pool na launchpadu pump.fun, Meteora DBC, Bags, Raydium LaunchLab, LetsBonk ali Moonit. **PumpSwap ni lansiranje**: njegovi pooli so diplomirani pump.fun tokeni, njihova ura teče od diplome. PumpSwap je prikazan samo »after graduation« (krivulja na Survival, pump.fun → PumpSwap, Graduation theater) in ni nikoli razvrščen med launchpade. |
| **Okno zajema** | Dnevni zajem: 24 h pred zagonom zajema (okoli 18:00 UTC), ključ = dan zajema (UTC). Obnova: dan nastanka. |
| **Indeksirana lansiranja** | Število strani CoinGecko indeksa za launchpad v oknu × 20 (`/onchain/pools/megafilter`, `pool_created_hour_min/max`). Ena funkcija (`launchWindows` v `scripts/pulse/weights.ts`) za Overview, League table, SOL ETF in Degen Index. |
| **Utež** | Vsak pool v vzorcu šteje za *indeksirana lansiranja / vzorčeni pooli* svojega launchpada v svojem oknu. Glavne številke so utežene, zato pump.fun šteje toliko, kolikor dejansko lansira (okoli 37.000 od 41.000 na dan). Število poolov (n) je vedno neuteženo. |
| **Živ (na minuti s trgovanjem)** | V 24 h do te minute: promet ≥ V in ≥ T minut s trgovanjem; v uri do te minute promet ≥ V/24. Privzeta: V = 500 $, T = 10. Stroga: V = 5.000 $, T = 25. Kupcev v minutnih svečah ni videti. |
| **Zadnje pravo trgovanje** | Zadnja minuta, ko velja »živ« (+60 s). Če je bila v zadnjih 6 h pred branjem, je token še živ (cenzuriran). |
| **Ever alive** | Token je bil vsaj enkrat živ. Utežen delež. |
| **Median lifetime** (en izraz, ena definicija) | Med tokeni, ki so bili kdaj živi: starost, pri kateri jih je polovica mrtvih, po Kaplan–Meierju (še živi štejejo kot živi do branja), uteženo. Isto na Survival, Overview (Insight), League table in Weekly. |
| **Meja merjenja** | Ker se posli štejejo kot minute s trgovanjem, mora token imeti vsaj T minut s trgovanjem, preden šteje za živega. Smrti pred približno T minutami (10 oz. 25 min) ni mogoče videti; take tokene štejemo za »nikoli živ«. |
| **Interval** | Wilson 95 %; pri uteženih deležih na efektivnem n (Kish: (Σw)²/Σw²). |

## Plošče

### Overview
| Plošča | Kaj prikazuje | Vir | Formula, n | Omejitve |
|---|---|---|---|---|
| SOL price, market cap, 24h | Živo | `/simple/price` (5 min) | Kot vrne CoinGecko | – |
| Solana memecoins, Meme dominance | Kategorija »Solana Meme« ÷ tržna kapitalizacija SOL | `/coins/categories` (10 min) | Včerajšnja dominanca iz obeh 24 h sprememb | Kategorija je, kar CoinGecko vanjo uvrsti |
| Stablecoins on Solana | USDC + USDT, izdani na Solani (SPL supply) | `/onchain/networks/solana/tokens/multi` | Sprememba od zadnjega dnevnega zapisa | Ni tržna kapitalizacija na vseh verigah |
| SOL ETF net flow | Zadnji objavljeni dan | SoSoValue (predpomnilnik `etf`) | – | Glej SOL ETF |
| Sampled today / alive 1h | Zadnje dnevno okno, samo lansiranja, pooli stari ≥ 1 h | Predpomnilnik `overview:<def>` | Zdaj n = 727, živih 22 (strict) oz. 60 (default); delež utežen: 2,06 % oz. 6,61 % | Število lansiranj je ocena iz indeksa |
| Degen Index | Deli indeksa za zadnje dnevno okno | `degen:<def>` | Lansiranja 41.180, n = 753 (z mlajšimi od 1 h) | Indeks od 14. dne dalje |
| Insight of the day | En izračunan stavek na dan | `overview:<def>` | Vsak ima n in povezavo; `npm run check` ga preračuna | – |
| SOL Price, Memecoins market cap | Graf | `/coins/solana/market_chart`, dnevni zapisi in rekonstrukcija (top 50) | Rekonstrukcija označena (črtkano) | Rekonstrukcija podceni preteklost |
| Top movers | Memecoini po 24 h spremembi, filter prometa | `/coins/markets` (5 min) | Overview in Highlights bereta isti klic; »as of« = najnovejši `last_updated` | Strani se osvežita vsaka posebej (največ 5 min razlike) |

### Survival
| Plošča | Kaj prikazuje | Formula, n | Omejitve |
|---|---|---|---|
| Ever alive, Alive 1 h/24 h/7 d | Lansiranja, utežena | Ever alive 2,86 % (strict) / 10,39 % (default); KM 1 h 2,44 % / 6,78 %; 24 h 0,44 % / 1,35 %; n = 2.466 lansiranj | 7 d: premalo opazovanih (prikazano »–«) |
| Median lifetime | KM mediana med kdaj živimi, utežena | 5,1 h (strict, 85 kdaj živih, 69 smrti) / 1,9 h (default, 352 / 312) | Stara številka (1,4 h) je bila mediana samo med umrlimi z vključenim PumpSwapom |
| Alive 1 h → alive 24 h (naslov) | P(živ 24 h \| živ 1 h) = S(24 h) / S(1 h), uteženo | 18,1 % (strict) / 19,9 % (default); tabela za 1, 3, 6, 12 h | Množitelj (÷ P(živ 24 h)) je po definiciji 1/S(1 h): 41,0× / 14,7×; zato je samo še siv stolpec »vs launch«, ne naslov |
| Krivulje po launchpadih | KM na launchpad (utežen po dnevih) | – | PumpSwap: ura od diplome |
| Kill zone | Čas smrti kdaj živih, utežen delež na koš | Koši pod mejo merjenja so šrafirani (»below floor«), delno pod mejo zbledeli | Strict: < 5 min in 5–15 min sta pod mejo |
| Token life funnel | Na launchpad | Deleži uteženi po dnevih, n neutežen | Diploma ni stopnja |

### Odds
| Plošča | Formula, n | Omejitve |
|---|---|---|
| Lottery odds (kartice 2×–1000× in vrstica »All launches«, ista množica) | Lansiranja brez PumpSwapa, utežena po lansiranjih. Osnova: VWAP minut 5–15; vrh: cena, ki drži dve zaporedni minuti s trgovanjem (prva ≥ 50 $). »1 in N« = 1 / utežen delež; 95 % Wilson na Kishevem efektivnem n = (Σw)²/Σw² = 128,6 od 225 merjenih. Točkovna ocena »1 in N« samo od 5 tokenov naprej; pri 1–4 tokenih »k token(s) of n measured« in »rarer than about 1 in {konec CI}«; pri 0 »none of n · at best 1 in X« (velja tudi za Weekly). Zdaj: 2×: 1 in 23 (11 tokenov, CI 11–51); 10×: »1 token of 225 measured«, »rarer than about 1 in 32«; 100× in 1000×: »none of 225«, »at best 1 in 34« | Cene shranjujemo od 2. 12.; malo merjenih; utežena ocena iz enega tokena (bila je 1 in 949) bi bila lažna natančnost |
| Ladder po launchpadih | Neuteženo znotraj launchpada; PumpSwap zadnji, ločen, »after graduation«, ni v »All«. Isto pravilo pod 5 tokeni: »k of n measured« in »rarer than about 1 in X« (npr. letsbonk.fun 10×: »1 of 21 measured«, »rarer than about 1 in 4«; pump.fun 2×: »3 of 93 measured«, »rarer than about 1 in 11«) | – |
| What goes with survival | **Privzeto pump.fun** (n = 241, ever alive 1,7 % strict, 4 od 241); pod tem vsi launchpadi brez PumpSwapa, uteženo (n = 444). Brez razmerij »× gap«. Lastnost, pri kateri en pas zajame ≥ 90 % tokenov (ostali skupaj < 30), je en stavek: top-10 pri pump.fun »above 60%« za vseh 226 z znano vrednostjo, pri vseh lansiranjih 424. Developer share se primerja po pasovih (0 %: 4 od 159; 0–5 %: 0 od 44; > 5 %: n = 6, »no conclusion«). Poudarek: GT Score 40–70 → 3 od 27 kdaj živih proti 1 od 214 pod 40 (strict), označeno kot majhen n in povezava, ne vzrok | Lastnosti so z dneva zajema; povezava ni vzrok; pas pod 30 tokenov brez zaključka |
| Launch hour | Samo pump.fun (zavihek z mešanico launchpadov odstranjen: mešanica se po urah spreminja in sama ustvari razliko) | χ² na neuteženih štetjih |

### Launchpads
| Plošča | Formula, n | Omejitve |
|---|---|---|
| League table | Na launchpad: vzorec, indeksirana lansiranja na dan (povprečje dnevnih zajemov), ever alive, KM 24 h, median lifetime, diploma. Vsota indeksiranih: 42.280/dan. PumpSwap zadnji, »after graduation, not ranked« | Stolpec »Graduated · read ≥ 24 h†«: utežen delež med tokeni, katerih status smo prebrali pri ≥ 24 h (Meteora DBC 89 %, 214/240) |
| Graduation theater | Likvidnost novega poola ob zadnjem branju; tabela »Graduated · all sampled‡« šteje vse vzorčene ne glede na starost, neuteženo (Meteora DBC 301/340) | Ni zgodovine likvidnosti; † in ‡ merita različni skupini, opomba pod tabelo to pove |
| pump.fun → PumpSwap | P(diploma \| pump.fun) × S po diplomi | – |

### Highlights
| Plošča | Formula, n | Omejitve |
|---|---|---|
| Longest-living, Launchpad of the day, Fastest death | Samo lansiranja iz zadnjega dnevnega okna (n = 727) | Fastest death: meja merjenja prikazana |
| Gainers / Losers | `/coins/markets`, isti posnetek kot Overview, »as of« | – |
| Pools | `/onchain/networks/solana/trending_pools`, `/onchain/networks/solana/pools` (h24 volume). Stavek: skupni promet top 10 in DEX, ki ima največ teh poolov | Živo |

### SOL ETF
| Plošča | Formula, n | Omejitve |
|---|---|---|
| Net flow, assets, by fund | SoSoValue `/openapi/v1/etfs/summary-history`, `/etfs/{ticker}/history` | Brezplačni načrt: 30 dni; dan, ko imajo vsi skladi točno 0, je vrzel z besedilom »all 9 funds reported 0 (shown as a gap)«; kopija prejšnjega dne je »not published« |
| Daily memecoin launches | Ista okna kot Overview; povprečje dnevnih zajemov 42.280 | Obnovljeni dnevi podcenijo |

**Manjkajoči dnevi** (preverjeno v surovem odgovoru `out/sosovalue/*.json` z dne 1. 12. in v bazi po zajemu 2. 12.):

| Datum | Dan | Surov odgovor |
|---|---|---|
| 2. 11. | pon | vrstica je; vseh 9 skladov net_inflow = 0, net assets se spreminjajo |
| 3. 11. | tor | enako |
| 4. 11. | sre | enako |
| 17. 11. | tor | enako |
| 18. 11. | sre | enako |
| 25. 11. | sre | enako |
| 26. 11. | čet | vrstice ni: zahvalni dan, borza zaprta |

Nobene vrstice ne izgubimo. Ali je 0 pri vseh skladih res nič pritoka ali neobjavljen dan, iz podatkov ni mogoče
ugotoviti; aplikacija ga prikaže kot vrzel z besedilom »all 9 funds reported 0 (shown as a gap)«, nikoli kot stolpec 0
in ne več kot »not published« (tega ne vemo).

### News
Pravilo (potrdil Matej 3. 12.): naslov ostane, če je v angleščini (brez turških in južnoslovanskih črk, brez
predpone z velikimi črkami, kot je »VIJESTI:«; »BREAKING:« ostane), omenja Solano/SOL, spremljan memecoin (TRUMP
samo kot ticker z velikimi črkami), pump.fun, PumpSwap, Raydium, Meteora, Jupiter ali memecoine, in ni promocija
(presale, price prediction, »best … to buy«, »next 100x«). Koda: `keepNews` v `lib/server/market.ts`.

### Weekly report
Okno: 7 zaprtih dni UTC pred dnem zadnjega dnevnega zajema (zdaj 25. 11.–1. 12.). Vse številke, tudi SOL in
memecoini, se končajo ob 00:00 UTC po zadnjem dnevu (cena iz urnega grafa, memecoini iz dnevnega zapisa pred tem
časom). Primerjava s tednom prej samo, ko sta oba tedna vsaj 80 % iz dnevnega zajema.

### Token report
Živo po istem pravilu kot krivulje (`lib/core/survival-rules.ts`). Pasovi lastnosti: pump.fun za pump.fun token,
sicer vsi launchpadi brez PumpSwapa. Predlogi tokenov: samo lansiranja, vsak token in vsako ime enkrat.

### SOL: »below its 1-year high« in »down on the year«
Preverjeno 3. 12.: cena pred letom (4. 12. 2025) 144,83 $, letni vrh 146,51 $ (15. 1. 2026), zdaj 65,64 $. Obe številki
sta okoli 55 %, ker je bila cena pred letom skoraj na vrhu. Stavek zdaj navaja tudi ceno pred letom.

## Neodvisna preverba (`npx tsx scripts/pulse/audit.ts`)

`audit.ts` ne uvozi ničesar iz `lib/core`, `weights.ts` ali `workspace.ts`. Pravilo, uteži in Kaplan–Meier so
napisani znova s preprostimi zankami (predpone vsot, binarno iskanje) neposredno iz tabel `pools`, `lifetime_fetch`
in `ohlcv_minutes`, nato primerjani s tem, kar kaže stran.

Izpis 3. 12. 2026 (`npx tsx scripts/pulse/audit.ts --page http://localhost:3001`; krog 2: loterija, kartice, vrstica »All launches« in Weekly, povprečja lastnosti po skupinah; krog 3–4: besedilo loterije (kartice, vse vrstice ladderja, Weekly) in lastnosti na živih straneh):

| Number | Page | Independent | Difference |
|---|---:|---:|---:|
| strict: ever alive, new launches, weighted (%) | 2.86% | 2.86% | -0.000 |
| strict: alive at 1 h (KM, %) | 2.44% | 2.44% | -0.000 |
| strict: alive at 24 h (KM, %) | 0.44% | 0.44% | -0.000 |
| strict: alive at 24 h if alive at 1 h (%, Survival headline) | 18.10% | 18.10% | -0.000 |
| strict: (small column) vs launch (×) | 41.00× | 41.00× | 0.000 |
| strict: median lifetime, ever alive (KM, h) | 5.14 h | 5.14 h | 0.000 |
| strict: (info) plain median among dead only (h) | – | 1.40 h | – |
| strict: deaths observed, new launches | 69 | 69 | 0 |
| strict: ever alive, new launches (pools) | 85 | 85 | 0 |
| strict: pump.fun never alive (%) | 97.13% | 97.13% | 0.000 |
| strict: sample today, n (Overview) | 727 | 727 | 0 |
| strict: sample today, alive 1 h (pools) | 22 | 22 | 0 |
| strict: sample today, alive 1 h weighted (%) | 2.06% | 2.06% | 0.000 |
| default: ever alive, new launches, weighted (%) | 10.39% | 10.39% | -0.000 |
| default: alive at 1 h (KM, %) | 6.78% | 6.78% | 0.000 |
| default: alive at 24 h (KM, %) | 1.35% | 1.35% | 0.000 |
| default: alive at 24 h if alive at 1 h (%, Survival headline) | 19.91% | 19.91% | 0.000 |
| default: (small column) vs launch (×) | 14.74× | 14.74× | -0.000 |
| default: median lifetime, ever alive (KM, h) | 1.95 h | 1.95 h | 0.000 |
| default: (info) plain median among dead only (h) | – | 0.81 h | – |
| default: deaths observed, new launches | 312 | 312 | 0 |
| default: ever alive, new launches (pools) | 352 | 352 | 0 |
| default: pump.fun never alive (%) | 90.47% | 90.47% | 0.000 |
| default: sample today, n (Overview) | 727 | 727 | 0 |
| default: sample today, alive 1 h (pools) | 60 | 60 | 0 |
| default: sample today, alive 1 h weighted (%) | 6.61% | 6.61% | 0.000 |
| launches indexed, latest daily capture (Overview) | 41,180 | 41,180 | 0 |
| launches indexed / day, mean of daily captures (League sum) | 42,280 | 42,280 | 0 |
| launches indexed / day, mean (SOL ETF page) | 42,280 | 42,280 | 0 |
| lottery: with prices, new launches (pools) | 749 | 749 | 0 |
| lottery: measured (traded in minutes 5–15) | 225 | 225 | 0 |
| lottery 2×: tokens that got there | 11 | 11 | 0 |
| lottery 2×: 1 in N (weighted) | 1 in 22.8 | 1 in 22.8 | 0.000 |
| lottery 2×: best case 1 in N (CI end) | 1 in 10.6 | 1 in 10.6 | 0.000 |
| lottery 10×: tokens that got there | 1 | 1 | 0 |
| lottery 10×: 1 in N (weighted) | 1 in 949.0 | 1 in 949.0 | 0.000 |
| lottery 10×: best case 1 in N (CI end) | 1 in 32.2 | 1 in 32.2 | 0.000 |
| lottery 100×: tokens that got there | 0 | 0 | 0 |
| lottery 100×: 1 in N (weighted) | – | – | – |
| lottery 100×: best case 1 in N (CI end) | 1 in 34.5 | 1 in 34.5 | 0.000 |
| lottery 1000×: tokens that got there | 0 | 0 | 0 |
| lottery 1000×: 1 in N (weighted) | – | – | – |
| lottery 1000×: best case 1 in N (CI end) | 1 in 34.5 | 1 in 34.5 | 0.000 |
| weekly lottery: measured | 74 | 74 | 0 |
| weekly lottery 10×: tokens that got there | 1 | 1 | 0 |
| lottery: effective n of the weights | 128.6 | 128.6 | 0.000 |
| lottery: default page equals strict page (10× 1 in N) | 1 in 949.0 | 1 in 949.0 | 0.000 |
| strict: traits pump.fun, average ever alive (%) | 1.66% | 1.66% | 0.000 |
| strict: traits pump.fun, n | 241 | 241 | 0 |
| strict: traits pump.fun, top10 Under 30% (%) | – | – | – |
| strict: traits pump.fun, top10 Under 30% (n) | 0 | 0 | 0 |
| strict: traits pump.fun, top10 30–60% (%) | – | – | – |
| strict: traits pump.fun, top10 30–60% (n) | 0 | 0 | 0 |
| strict: traits pump.fun, top10 Over 60% (%) | 1.77% | 1.77% | 0.000 |
| strict: traits pump.fun, top10 Over 60% (n) | 226 | 226 | 0 |
| strict: traits pump.fun, dev 0% (%) | 2.52% | 2.52% | 0.000 |
| strict: traits pump.fun, dev 0% (n) | 159 | 159 | 0 |
| strict: traits pump.fun, dev 0–5% (%) | 0.00% | 0.00% | 0.000 |
| strict: traits pump.fun, dev 0–5% (n) | 44 | 44 | 0 |
| strict: traits pump.fun, dev Over 5% (%) | 0.00% | 0.00% | 0.000 |
| strict: traits pump.fun, dev Over 5% (n) | 6 | 6 | 0 |
| strict: traits pump.fun, gt Under 40 (%) | 0.47% | 0.47% | 0.000 |
| strict: traits pump.fun, gt Under 40 (n) | 214 | 214 | 0 |
| strict: traits pump.fun, gt 40–70 (%) | 11.11% | 11.11% | 0.000 |
| strict: traits pump.fun, gt 40–70 (n) | 27 | 27 | 0 |
| strict: traits pump.fun, gt 70 or higher (%) | – | – | – |
| strict: traits pump.fun, gt 70 or higher (n) | 0 | 0 | 0 |
| strict: traits all launches, average ever alive (%) | 1.80% | 1.80% | 0.000 |
| strict: traits all launches, n | 444 | 444 | 0 |
| strict: traits all launches, top10 Under 30% (%) | – | – | – |
| strict: traits all launches, top10 Under 30% (n) | 0 | 0 | 0 |
| strict: traits all launches, top10 30–60% (%) | 0.00% | 0.00% | 0.000 |
| strict: traits all launches, top10 30–60% (n) | 1 | 1 | 0 |
| strict: traits all launches, top10 Over 60% (%) | 1.92% | 1.92% | 0.000 |
| strict: traits all launches, top10 Over 60% (n) | 424 | 424 | 0 |
| strict: traits all launches, dev 0% (%) | 2.54% | 2.54% | 0.000 |
| strict: traits all launches, dev 0% (n) | 298 | 298 | 0 |
| strict: traits all launches, dev 0–5% (%) | 0.00% | 0.00% | 0.000 |
| strict: traits all launches, dev 0–5% (n) | 55 | 55 | 0 |
| strict: traits all launches, dev Over 5% (%) | 3.14% | 3.14% | 0.000 |
| strict: traits all launches, dev Over 5% (n) | 41 | 41 | 0 |
| strict: traits all launches, gt Under 40 (%) | 0.53% | 0.53% | 0.000 |
| strict: traits all launches, gt Under 40 (n) | 313 | 313 | 0 |
| strict: traits all launches, gt 40–70 (%) | 10.65% | 10.65% | 0.000 |
| strict: traits all launches, gt 40–70 (n) | 131 | 131 | 0 |
| strict: traits all launches, gt 70 or higher (%) | – | – | – |
| strict: traits all launches, gt 70 or higher (n) | 0 | 0 | 0 |
| default: traits pump.fun, average ever alive (%) | 7.05% | 7.05% | 0.000 |
| default: traits pump.fun, n | 241 | 241 | 0 |
| default: traits pump.fun, top10 Under 30% (%) | – | – | – |
| default: traits pump.fun, top10 Under 30% (n) | 0 | 0 | 0 |
| default: traits pump.fun, top10 30–60% (%) | – | – | – |
| default: traits pump.fun, top10 30–60% (n) | 0 | 0 | 0 |
| default: traits pump.fun, top10 Over 60% (%) | 7.52% | 7.52% | 0.000 |
| default: traits pump.fun, top10 Over 60% (n) | 226 | 226 | 0 |
| default: traits pump.fun, dev 0% (%) | 8.81% | 8.81% | 0.000 |
| default: traits pump.fun, dev 0% (n) | 159 | 159 | 0 |
| default: traits pump.fun, dev 0–5% (%) | 4.55% | 4.55% | 0.000 |
| default: traits pump.fun, dev 0–5% (n) | 44 | 44 | 0 |
| default: traits pump.fun, dev Over 5% (%) | 16.67% | 16.67% | 0.000 |
| default: traits pump.fun, dev Over 5% (n) | 6 | 6 | 0 |
| default: traits pump.fun, gt Under 40 (%) | 4.67% | 4.67% | 0.000 |
| default: traits pump.fun, gt Under 40 (n) | 214 | 214 | 0 |
| default: traits pump.fun, gt 40–70 (%) | 25.93% | 25.93% | 0.000 |
| default: traits pump.fun, gt 40–70 (n) | 27 | 27 | 0 |
| default: traits pump.fun, gt 70 or higher (%) | – | – | – |
| default: traits pump.fun, gt 70 or higher (n) | 0 | 0 | 0 |
| default: traits all launches, average ever alive (%) | 7.88% | 7.88% | 0.000 |
| default: traits all launches, n | 444 | 444 | 0 |
| default: traits all launches, top10 Under 30% (%) | – | – | – |
| default: traits all launches, top10 Under 30% (n) | 0 | 0 | 0 |
| default: traits all launches, top10 30–60% (%) | 0.00% | 0.00% | 0.000 |
| default: traits all launches, top10 30–60% (n) | 1 | 1 | 0 |
| default: traits all launches, top10 Over 60% (%) | 8.39% | 8.39% | 0.000 |
| default: traits all launches, top10 Over 60% (n) | 424 | 424 | 0 |
| default: traits all launches, dev 0% (%) | 9.22% | 9.22% | 0.000 |
| default: traits all launches, dev 0% (n) | 298 | 298 | 0 |
| default: traits all launches, dev 0–5% (%) | 5.55% | 5.55% | -0.000 |
| default: traits all launches, dev 0–5% (n) | 55 | 55 | 0 |
| default: traits all launches, dev Over 5% (%) | 20.48% | 20.48% | 0.000 |
| default: traits all launches, dev Over 5% (n) | 41 | 41 | 0 |
| default: traits all launches, gt Under 40 (%) | 5.10% | 5.10% | 0.000 |
| default: traits all launches, gt Under 40 (n) | 313 | 313 | 0 |
| default: traits all launches, gt 40–70 (%) | 27.27% | 27.27% | 0.000 |
| default: traits all launches, gt 40–70 (n) | 131 | 131 | 0 |
| default: traits all launches, gt 70 or higher (%) | – | – | – |
| default: traits all launches, gt 70 or higher (n) | 0 | 0 | 0 |

all compared numbers match (tolerance 0.01 for %, h and ×; 0.1 % for "1 in N" and effective n; 0.5 for counts)

```
Lottery wording (fewer than 5 tokens: no "1 in N"):
  /odds 2×: point estimate: expect "1 in 23" → on the page
  /odds 10×: 1 token(s), no point estimate: expect "1 token of 225 measured" + "rarer than about 1 in 32" → on the page
  /odds 100×: none: expect "none of 225" + "at best 1 in 34" → on the page
  /odds 1000×: none: expect "none of 225" + "at best 1 in 34" → on the page
  /odds ladder bags-fm 2×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder bags-fm 10×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder bags-fm 100×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder bags-fm 1000×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder letsbonk-fun 2×: 1 of 21, no point estimate: expect "1 of 21 measured" + "rarer than about 1 in 4" → on the page
  /odds ladder letsbonk-fun 10×: 1 of 21, no point estimate: expect "1 of 21 measured" + "rarer than about 1 in 4" → on the page
  /odds ladder letsbonk-fun 100×: none: expect "none of 21" + "at best 1 in 6" → on the page
  /odds ladder letsbonk-fun 1000×: none: expect "none of 21" + "at best 1 in 6" → on the page
  /odds ladder meteora-dbc 2×: point estimate: expect "1 in 9" → on the page
  /odds ladder meteora-dbc 10×: none: expect "none of 62" + "at best 1 in 17" → on the page
  /odds ladder meteora-dbc 100×: none: expect "none of 62" + "at best 1 in 17" → on the page
  /odds ladder meteora-dbc 1000×: none: expect "none of 62" + "at best 1 in 17" → on the page
  /odds ladder pump-fun 2×: 3 of 93, no point estimate: expect "3 of 93 measured" + "rarer than about 1 in 11" → on the page
  /odds ladder pump-fun 10×: none: expect "none of 93" + "at best 1 in 25" → on the page
  /odds ladder pump-fun 100×: none: expect "none of 93" + "at best 1 in 25" → on the page
  /odds ladder pump-fun 1000×: none: expect "none of 93" + "at best 1 in 25" → on the page
  /odds ladder pumpswap 2×: point estimate: expect "1 in 5" → on the page
  /odds ladder pumpswap 10×: point estimate: expect "1 in 36" → on the page
  /odds ladder pumpswap 100×: none: expect "none of 181" + "at best 1 in 48" → on the page
  /odds ladder pumpswap 1000×: none: expect "none of 181" + "at best 1 in 48" → on the page
  /odds ladder raydium-launchlab 2×: none: expect "none of 23" + "at best 1 in 7" → on the page
  /odds ladder raydium-launchlab 10×: none: expect "none of 23" + "at best 1 in 7" → on the page
  /odds ladder raydium-launchlab 100×: none: expect "none of 23" + "at best 1 in 7" → on the page
  /odds ladder raydium-launchlab 1000×: none: expect "none of 23" + "at best 1 in 7" → on the page
  /weekly weekly 10×: 1 token(s), no point estimate: expect "Odds: 1 token of 74 measured new tokens reached 10×" + "rarer than about 1 in 10" → on the page
  /odds traits pump.fun top10: one band, one sentence: expect "At launch almost every pump.fun token has its top 10 holders above 60%, so this trait cannot separate survivors (n=226)" → on the page
  /odds traits pump.fun dev: compared by band: expect  → on the page
  /odds traits pump.fun gt: compared by band: expect  → on the page
  /odds traits pump.fun: GT Score insight: expect "3 of 27 pump.fun tokens with a GT Score of 40–70 were ever alive (strict), against 1 of 214 with a GT Score under 40" + "A correlation, not a cause" → on the page
  /odds traits all launches top10: one band, one sentence: expect "At launch almost every new token has its top 10 holders above 60%, so this trait cannot separate survivors (n=424)" → on the page
  /odds traits all launches dev: compared by band: expect  → on the page
  /odds traits all launches gt: compared by band: expect  → on the page
  the pages say exactly this
```

## Preveri sam (15 tokenov)

Naključni izbor (seme 20261203): 5 nikoli živih, 5 umrlih in 5 živih ob zadnjem branju (stroga definicija). Odpri minutni graf poola na GeckoTerminalu: zadnje pravo trgovanje (zadnja minuta, ko je v 24 h še dovolj prometa in v uri še vsaj 1/24 praga) naj se ujema s časom v tabeli. »Alive at X h« pomeni živ ob našem zadnjem branju (2. 12. okoli 18:30 UTC), ne danes. Pri diplomiranih tokenih je dodan še pool, v katerega so se preselili; minute obeh štejemo skupaj.

| # | Group | Token | Launchpad | Launched (UTC) | Strict | Default | Pool on GeckoTerminal |
|---|---|---|---|---|---|---|---|
| 1 | never alive | ANI | letsbonk-fun | 2026-11-29 15:49 | never | never | [pool](https://www.geckoterminal.com/solana/pools/HM9o88TVbaUaZ7fNeWgVzLE38jME65WziFBJpkN21os5) |
| 2 | never alive | ROCKER | letsbonk-fun | 2026-11-27 01:26 | never | never | [pool](https://www.geckoterminal.com/solana/pools/7VDkzUw5L4xT5rH1zZQ75BhDiejC5HkRwpybTb5dJBDm) |
| 3 | never alive | NEEFLU | pump-fun | 2026-12-01 02:37 | never | never | [pool](https://www.geckoterminal.com/solana/pools/9qC8xnT9sd6R6RTrsRCgqhvcHbcBpnP88P34sRovxjx1) |
| 4 | never alive | VICE | raydium-launchlab | 2026-11-30 19:19 | never | never | [pool](https://www.geckoterminal.com/solana/pools/VmdgAh2qfKiCaRabMuPpg9kDNBx2etkpuFzTc2NkQty) |
| 5 | never alive | RLB | moonit | 2026-11-30 18:00 | never | never | [pool](https://www.geckoterminal.com/solana/pools/Gb6HNx4idJLR5Z8drK1LG8oTSNrcQTmBDgQHjoe14y4a) |
| 6 | died (strict) | READ | meteora-dbc | 2026-11-30 21:11 | last real trade 26 min after launch | last real trade 26 min after launch | [pool](https://www.geckoterminal.com/solana/pools/6CkvgWaWgvFUiS6bPAqMhtxiPNLAHLDjob9HV4bMHo7u) · [graduated pool](https://www.geckoterminal.com/solana/pools/9wsj2iUeFR8ThvqaP8W1CkGq91AidYLZT6hYGTdRVfbJ) |
| 7 | died (strict) | PRUV | raydium-launchlab | 2026-11-24 16:26 | last real trade 9.7 h after launch | last real trade 9.7 h after launch | [pool](https://www.geckoterminal.com/solana/pools/AVfEvLfzG5E9YEq5e5Lh4Dg4Bnup7P4DBmDsHyoKSS5y) |
| 8 | died (strict) | Bonketta | letsbonk-fun | 2026-11-27 17:30 | last real trade 43 min after launch | last real trade 1.5 h after launch | [pool](https://www.geckoterminal.com/solana/pools/5gKCVXrJRr1uEHgP5tzmGw4e3GnpEXdGc1nyjntBoKqf) |
| 9 | died (strict) | black | pump-fun | 2026-11-24 09:51 | last real trade 2.4 h after launch | last real trade 21.7 h after launch | [pool](https://www.geckoterminal.com/solana/pools/6GLN82B315dmofndsdeSFJ42ciVktD1LiikzwhGbJGoo) |
| 10 | died (strict) | USEFUL | raydium-launchlab | 2026-11-24 16:02 | last real trade 33 min after launch | last real trade 3.4 h after launch | [pool](https://www.geckoterminal.com/solana/pools/AdFryykzCWZz4TjPYVwRUUZRTEqnj2w3WpLBru4gC7fK) |
| 11 | alive at last read (strict) | XWRAPPED | bags-fm | 2026-12-02 18:06 | alive at 0.5 h | alive at 0.5 h | [pool](https://www.geckoterminal.com/solana/pools/9QvoAGw7fiYwqZgX3zuyv4nXrRQNeNEenL9aqnyXN3BP) |
| 12 | alive at last read (strict) | DEGENKIT | pump-fun | 2026-12-02 14:02 | alive at 4.5 h | alive at 4.5 h | [pool](https://www.geckoterminal.com/solana/pools/GmzebiGxsiGYGuM98vEKqrGZ6ji9grGgsdBkXG7qMMSB) |
| 13 | alive at last read (strict) | AICOIN | raydium-launchlab | 2026-12-02 15:15 | alive at 3.3 h | alive at 3.3 h | [pool](https://www.geckoterminal.com/solana/pools/CsvyisLW7QDq43EBBnZ6AEawT4k5Zg8DJUoDGr5AAaL2) |
| 14 | alive at last read (strict) | Uni | letsbonk-fun | 2026-12-01 15:10 | alive at 17.2 h | alive at 17.2 h | [pool](https://www.geckoterminal.com/solana/pools/9dX1ExgtyqkhyaeFtJMSjwAdpKAqYcDLnsLNoXKh7zA4) |
| 15 | alive at last read (strict) | Warren | letsbonk-fun | 2026-12-01 23:17 | alive at 19.0 h | alive at 19.0 h | [pool](https://www.geckoterminal.com/solana/pools/9HA5TEV9ais9wYC4EapfU1yFrSvdWn8zmNKCA7oDhG3K) · [graduated pool](https://www.geckoterminal.com/solana/pools/3xwCGDWimy9xYBiWBbjwfhsSMsVbVdGMFeapBBbve391) |
