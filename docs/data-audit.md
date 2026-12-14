> Working notes from development (dated). The app no longer shows SOL ETF data; see README for the current scope.

# Revizija podatkov Solankos

Stanje 4. 12. 2026, drugi krog: **samo dnevni zajemi** in **pravilo najmanj 5 živih** (prej istega dne: utež po straneh
in pravilo za »best launchpad«; pred tem 3. 12.). Lokalna baza (`data/pulse.sqlite`) ima 3.266 poolov: 1.240 iz enkratne
obnove 23.–30. 11. (shranjeni, v nobeni številki) in 2.026 iz dveh dnevnih zajemov (1. in 2. 12.), ki dajeta vse
številke. Številke spodaj so iz predpomnilnika (`workspace_cache`), ki ga zgradi `scripts/pulse/cache.ts`. Neodvisna
preverba je `scripts/pulse/audit.ts` (izpis na koncu). Produkcija ima en do dva dnevna zajema več, zato so njene
krivulje daljše.

## Skupna pravila (veljajo za vse plošče)

| Pojem | Definicija |
|---|---|
| **Kateri zajemi** (4. 12.) | Vse številke samo iz dnevnega zajema (od 1. 12.) in catch-upov za zamujeni dan (`HEADLINE_KINDS` v `scripts/pulse/workspace.ts`; graduacije in »sampled« na Launchpads po istem pravilu v SQL). Enkratna obnova 23.–30. 11. ostane shranjena, a ni v nobeni številki: brala je poole 1–7 dni po nastanku, ko jih indeks ne kaže več enako kot ob rojstvu, in vse tri napake v utežeh so izvirale iz nje. Premiki ob izklopu (lokalno, strict): ever alive 2,2 → 2,2 %, 1 h 1,76 → 1,80 %, Bags default ever alive 37,2 → 5,4 %, LaunchLab strict 6,1 → 3,0 %. Na strani Method: »first-week rebuild … not used for any number«. |
| **Najmanj 5 živih** (4. 12., `MIN_ALIVE` v `lib/core/best.ts`) | Točka krivulje, stolpec 1 h/24 h/3 d/7 d, median lifetime, »alive 24 h if alive 1 h«, delež »alive at 1 h« (Overview, Weekly), »alive at 24 h« (Degen) in točke pump.fun → PumpSwap so prikazani samo, če je pri tisti starosti vsaj 5 vzorčenih tokenov še živih in opazovanih. Sicer kartica pokaže »–« in »too few tokens observed this long yet (k so far)«. Krivulja se konča pri zadnji taki uri (živih je s časom samo manj, zato je to rez); pod grafom piše »observed for X hours/days so far«. Koš kill zone, pri katerega začetku je manj kot 5 živih, je črtkan »not yet«. Mediana se pokaže, če ima pri svoji starosti vsaj 5 živih. Ista 5 kot pri »best launchpad« in loteriji. |
| **Lansiranje** | Pool na launchpadu pump.fun, Meteora DBC, Bags, Raydium LaunchLab, LetsBonk ali Moonit. **PumpSwap ni lansiranje**: njegovi pooli so diplomirani pump.fun tokeni, njihova ura teče od diplome. PumpSwap je prikazan samo »after graduation« (krivulja na Survival, pump.fun → PumpSwap, Graduation theater) in ni nikoli razvrščen med launchpade. |
| **Okno zajema** | Dnevni zajem: 24 h pred zagonom zajema (okoli 18:00 UTC), ključ = dan zajema (UTC). Obnova in catch-up: 24-urni rezi pred zagonom; shranjeni pooli jih ne ločijo (ključ je dan nastanka, ki rez prereže ob polnoči in na en dan postavi dva reza), zato utež bere število vzorčenih strani iz velikosti vzorca (`scripts/pulse/sample.ts`). |
| **Indeksirana lansiranja** | Število strani CoinGecko indeksa za launchpad v oknu × 20 (`/onchain/pools/megafilter`, `pool_created_hour_min/max`). Ena funkcija (`launchWindows` v `scripts/pulse/weights.ts`) za Overview, League table, SOL ETF in Degen Index. |
| **Utež** | Od 4. 12.: vsak pool šteje za *strani okna / vzorčene strani okna* svojega launchpada (sistematično vzorčenje po straneh), krat shranjeni / merjeni pooli skupine. Dnevno okno: vzorčene strani = različne `sample_page` tistega dne; obnova in catch-up: ⌈vzorec / 20⌉ strani, največ vse (pump.fun 3, PumpSwap 2, ostali 1 pri obnovi). Prej (do 3. 12.): *indeksirana lansiranja / shranjeni pooli*; rez obnove, prerezan ob polnoči, je obema deloma dal vsa lansiranja, zato sta 2 LaunchLab tokena (od 20 na strani, ostali že shranjeni) nosila po 360 lansiranj in en sam je naredil točko pri 3 d (7,1 % strict v produkciji). Glavne številke so utežene, zato pump.fun šteje toliko, kolikor dejansko lansira (okoli 37.000 od 41.000 na dan). Število poolov (n) je vedno neuteženo. |
| **Živ (na minuti s trgovanjem)** | V 24 h do te minute: promet ≥ V in ≥ T minut s trgovanjem; v uri do te minute promet ≥ V/24. Privzeta: V = 500 $, T = 10. Stroga: V = 5.000 $, T = 25. Kupcev v minutnih svečah ni videti. |
| **Zadnje pravo trgovanje** | Zadnja minuta, ko velja »živ« (+60 s). Če je bila v zadnjih 6 h pred branjem, je token še živ (cenzuriran). |
| **Ever alive** | Token je bil vsaj enkrat živ. Utežen delež. |
| **Median lifetime** (en izraz, ena definicija) | Med tokeni, ki so bili kdaj živi: starost, pri kateri jih je polovica mrtvih, po Kaplan–Meierju (še živi štejejo kot živi do branja), uteženo. Isto na Survival, Overview (Insight), League table in Weekly. |
| **Meja merjenja** | Ker se posli štejejo kot minute s trgovanjem, mora token imeti vsaj T minut s trgovanjem, preden šteje za živega. Smrti pred približno T minutami (10 oz. 25 min) ni mogoče videti; take tokene štejemo za »nikoli živ«. |
| **Interval** | Wilson 95 %; pri uteženih deležih na efektivnem n (Kish: (Σw)²/Σw²). |
| **»Best launchpad«** (pravilo 4. 12., `lib/core/best.ts`) | Launchpad je imenovan kot najboljši samo, če za deležem stoji ≥ 5 tokenov (živih v tisti uri oz. kdaj živih), je stanje znano za ≥ 20 tokenov (umrli prej ali opazovani vsaj toliko časa) in nobeno okno zajema ne nosi več kot polovice uteži živih tokenov. Od drugega kroga 4. 12. (`pickBest`): med launchpadi z ≥ 5 tokeni za deležem se vzame tisti z **najvišjim** deležem in se imenuje samo, če izpolni še ostala pogoja; nižji se namesto njega nikoli ne imenuje (z dvema dnevnima oknoma v tednu je Meteora DBC, 33 % kdaj živih, padla na pogoju okna, in »best« bi postal LetsBonk z 9 %). Sicer stavek pove, da je tokenov premalo. Velja za Survival (3 d), Highlights (Launchpad of the day; eno okno), Weekly (Best launchpad; štetje k od n) in Launchpads (največ kdaj živih). |

## Plošče

### Overview (vstopna stran, od 4. 12. po Designovem osnutku »SP Home v2«; številke iz osnutka niso uporabljene)
| Plošča | Kaj prikazuje | Vir | Formula, n | Omejitve |
|---|---|---|---|---|
| Hero | »Every memecoin has a half-life.«, vnos naslova → Token report, trije koraki | `survival:<def>` | Število tokenov = vsi vzorčeni iz dnevnih zajemov (zdaj 2.026) | – |
| Kartica pump.fun | Krivulja pump.fun (KM, uteženo) in »Of pump.fun tokens still alive at A, X% were still alive at B« | `survival:<def>` | Horizonti 1, 3, 6, 12, 24 h, 2, 3, 7 d z ≥ 5 živimi; B = največji, A = 24 h, če je B ≥ 3 d, sicer 1 h; n = živi pri A. Zdaj strict 1 → 6 h: 54,8 % (n = 11), default 1 → 12 h: 47,1 % (n = 35). Os se konča pri B, pod njo »observed for X so far« | Brez fiksnih 14 d/21 d |
| Today's sample | Zadnji dnevni zajem, lansiranja, stari ≥ 1 h ob zadnjem branju: never had a real market / had one and died / still alive | `overview:<def>` (`cohort.today`) | Uteženo; strict 97,2 / 2,1 / 0,6 % (7 živih), default 91,0 / 5,7 / 3,4 %; n = 727 od ~41.180 indeksiranih | »Still alive« kot delež samo z ≥ 5 živimi |
| Market trak | SOL, Solana memecoins, SOL ETF net flow, stablecoins on Solana; vsak odpre svojo stran (`/market#…`, `/etf`) | Kot na Market | – | – |
| Survival | Median lifetime med kdaj živimi (KM) in histogram kill zone | `survival:<def>` | Koši brez 5 živih na začetku niso prikazani (os samo do opazovanega); pod mejo merjenja šrafirani | – |
| Odds | 10× in lestvica 2×–1.000×, vse lansiranja brez PumpSwapa, uteženo | `odds:<def>` | `lotteryText`: od 5 tokenov »1 in N«, sicer »k of n measured, at best about 1 in X« ali »none of n«; osnova = cena v minutah 5–15 | Stolpec samo pri »1 in N« |
| Launchpads | Alive at 24 h po launchpadu (točka krivulje), PumpSwap izključen z oznako | `survival:<def>` | »–« in »(k so far)« pod 5 živimi; najboljši samo po `pickBest`; brez ocen A–F | Zdaj noben launchpad nima 5 živih pri 24 h |
| Today's lifespans | Trije najdlje živi (vsi dnevni zajemi) in trije najhitreje umrli (zadnji dnevni vzorec) | `highlights:<def>` (`longestList`, `fastestList`) | Diplomiran pump.fun = »pump.fun (graduated)«; meja merjenja izpisana | – |
| Highlights | Top 4 po 24 h spremembi med 150 najbolj trgovanimi memecoini | `/coins/markets` (5 min) | Starost tokena izpuščena (zahtevala bi klic na kovanec) | – |
| SOL ETF | Zadnjih 14 dni neto pritoka, vrzeli šrafirane, stavek z memecoini (24 h) | `etf`, `/coins/categories` | Dan z vsemi 0 = vrzel | – |
| Weekly report | Ever alive, alive at 1 h, median lifetime, best launchpad | `weekly:<def>` | »last 7 closed days, updated daily« | Kot Weekly |
| Method trak | »A token counts as alive while it has real volume and trades over the past 24 h — see Method.« | – | – | – |

Od 5. 12. je Overview tudi po izgledu zvest Designu (barve, mere, pisave »SP Home v2«, samo ta stran): obroba heroja
se pretaka (pri prefers-reduced-motion mirna), kartica pump.fun lebdi in kaže samo naslov, veliko številko, »k of n · 95% CI«,
graf in »Open survival«, pojasnila so v »i«. Graf kartice je v enotah naslova: 100 % pri A, nato k / n pri vsaki uri do B
(vsaka točka s k ≥ 5; audit.ts preveri vsako). Trak »Today's sample«: tri barve, velike številke, tehnična vrstica v »i«.
Logotipi: iz odgovorov, ki jih že kličemo (`/coins/markets` »image«, Token Info »image_url«, pooli z `include=base_token`);
za vzorčene žetone zajem shrani `image_url` v `pools.token_image` (brez novega klica; žetoni pred 5. 12. ga nimajo);
brez slike ali »missing.png« krog s prvo črko. SOL nima slike v nobenem odgovoru, ki ga kličemo.

Izbira definicije in teme je od 4. 12. samo v sidebarju (odprt: vedno vidna; zložen: za zobnikom); strani kažejo le oznako »Strict/Default definition«.

### Market (prej spodnji del Overviewa)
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
| Ever alive, Alive 1 h/24 h/7 d | Lansiranja, utežena, samo dnevni zajemi | Ever alive 2,2 % (strict) / 8,1 % (default); KM 1 h 1,80 % / 5,05 %; 24 h »–« (2 oz. 4 živi: »too few tokens observed this long yet«); n = 1.506 lansiranj (z obnovo, isti dan: 2,2 / 8,8; 1,76 / 5,46; 0,17 / 1,04, n = 2.466) | Lokalno opazovani največ 38 h; produkcija več |
| Median lifetime | KM mediana med kdaj živimi, utežena | 1,6 h (strict) / 1,4 h (default); z obnovo 3,1 h / 1,4 h | »–«, če pri mediani ni vsaj 5 živih |
| Alive 1 h → alive 24 h (naslov) | P(živ 24 h \| živ 1 h) = S(24 h) / S(1 h), uteženo | Lokalno »–« (pri 24 h 2 oz. 4 živi); z obnovo je bilo 9,6 % / 19,1 %, samo dnevni brez pravila bi bilo 20,2 % / 25,6 % | Množitelj (÷ P(živ 24 h)) je po definiciji 1/S(1 h); samo siv stolpec »vs launch« |
| Krivulje po launchpadih | KM na launchpad (utežen po oknih), do zadnje ure z ≥ 5 živimi | Vse lansiranja: do 17 h (strict) oz. 23 h (default), »observed for 38 hours so far«. Raydium LaunchLab strict: ever 3,0 %, 1 h 3,0 % (z obnovo 6,1 / 4,5). Stavek pri 3 d: »no launchpad has 5 sampled tokens still alive at 3 days yet« | PumpSwap: ura od diplome. Krivulja pri 1 h nikoli nad ever alive; audit.ts to preveri za vsak launchpad |
| Kill zone | Čas smrti kdaj živih, utežen delež na koš | Koši pod mejo merjenja so šrafirani (»below floor«), delno pod mejo zbledeli; koši brez 5 živih na začetku črtkani »not yet« | Strict: < 5 min in 5–15 min sta pod mejo |
| Token life funnel | Na launchpad | Deleži uteženi po dnevih, n neutežen | Diploma ni stopnja |

### Odds
| Plošča | Formula, n | Omejitve |
|---|---|---|
| Lottery odds (kartice 2×–1000× in vrstica »All launches«, ista množica) | Lansiranja brez PumpSwapa, utežena po lansiranjih. Osnova: VWAP minut 5–15; vrh: cena, ki drži dve zaporedni minuti s trgovanjem (prva ≥ 50 $). »1 in N« = 1 / utežen delež; 95 % Wilson na Kishevem efektivnem n = (Σw)²/Σw² = 128,6 od 225 merjenih. Točkovna ocena »1 in N« samo od 5 tokenov naprej; pri 1–4 tokenih »k token(s) of n measured« in »at best about 1 in {konec CI}«; pri 0 »none of n · at best 1 in X« (velja tudi za Weekly). Zdaj: 2×: 1 in 23 (11 tokenov, CI 11–51); 10×: »1 token of 225 measured«, »at best about 1 in 32«; 100× in 1000×: »none of 225«, »at best 1 in 34« | Cene shranjujemo od 2. 12.; malo merjenih; utežena ocena iz enega tokena (bila je 1 in 949) bi bila lažna natančnost |
| Ladder po launchpadih | Neuteženo znotraj launchpada; PumpSwap zadnji, ločen, »after graduation«, ni v »All«. Isto pravilo pod 5 tokeni: »k of n measured« in »at best about 1 in X« (npr. letsbonk.fun 10×: »1 of 21 measured«, »at best about 1 in 4«; pump.fun 2×: »3 of 93 measured«, »at best about 1 in 11«) | – |
| What goes with survival | **Privzeto pump.fun** (n = 241, ever alive 1,7 % strict, 4 od 241); pod tem vsi launchpadi brez PumpSwapa, uteženo (n = 444). Brez razmerij »× gap«. Lastnost, pri kateri en pas zajame ≥ 90 % tokenov (ostali skupaj < 30), je en stavek: top-10 pri pump.fun »above 60%« za vseh 226 z znano vrednostjo, pri vseh lansiranjih 424. Developer share se primerja po pasovih (0 %: 4 od 159; 0–5 %: 0 od 44; > 5 %: n = 6, »no conclusion«). Poudarek: GT Score 40–70 → 3 od 27 kdaj živih proti 1 od 214 pod 40 (strict), označeno kot majhen n in povezava, ne vzrok | Lastnosti so z dneva zajema; povezava ni vzrok; pas pod 30 tokenov brez zaključka |
| Launch hour | Samo pump.fun (zavihek z mešanico launchpadov odstranjen: mešanica se po urah spreminja in sama ustvari razliko) | χ² na neuteženih štetjih |

### Launchpads
| Plošča | Formula, n | Omejitve |
|---|---|---|
| League table | Na launchpad: vzorec, indeksirana lansiranja na dan (povprečje dnevnih zajemov), ever alive, KM 24 h, median lifetime, diploma. Vsota indeksiranih: 42.280/dan. PumpSwap zadnji, »after graduation, not ranked« | Stolpec »Graduated · read ≥ 24 h†«: utežen delež med tokeni, katerih status smo prebrali pri ≥ 24 h (Meteora DBC 89 %, 214/240) |
| Graduation theater | Likvidnost novega poola ob zadnjem branju; tabela »Graduated · all sampled‡« šteje vse vzorčene iz dnevnih zajemov ne glede na starost, neuteženo (Meteora DBC 178/200; z obnovo 301/340) | Ni zgodovine likvidnosti; † in ‡ merita različni skupini, opomba pod tabelo to pove |
| pump.fun → PumpSwap | P(diploma \| pump.fun) × S po diplomi | – |

### Highlights
| Plošča | Formula, n | Omejitve |
|---|---|---|
| Longest-living, Launchpad of the day, Fastest death | Longest-living: najstarejši še živ token iz dnevnih zajemov (zdaj $GLUMLOT, pump.fun, 36,7 h; z obnovo je bil $STEADY, LaunchLab, 104 h, iz obnove). Launchpad of the day in Fastest death samo iz zadnjega dnevnega okna (n = 727); Launchpad of the day po pravilu »best launchpad« (≥ 5 živih pri 1 h, ≥ 20 opazovanih) | Fastest death: meja merjenja prikazana |
| Gainers / Losers | `/coins/markets`, isti posnetek kot Overview, »as of« | – |
| Pools | `/onchain/networks/solana/trending_pools`, `/onchain/networks/solana/pools` (h24 volume). Stavek: skupni promet top 10 in DEX, ki ima največ teh poolov | Živo |

### SOL ETF
| Plošča | Formula, n | Omejitve |
|---|---|---|
| Net flow, assets, by fund | SoSoValue `/openapi/v1/etfs/summary-history`, `/etfs/{ticker}/history` | Brezplačni načrt: 30 dni; dan, ko imajo vsi skladi točno 0, je vrzel z besedilom »all 9 funds reported 0 (shown as a gap)«; kopija prejšnjega dne je »not published« |
| Daily memecoin launches | Ista okna kot Overview, samo dnevni zajemi (obnovljeni dnevi niso več prikazani); povprečje 42.280 | Graf se začne 1. 12. |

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
časom). Vse iz dnevnega zajema; primerjava s tednom prej samo, ko imata oba tedna vsaj 100 vzorčenih lansiranj in prikazan »alive at 1 h« (prvič okoli 15. 12.). Prazen prejšnji teden nikoli ne pokaže »NaN«. »Alive at 1 h« in median lifetime po pravilu najmanj 5 živih. »Best launchpad« po pravilu (štetje k od n, okno ≤ 50 % kdaj živih, najvišji med tistimi s ≥ 5); zdaj »too few tokens this week to name one«.

## Dopolnitve 5. 12.
- **Kartica Launchpads (Overview)** sama preklopi: dokler noben launchpad (brez PumpSwapa) nima ≥ 5 živih pri 24 h, kaže
  »ever had a real market« po launchpadih (uteženo, k of n, enako kot League table), sicer »alive at 24 h«. Ime najboljšega
  samo po pravilu `pickBest`. audit.ts preveri način, vrstico pump.fun in stavek.
- **Weekly (kartica in stran)**: »k of 7 days captured« = celi dnevi tedna, ki jih je pokril dnevni zajem (dnevni zajem:
  24 h pred začetkom; catch-up: razpon nastankov njegovih poolov; prekrivanja enkrat). Pod 7 dni oznaka »Partial week«.
  audit.ts ure in dneve izračuna neodvisno.
- **»Best launchpad« potrebuje vsaj dva launchpada** (`MIN_LAUNCHPADS`, `bestOf` v `lib/core/best.ts`): najboljši se imenuje
  samo, če celotno pravilo izpolnjujeta vsaj dva launchpada; sicer »too few launchpads with enough tokens to compare yet«
  (Survival, Highlights, Weekly, Launchpads, kartica na Overviewu). Povod: na produkciji (strict) je bil pump.fun z 0,3 % pri
  24 h »najboljši« samo zato, ker je imel kot edini 5 živih (največji vzorec). audit.ts in test preverita oba primera.
- **Survival po Designu** (»SP Survival«; številke naše): KPI z n desno (mediana rdeča, »alive 1 h → 24 h« vijoličen), w/w
  samo, ko imata oba tedna 7 zajetih dni; graf s točkami na 1 h, 6 h, 24 h, 3 d, 7 d, 14 d (samo z ≥ 5 živimi), konec črte
  obročkan (»observed so far«), čipi z n, zbledel čip za launchpad brez točke; kill zone z navpično črto mediane; lijak
  vseh lansiranj (`funnelAll`: ever traded, ever alive, alive 1 h/24 h/7 d; uteženo, v stolpcih tokeni, desno delež
  prejšnje stopnje; diploma ni stopnja); »Survive the first hour« (`firstHour`: žetoni, prebrani ≥ 24 h po nastanku,
  alive at 24 h med živimi pri 1 h proti ostalim, k of n, CI; množitelj samo z ≥ 5 živimi v obeh skupinah). Ker življenje
  traja do zadnje prave trgovine, ostali pri 24 h nikoli niso živi, zato množitelja ni (audit.ts to preveri).
- **Meteora DBC brez črte**: krivulja se je končala točno pri 1 h, star graf pa je risal črto šele iz dveh točk. Lokalno
  strict: 16 kdaj živih, vseh 16 diplomiranih, živih pri 25 min 16, pri 1 h 10, pri 3 h 2 (mediana 64 min). Nov graf pokaže
  tudi eno točko; pod grafom vrstica, kadar se črta konča do 3 h in je ≥ 80 % kdaj živih diplomiranih (`everK`, `everGraduated`).
- **Čist izgled na vseh straneh** (6. 12.): vsaka plošča ima naslov, največ en kratek stavek, graf/tabelo in eno vrstico
  vira (`.src`); kar je nujno za branje grafa, je v »i« (besedilo je tudi `aria-label`, zato ga audit bere v HTML), vse
  ostalo v razdelku »Questions and answers« na dnu strani (`components/Faq.tsx`: harmonika, odprt en odgovor, vsi odgovori
  so v HTML). Method je v celoti Q&A. Samodejna pojasnila (Meteora DBC, merilna meja, delni teden, »today's sample«, Odds)
  so odgovori s številkami iz predpomnilnika; audit.ts jih preveri z neodvisnim izračunom.
- **Survival**: okvir »Alive at 1 h → X% alive at 24 h« s tabelo 1/3/6/12 h (vrstica samo z ≥ 5 živimi pri 24 h, »vs launch«
  siv z »i«); primerjava »vs the rest« odstranjena (po definiciji vedno 0). Graf: črta skozi vse ure, oznake na 1 h, 6 h,
  1 d, 3 d, 7 d, os logaritemska in fiksna 1 h–7 d, obroček na koncu, ena sama točka kot točka v obročku.
- **Catch-up prag 25 h** (prej 30 h): zamuda GitHubovega urnika 6,7 h je pustila 3. 12. 21:00 – 4. 12. 01:00 brez vzorca.
- **Vercel Cron** (`vercel.json`, `app/api/cron/daily/route.ts`): ob 18:17 UTC pokliče `workflow_dispatch` za daily.yml
  (mode daily) z `GITHUB_DISPATCH_TOKEN` (fine-grained, samo Actions na solana-pulse); klic brez `Bearer CRON_SECRET` dobi 401.
  GitHubov cron ostane rezerva (concurrency in pravilo B).
- **Logotip SOL**: Wrapped SOL je dodan v klic `tokens/multi`, ki ga že delamo za USDC/USDT (brez novega klica); vsota
  stablecoinov šteje samo USDC in USDT.

## Vzorec in ponovna branja (6. 12.)

- **Ponovno branje minutnih sveč** (`lifetimes.ts`). Prej: vsak pool, mlajši od 8,5 dni, ki je v 24 h pred zadnjim
  branjem še kaj trgoval (≈ 70 % vseh poolov vsak dan, prah). Zdaj, za poole, brane pred več kot 20 h in mlajše od 8,5 dni
  ob zadnjem branju:
  1. vsi mlajši od 48 h (vsak pool je prebran vsaj enkrat po prvem dnevu);
  2. vsi, ki so bili ob zadnjem branju živi po definiciji default (strict je strožja, torej so vključeni tudi vsi živi po strict);
  3. 5 % mrtvih, izbranih vsak dan drugače (sha256 naslova in UTC dneva), za merjenje vstajenj.

  Mrtev pool zunaj vzorca 5 % ostane z življenjsko dobo iz zadnjega branja. Če vstane, ga krivulja šteje za mrtvega od
  zadnjega pravega trga, zato je preživetje lahko rahlo podcenjeno; stopnja vstajenj pove, za koliko.
  Vsak zagon zapiše v opombo (`runs`, job `lifetimes`) razloge in »resurrections: k of n dead pools checked had a new real
  trade, m alive again«. Vstajenje = nov pravi trg (default) po zadnjem, ki ga je videlo prejšnje branje.
  **Izmerjena stopnja vstajenj: še ni izmerjena** (prvi zagon s pravilom 6. 12.; vpišem jo, ko bodo podatki).
  Lokalno (`lifetimes.ts --dry-run`, brez klicev): 278 poolov za ponovno branje, 109 živih in 169 iz preverjanja mrtvih.
- **Dnevna meja klicev 15.000** (`QUOTA.maxPerDay`, prej 8.000). Faktor kreditov na klic 1,0 (prej 1,3): med zagonoma
  4. in 5. 12. je `/key` padel za 6.782, posli so naredili ≈ 6.790 klicev.
- **Vzorec ima zgodovino** (`DAILY_SAMPLES` v `sample.ts`, ločena kopija v `audit.ts`): od 6. 12. pump.fun 1.800 na dan
  (prej 900), Raydium LaunchLab vse strani (≈ 420 na dan, prej 150), ostali enako. Dnevna okna štejejo vzorčene strani iz
  shranjenih številk strani, catch-up okna iz vzorca, ki je veljal na dan zajema: stari catch-upi (4. 12.) ohranijo uteži.
  Meteora DBC ostane 150: branje stane ≈ 1,9 klica (lansirni in diplomirani pool), pri 24 h pa skoraj ni živih.

## Urnik in velikost baze (6. 12.)

- **Glavni zagon sproži samo Vercel Cron** ob 18:17 UTC. GitHubov urnik 18:17 je odstranjen: 5. 12. je prišel ob 01:00
  UTC, premaknil zajem dneva, Vercelov zagon ob 18:17 pa je zato po pravilu B preskočil (zajem pred 17,3 h).
- **Rezervni GitHubov zagon 21:13 UTC** se konča takoj, razen če se je zadnji zajem začel pred ≥ 22 h (Vercelov zagon
  tisti dan ni zajel). Ročni zagon in Vercelov zagon tega pogoja nimata (zanju veljajo pravila 20 h in B).
- **Velikost baze**: dnevni zagon na koncu izpiše velikost baze, število poolov in minutnih sveč. Nad 700 MB (Neon
  brezplačno 1 GB) izpiše opozorilo in zagon namenoma označi rdeče (GitHub pošlje e-pošto); podatki so zapisani, zapis
  zagona v `runs` ostane brez napake. 6. 12. v konzoli Neon: 120,5 MB.

## Vizualni popravki (6. 12.)

- Lijak na Survival ima zdaj stopnje Launched, Ever traded, Ever alive, Alive 1 h, 6 h, 24 h, 3 d, 7 d (6 h in 3 d nova,
  ista Kaplan–Meier točka in isto pravilo ≥ 5 živih); audit preverja tudi novi stopnji.
- Navedbe vira pod karticami (»CoinGecko on-chain minute OHLCV«, »weighted by launches«, »PumpSwap left out«, »SoSoValue«)
  so odstranjene; na vsaki strani so v Q&A »Where does the data come from?«. Števila n in definicija ostanejo ob kartici
  (na Survival kot mono oznaka v glavi kartice). Noge strani »Data by CoinGecko API …« ostanejo (navedba vira API-ja).
- Q&A ima naslov »About <zavihek>«; graf krivulj ima izbiro razpona 24H / 3D / 7D (privzeto 7D, 3D onemogočen, dokler
  nobena krivulja ne seže čez 24 h); tooltip na grafih je desno od kazalca v levi polovici in levo v desni.

## Odds po Designovem osnutku (6. 12.)

- Lestvica in kartice: osnova ostane cena v minutah 5–15 po zagonu (ne »first trade«), pravilo »1 in N« šele od 5 tokenov.
  Vijolična je kartica najredkejše stopnje, ki jo je dosegel vsaj en token. Preklop »1 IN N / %« pokaže isto pravilo v
  odstotkih (pod 5 tokeni ostane »k of n measured« in »at best about X %«). Celice brez zadetka so šrafirane.
  PumpSwap je ločena zadnja vrstica »after graduation, not in All«.
- Lastnosti (»What goes with survival«), pravilo v `lib/core/odds.ts` (`TRAIT_RULE`), audit ga piše znova:
  pas se pokaže samo z ≥ 30 tokeni; »× gap« = delež najboljšega / delež najslabšega prikazanega pasu, samo ko ima boljši
  pas ≥ 5 živih in slabši delež nad 0; sicer »no clear difference yet«. Top-10 ostane en stavek, dokler en pas drži ≥ 90 %
  tokenov (ostali skupaj < 30). Lastnosti so samo GT Score, delež razvijalca in top-10 (»Buyers in first hour« ne merimo).
- Nov izid »Alive 24 h«: živ pri 24 h po isti definiciji (vsi tokeni v tej primerjavi so bili prebrani ≥ 24 h po zagonu,
  zato je stanje pri 24 h znano). Preklop je omogočen šele, ko ima pri pump.fun vsaj ena lastnost v boljšem pasu ≥ 5 živih
  pri 24 h; audit preverja deleže pri 24 h za vsak pas in stanje preklopa (`data-alive24`).
- Vrstica nad lastnostmi izpostavi najmočnejšo veljavno razliko (na produkciji 6. 12.: GT Score 40–70 proti pod 40,
  36 od 573 proti 19 od 2.081, 6,9×); »correlation, not cause« je v tooltipu.

## Ročni preračun (`mode: cache-only`, 4. 12.)
`daily.yml` ima ročni način `workflow_dispatch` z vhodom `mode`: `daily` (ves posel) ali `cache-only` (samo
`scripts/pulse/cache.ts` prek `daily.ts --cache-only`: preračuna `workspace_cache` v bazi s kodo tega commita, brez
klicev CoinGecko/SoSoValue, korak ključev sploh ne dobi, brez zajema). V tabeli `runs` je zapisan kot `cache-only`, zato
ga pravilo za drugi zagon (B) ne preskoči in ga ne šteje. Sprožitev: Actions → Solana Pulse daily → Run workflow →
mode = cache-only, ali `gh workflow run daily.yml -f mode=cache-only`. Preverjeno lokalno z blokiranim `fetch`: 0 klicev.

## Znane omejitve

- **Okna dnevnega zajema niso zaporedna** (dogovor 4. 12., popravek po hackathonu). Vsak zajem vzame zadnjih 24 h pred zagonom. Ker GitHub zagon zamakne (npr. 18:17 → 20:59), se okna na dan razmaknejo ali prekrijejo za do ~1 h (redko več): pri razmiku 24–25 h ure med 24 h in razmikom niso v vzorcu (2.→3. 12.: razmik 25,1 h, ~1,1 h lansiranj manjka), pri razmiku pod 24 h je nekaj ur vzorčenih dvakrat. Nad 25 h (od 5. 12.; prej 30 h) jih pokrije catch-up. Natančna zaporedna okna niso mogoča, ker CoinGecko filtrira po celih urah; popravek bi zahteval stolpec z dolžino okna, ključ po zagonu in normalizacijo »launches per day« na 24 h.
- **Catch-up okna** dobijo število vzorčenih strani iz dnevnega vzorca, ki je veljal na dan zajema (`dailySampleOn` v `sample.ts`, od 6. 12.). Datum menjave (6. 12.) predpostavlja, da je koda na GitHubu pred prvim zajemom tega dne.

### Token report
Status živo po istem pravilu kot krivulje (`lib/core/survival-rules.ts`). Od 4. 12. glavna številka za živ token:
»Of [launchpad] tokens still alive at A, X% were still alive [B − A] later (k of n · 95% CI a–b%)«. En launchpad, zato
navadna štetja brez uteži (`lib/core/outlook.ts`, štetja `pairs` in `plain` v predpomnilniku krivulj): n = žetoni, živi
pri A, katerih zadnja meritev je bila vsaj B ur po nastanku (imeli so čas doseči B), ne glede na izid; k = od teh živi pri
B; X = k / n; Wilsonov interval na istih k in n. Izbira po času opazovanja, ne po izidu: »stanje znano« (umrli prej ali
opazovani do B) bi štel mlade mrtve in izpustil mlade žive in delež znižal (PumpSwap strict 5 → 24 h: 35,7 % namesto
45,5 %). A = največja ura mreže (0–24 h, nato 2–7 d), ki ni po starosti tokena (stran izpiše obe), z vsaj 5 živimi; B se
pokaže samo s k ≥ 5. Pod tem deleži pri A+1, A+3, A+6, A+12 h, 24 h, 2, 3, 7 d, »half of the cohort gone after« (prva
ura s k / n ≤ 50 %) in krivulja od A naprej, vse k / n. Kartica pump.fun na Overviewu po istem pravilu (strict 1 → 6 h:
5 of 10 = 50 %, CI 24–76 %; default 1 → 12 h: 9 of 23 = 39,1 %), njena krivulja = od žetonov, prebranih vsaj t ur po
nastanku, živi pri t. Uteži samo, kjer se mešajo launchpadi (all launches, Today's sample, Odds All, Weekly); žeton z
nevzorčenega launchpada nima obeta. Brez 5 živih pri A ali pozneje: »too few tokens observed this long yet (k alive at …
so far)«. Diplomiran pump.fun token (PumpSwap pool in pump.fun pool ali naslov na »pump«): skupina PumpSwap, starost od
diplome (nastanek PumpSwap poola), na strani napisano. Brez pasov lastnosti (ni napovedi po lastnostih), brez značk
buyers/dev sold, brez Blinka.
Predlogi tokenov: samo lansiranja, vsak token in vsako ime enkrat.

### SOL: »below its 1-year high« in »down on the year«
Preverjeno 3. 12.: cena pred letom (4. 12. 2025) 144,83 $, letni vrh 146,51 $ (15. 1. 2026), zdaj 65,64 $. Obe številki
sta okoli 55 %, ker je bila cena pred letom skoraj na vrhu. Stavek zdaj navaja tudi ceno pred letom.

## Neodvisna preverba (`npx tsx scripts/pulse/audit.ts`)

`audit.ts` ne uvozi ničesar iz `lib/core`, `weights.ts` ali `workspace.ts` za neodvisno stran (izjema: `lib/core/outlook.ts`
da stranski del pri Token reportu, torej to, kar pokaže stran, iz shranjene krivulje). Pravilo, uteži in Kaplan–Meier so
napisani znova s preprostimi zankami (predpone vsot, binarno iskanje) neposredno iz tabel `pools`, `lifetime_fetch`
in `ohlcv_minutes`, nato primerjani s tem, kar kaže stran.

Izpis 4. 12. 2026, drugi krog (`npx tsx scripts/pulse/audit.ts --page http://localhost:3001`). Novo v tem krogu: neodvisna izbira samo dnevnih zajemov in catch-upov, preverba, da noben pool iz obnove ni v nobeni številki (vsako štetje na straneh se mora ujemati s štetjem brez obnove: Survival n, krivulje, League, Graduation theater, Weekly, Highlights, okna lansiranj in Degen), pravilo najmanj 5 živih za vsako točko krivulje, kartico, mediano in koš kill zone (krivulja mora segati do zadnje take ure), ter novo izbiro »best launchpad« (najvišji med tistimi s ≥ 5). Kršitev pravila ali pool iz obnove nastavi izhodno kodo 1. Prejšnji krogi: loterija, kartice, lastnosti, utež po straneh, »1 h ≤ ever alive«.

```
Rebuild of 23–30 Nov: 1240 pools stored, 1240 measured; daily capture and catch-ups: 2026 stored, 2026 measured.
No rebuilt pool in any number (every count matches the daily capture and catch-ups only).
Minimum-alive rule: every curve point, card and kill-zone bin shown has at least 5 tokens alive, and every curve runs to its last such hour.
1 h ≤ ever alive for every launchpad and both definitions (page and independent)
```

| Number | Page | Independent | Difference |
|---|---:|---:|---:|
| strict: ever alive, new launches, weighted (%) | 2.21% | 2.21% | 0.000 |
| strict: alive at 1 h (KM, %; "–" under 5 alive: 33) | 1.80% | 1.80% | -0.000 |
| strict: alive at 24 h (KM, %; "–" under 5 alive: 2) | – | – | – |
| strict: alive at 72 h (KM, %; "–" under 5 alive: 0) | – | – | – |
| strict: alive at 168 h (KM, %; "–" under 5 alive: 0) | – | – | – |
| strict: alive at 24 h if alive at 1 h (%, Survival headline; 2 alive at 24 h) | – | – | – |
| strict: (small column) vs launch (×) | – | – | – |
| strict: tokens alive at 24 h (for "k so far") | 2 | 2 | 0 |
| strict: median lifetime, ever alive (KM, h; "–" under 5 alive at it) | 1.56 h | 1.56 h | 0.000 |
| strict: (info) plain median among dead only (h) | – | 1.23 h | – |
| strict: deaths observed, new launches | 31 | 31 | 0 |
| strict: ever alive, new launches (pools) | 46 | 46 | 0 |
| strict: pump.fun never alive (%) | 98.34% | 98.34% | 0.000 |
| strict: sample today, n (Overview) | 727 | 727 | 0 |
| strict: sample today, alive 1 h (pools) | 22 | 22 | 0 |
| strict: sample today, alive 1 h weighted (%; "–" under 5) | 2.06% | 2.06% | -0.000 |
| strict: degen 2026-12-01 tokens alive at 24 h | 2 | 2 | 0 |
| strict: degen 2026-12-02 tokens alive at 24 h | 0 | 0 | 0 |
| default: ever alive, new launches, weighted (%) | 8.08% | 8.08% | 0.000 |
| default: alive at 1 h (KM, %; "–" under 5 alive: 90) | 5.05% | 5.05% | -0.000 |
| default: alive at 24 h (KM, %; "–" under 5 alive: 4) | – | – | – |
| default: alive at 72 h (KM, %; "–" under 5 alive: 0) | – | – | – |
| default: alive at 168 h (KM, %; "–" under 5 alive: 0) | – | – | – |
| default: alive at 24 h if alive at 1 h (%, Survival headline; 4 alive at 24 h) | – | – | – |
| default: (small column) vs launch (×) | – | – | – |
| default: tokens alive at 24 h (for "k so far") | 4 | 4 | 0 |
| default: median lifetime, ever alive (KM, h; "–" under 5 alive at it) | 1.40 h | 1.40 h | 0.000 |
| default: (info) plain median among dead only (h) | – | 0.93 h | – |
| default: deaths observed, new launches | 122 | 122 | 0 |
| default: ever alive, new launches (pools) | 161 | 161 | 0 |
| default: pump.fun never alive (%) | 92.95% | 92.95% | 0.000 |
| default: sample today, n (Overview) | 727 | 727 | 0 |
| default: sample today, alive 1 h (pools) | 60 | 60 | 0 |
| default: sample today, alive 1 h weighted (%; "–" under 5) | 6.61% | 6.61% | -0.000 |
| default: degen 2026-12-01 tokens alive at 24 h | 4 | 4 | 0 |
| default: degen 2026-12-02 tokens alive at 24 h | 0 | 0 | 0 |
| launches indexed, latest daily capture (Overview) | 41,180 | 41,180 | 0 |
| launches indexed / day, mean of daily captures (League sum) | 42,280 | 42,280 | 0 |
| launches indexed / day, mean (SOL ETF page) | 42,280 | 42,280 | 0 |
| lottery: with prices, new launches (pools) | 749 | 749 | 0 |
| lottery: measured (traded in minutes 5–15) | 225 | 225 | 0 |
| lottery 2×: tokens that got there | 11 | 11 | 0 |
| lottery 2×: 1 in N (weighted) | 1 in 22.8 | 1 in 22.8 | -0.000 |
| lottery 2×: best case 1 in N (CI end) | 1 in 10.6 | 1 in 10.6 | -0.000 |
| lottery 10×: tokens that got there | 1 | 1 | 0 |
| lottery 10×: 1 in N (weighted) | 1 in 948.5 | 1 in 948.5 | -0.000 |
| lottery 10×: best case 1 in N (CI end) | 1 in 32.2 | 1 in 32.2 | -0.000 |
| lottery 100×: tokens that got there | 0 | 0 | 0 |
| lottery 100×: 1 in N (weighted) | – | – | – |
| lottery 100×: best case 1 in N (CI end) | 1 in 34.4 | 1 in 34.4 | -0.000 |
| lottery 1000×: tokens that got there | 0 | 0 | 0 |
| lottery 1000×: 1 in N (weighted) | – | – | – |
| lottery 1000×: best case 1 in N (CI end) | 1 in 34.4 | 1 in 34.4 | -0.000 |
| weekly lottery: measured | 74 | 74 | 0 |
| weekly lottery 10×: tokens that got there | 1 | 1 | 0 |
| lottery: effective n of the weights | 128.5 | 128.5 | -0.000 |
| lottery: default page equals strict page (10× 1 in N) | 1 in 948.5 | 1 in 948.5 | 0.000 |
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
| strict: traits all launches, gt 40–70 (%) | 10.68% | 10.68% | 0.000 |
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
| default: traits all launches, dev 0% (%) | 9.23% | 9.23% | 0.000 |
| default: traits all launches, dev 0% (n) | 298 | 298 | 0 |
| default: traits all launches, dev 0–5% (%) | 5.55% | 5.55% | -0.000 |
| default: traits all launches, dev 0–5% (n) | 55 | 55 | 0 |
| default: traits all launches, dev Over 5% (%) | 20.48% | 20.48% | 0.000 |
| default: traits all launches, dev Over 5% (n) | 41 | 41 | 0 |
| default: traits all launches, gt Under 40 (%) | 5.10% | 5.10% | 0.000 |
| default: traits all launches, gt Under 40 (n) | 313 | 313 | 0 |
| default: traits all launches, gt 40–70 (%) | 27.35% | 27.35% | 0.000 |
| default: traits all launches, gt 40–70 (n) | 131 | 131 | 0 |
| default: traits all launches, gt 70 or higher (%) | – | – | – |
| default: traits all launches, gt 70 or higher (n) | 0 | 0 | 0 |
| strict: bags-fm ever alive (%, League) | 0.59% | 0.59% | 0.000 |
| strict: bags-fm sampled (League; daily capture only) | 149 | 149 | 0 |
| strict: bags-fm alive at 1 h (%, curve) | – | – | – |
| strict: bags-fm alive at 24 h (%, League; 0 alive) | – | – | – |
| strict: bags-fm median lifetime (h, League) | – | – | – |
| strict: bags-fm 3 d, tokens alive | – | – | – |
| strict: bags-fm 3 d, tokens observed | – | – | – |
| strict: bags-fm 3 d, largest window's weight (%) | – | – | – |
| strict: letsbonk-fun ever alive (%, League) | 5.05% | 5.05% | 0.000 |
| strict: letsbonk-fun sampled (League; daily capture only) | 148 | 148 | 0 |
| strict: letsbonk-fun alive at 1 h (%, curve) | 3.14% | 3.14% | 0.000 |
| strict: letsbonk-fun alive at 24 h (%, League; 0 alive) | – | – | – |
| strict: letsbonk-fun median lifetime (h, League) | 1.41 h | 1.41 h | 0.000 |
| strict: letsbonk-fun 3 d, tokens alive | – | – | – |
| strict: letsbonk-fun 3 d, tokens observed | – | – | – |
| strict: letsbonk-fun 3 d, largest window's weight (%) | – | – | – |
| strict: meteora-dbc ever alive (%, League) | 8.48% | 8.48% | 0.000 |
| strict: meteora-dbc sampled (League; daily capture only) | 200 | 200 | 0 |
| strict: meteora-dbc alive at 1 h (%, curve) | 5.48% | 5.48% | 0.000 |
| strict: meteora-dbc alive at 24 h (%, League; 0 alive) | – | – | – |
| strict: meteora-dbc median lifetime (h, League) | 1.09 h | 1.09 h | 0.000 |
| strict: meteora-dbc 3 d, tokens alive | – | – | – |
| strict: meteora-dbc 3 d, tokens observed | – | – | – |
| strict: meteora-dbc 3 d, largest window's weight (%) | – | – | – |
| strict: moonit ever alive (%, League) | 0.00% | 0.00% | 0.000 |
| strict: moonit sampled (League; daily capture only) | 9 | 9 | 0 |
| strict: moonit alive at 1 h (%, curve) | – | – | – |
| strict: moonit alive at 24 h (%, League; 0 alive) | – | – | – |
| strict: moonit median lifetime (h, League) | – | – | – |
| strict: moonit 3 d, tokens alive | – | – | – |
| strict: moonit 3 d, tokens observed | – | – | – |
| strict: moonit 3 d, largest window's weight (%) | – | – | – |
| strict: pump-fun ever alive (%, League) | 1.85% | 1.85% | 0.000 |
| strict: pump-fun sampled (League; daily capture only) | 800 | 800 | 0 |
| strict: pump-fun alive at 1 h (%, curve) | 1.59% | 1.59% | -0.000 |
| strict: pump-fun alive at 24 h (%, League; 1 alive) | – | – | – |
| strict: pump-fun median lifetime (h, League) | 3.08 h | 3.08 h | 0.000 |
| strict: pump-fun 3 d, tokens alive | – | – | – |
| strict: pump-fun 3 d, tokens observed | – | – | – |
| strict: pump-fun 3 d, largest window's weight (%) | – | – | – |
| strict: pumpswap ever alive (%, League) | 33.41% | 33.41% | 0.000 |
| strict: pumpswap sampled (League; daily capture only) | 520 | 520 | 0 |
| strict: pumpswap alive at 1 h (%, curve) | 21.06% | 21.06% | -0.000 |
| strict: pumpswap alive at 24 h (%, League; 5 alive) | 4.43% | 4.43% | -0.000 |
| strict: pumpswap median lifetime (h, League) | 1.26 h | 1.26 h | 0.000 |
| strict: raydium-launchlab ever alive (%, League) | 3.03% | 3.03% | 0.000 |
| strict: raydium-launchlab sampled (League; daily capture only) | 200 | 200 | 0 |
| strict: raydium-launchlab alive at 1 h (%, curve) | 3.03% | 3.03% | 0.000 |
| strict: raydium-launchlab alive at 24 h (%, League; 1 alive) | – | – | – |
| strict: raydium-launchlab median lifetime (h, League) | – | – | – |
| strict: raydium-launchlab 3 d, tokens alive | – | – | – |
| strict: raydium-launchlab 3 d, tokens observed | – | – | – |
| strict: raydium-launchlab 3 d, largest window's weight (%) | – | – | – |
| default: bags-fm ever alive (%, League) | 5.44% | 5.44% | 0.000 |
| default: bags-fm sampled (League; daily capture only) | 149 | 149 | 0 |
| default: bags-fm alive at 1 h (%, curve) | 3.38% | 3.38% | 0.000 |
| default: bags-fm alive at 24 h (%, League; 0 alive) | – | – | – |
| default: bags-fm median lifetime (h, League) | – | – | – |
| default: bags-fm 3 d, tokens alive | – | – | – |
| default: bags-fm 3 d, tokens observed | – | – | – |
| default: bags-fm 3 d, largest window's weight (%) | – | – | – |
| default: letsbonk-fun ever alive (%, League) | 9.84% | 9.84% | 0.000 |
| default: letsbonk-fun sampled (League; daily capture only) | 148 | 148 | 0 |
| default: letsbonk-fun alive at 1 h (%, curve) | 7.93% | 7.93% | 0.000 |
| default: letsbonk-fun alive at 24 h (%, League; 0 alive) | – | – | – |
| default: letsbonk-fun median lifetime (h, League) | – | – | – |
| default: letsbonk-fun 3 d, tokens alive | – | – | – |
| default: letsbonk-fun 3 d, tokens observed | – | – | – |
| default: letsbonk-fun 3 d, largest window's weight (%) | – | – | – |
| default: meteora-dbc ever alive (%, League) | 34.56% | 34.56% | 0.000 |
| default: meteora-dbc sampled (League; daily capture only) | 200 | 200 | 0 |
| default: meteora-dbc alive at 1 h (%, curve) | 14.16% | 14.16% | 0.000 |
| default: meteora-dbc alive at 24 h (%, League; 0 alive) | – | – | – |
| default: meteora-dbc median lifetime (h, League) | 0.89 h | 0.89 h | 0.000 |
| default: meteora-dbc 3 d, tokens alive | – | – | – |
| default: meteora-dbc 3 d, tokens observed | – | – | – |
| default: meteora-dbc 3 d, largest window's weight (%) | – | – | – |
| default: moonit ever alive (%, League) | 0.00% | 0.00% | 0.000 |
| default: moonit sampled (League; daily capture only) | 9 | 9 | 0 |
| default: moonit alive at 1 h (%, curve) | – | – | – |
| default: moonit alive at 24 h (%, League; 0 alive) | – | – | – |
| default: moonit median lifetime (h, League) | – | – | – |
| default: moonit 3 d, tokens alive | – | – | – |
| default: moonit 3 d, tokens observed | – | – | – |
| default: moonit 3 d, largest window's weight (%) | – | – | – |
| default: pump-fun ever alive (%, League) | 6.71% | 6.71% | 0.000 |
| default: pump-fun sampled (League; daily capture only) | 800 | 800 | 0 |
| default: pump-fun alive at 1 h (%, curve) | 4.55% | 4.55% | -0.000 |
| default: pump-fun alive at 24 h (%, League; 3 alive) | – | – | – |
| default: pump-fun median lifetime (h, League) | 2.06 h | 2.06 h | 0.000 |
| default: pump-fun 3 d, tokens alive | – | – | – |
| default: pump-fun 3 d, tokens observed | – | – | – |
| default: pump-fun 3 d, largest window's weight (%) | – | – | – |
| default: pumpswap ever alive (%, League) | 53.85% | 53.85% | 0.000 |
| default: pumpswap sampled (League; daily capture only) | 520 | 520 | 0 |
| default: pumpswap alive at 1 h (%, curve) | 26.67% | 26.67% | -0.000 |
| default: pumpswap alive at 24 h (%, League; 9 alive) | 7.40% | 7.40% | -0.000 |
| default: pumpswap median lifetime (h, League) | 0.97 h | 0.97 h | 0.000 |
| default: raydium-launchlab ever alive (%, League) | 8.00% | 8.00% | 0.000 |
| default: raydium-launchlab sampled (League; daily capture only) | 200 | 200 | 0 |
| default: raydium-launchlab alive at 1 h (%, curve) | 6.00% | 6.00% | 0.000 |
| default: raydium-launchlab alive at 24 h (%, League; 1 alive) | – | – | – |
| default: raydium-launchlab median lifetime (h, League) | 3.04 h | 3.04 h | 0.000 |
| default: raydium-launchlab 3 d, tokens alive | – | – | – |
| default: raydium-launchlab 3 d, tokens observed | – | – | – |
| default: raydium-launchlab 3 d, largest window's weight (%) | – | – | – |
| strict: weekly sampled launches (daily capture only) | 1,012 | 1,012 | 0 |
| strict: weekly alive at 1 h (%; "–" under 5: 20) | 1.48% | 1.48% | 0.000 |
| strict: weekly median lifetime (h) | 3.08 h | 3.08 h | 0.000 |
| default: weekly sampled launches (daily capture only) | 1,012 | 1,012 | 0 |
| default: weekly alive at 1 h (%; "–" under 5: 48) | 3.97% | 3.97% | 0.000 |
| default: weekly median lifetime (h) | 1.15 h | 1.15 h | 0.000 |

all compared numbers match (tolerance 0.01 for %, h and ×; 0.1 % for "1 in N" and effective n; 0.5 for counts)

```
Wording on the pages (lottery: fewer than 5 tokens, no "1 in N"; best launchpad: named only under the rule):
  /survival Alive at 24 h: too few (2): expect "too few tokens observed this long yet (2 so far)" → on the page
  /survival Alive at 7 d: too few (0): expect "too few tokens observed this long yet (0 so far)" → on the page
  /survival alive 24 h if alive 1 h: too few: expect "Not shown yet: too few tokens observed this long yet (2 so far) at 24 h" → on the page
  /odds 2×: point estimate: expect "1 in 23" → on the page
  /odds 10×: 1 token(s), no point estimate: expect "1 token of 225 measured" + "at best about 1 in 32" → on the page
  /odds 100×: none: expect "none of 225" + "at best 1 in 34" → on the page
  /odds 1000×: none: expect "none of 225" + "at best 1 in 34" → on the page
  /odds ladder bags-fm 2×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder bags-fm 10×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder bags-fm 100×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder bags-fm 1000×: none: expect "none of 26" + "at best 1 in 8" → on the page
  /odds ladder letsbonk-fun 2×: 1 of 21, no point estimate: expect "1 of 21 measured" + "at best about 1 in 4" → on the page
  /odds ladder letsbonk-fun 10×: 1 of 21, no point estimate: expect "1 of 21 measured" + "at best about 1 in 4" → on the page
  /odds ladder letsbonk-fun 100×: none: expect "none of 21" + "at best 1 in 6" → on the page
  /odds ladder letsbonk-fun 1000×: none: expect "none of 21" + "at best 1 in 6" → on the page
  /odds ladder meteora-dbc 2×: point estimate: expect "1 in 9" → on the page
  /odds ladder meteora-dbc 10×: none: expect "none of 62" + "at best 1 in 17" → on the page
  /odds ladder meteora-dbc 100×: none: expect "none of 62" + "at best 1 in 17" → on the page
  /odds ladder meteora-dbc 1000×: none: expect "none of 62" + "at best 1 in 17" → on the page
  /odds ladder pump-fun 2×: 3 of 93, no point estimate: expect "3 of 93 measured" + "at best about 1 in 11" → on the page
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
  /weekly weekly 10×: 1 token(s), no point estimate: expect "Odds: 1 token of 74 measured new tokens reached 10×" + "at best about 1 in 10" → on the page
  /odds traits pump.fun top10: one band, one sentence: expect "At launch almost every pump.fun token has its top 10 holders above 60%, so this trait cannot separate survivors (n=226)" → on the page
  /odds traits pump.fun dev: compared by band: expect  → on the page
  /odds traits pump.fun gt: compared by band: expect  → on the page
  /odds traits pump.fun: GT Score insight: expect "3 of 27 pump.fun tokens with a GT Score of 40–70 were ever alive (strict), against 1 of 214 with a GT Score under 40" + "A correlation, not a cause" → on the page
  /odds traits all launches top10: one band, one sentence: expect "At launch almost every new token has its top 10 holders above 60%, so this trait cannot separate survivors (n=424)" → on the page
  /odds traits all launches dev: compared by band: expect  → on the page
  /odds traits all launches gt: compared by band: expect  → on the page
  /survival best at 3 d: no launchpad with 5 alive: expect "no launchpad has 5 sampled tokens still alive at 3 days yet" → on the page
  /launchpads most ever alive: too few to name: expect "too few tokens to name the launchpad" → on the page
  /highlights launchpad of the day: meteora-dbc: expect "(9 of 100, 95% CI" → on the page
  /weekly best launchpad of the week: too few to name: expect "Best launchpad: too few tokens this week to name one" → on the page
  the pages say exactly this
```

### Overview in Token report (4. 12., `--page http://localhost:3001`)

Vse vrstice se ujemajo z neodvisnim izračunom; pravilo 5 živih velja za vsak horizont; besedila na `/` so točna.

| Number | Page | Independent | Difference |
|---|---:|---:|---:|
| strict: Overview hero, tokens sampled | 2,026 | 2,026 | 0 |
| strict: Overview hero, pump.fun from (h) | 1 | 1 | 0 |
| strict: Overview hero, pump.fun to (h; axis end) | 6 | 6 | 0 |
| strict: Overview hero, alive at B of alive at A (%) | 54.78% | 54.78% | 0.000 |
| strict: Overview hero, n (alive at A) | 11 | 11 | 0 |
| strict: Overview today, never had a real market (%) | 97.23% | 97.23% | -0.000 |
| strict: Overview today, had one and died (%) | 2.13% | 2.13% | -0.000 |
| strict: Overview today, still alive (%; "–" under 5: 7) | 0.64% | 0.64% | -0.000 |
| strict: Overview today, still alive (tokens) | 7 | 7 | 0 |
| strict: Overview today, n | 727 | 727 | 0 |
| strict: Overview longest alive #1 (h): $GLUMLOT (page $GLUMLOT) | 36.73 h | 36.73 h | 0.000 |
| strict: Overview longest alive #2 (h): $2011 (page $2011) | 29.99 h | 29.99 h | 0.000 |
| strict: Overview longest alive #3 (h): $BTCEQ (page $BTCEQ) | 21.71 h | 21.71 h | 0.000 |
| strict: Overview fastest death #1 (h): $BONK INU (page $BONK INU) | 0.79 h | 0.79 h | 0.000 |
| strict: Overview fastest death #2 (h): $FADE (page $FADE) | 0.79 h | 0.79 h | 0.000 |
| strict: Overview fastest death #3 (h): $HARVESTIA (page $HARVESTIA) | 0.80 h | 0.80 h | 0.000 |
| strict: Overview weekly card, ever had a real market (%) | 1.86% | 1.86% | 0.000 |
| default: Overview hero, tokens sampled | 2,026 | 2,026 | 0 |
| default: Overview hero, pump.fun from (h) | 1 | 1 | 0 |
| default: Overview hero, pump.fun to (h; axis end) | 12 | 12 | 0 |
| default: Overview hero, alive at B of alive at A (%) | 47.08% | 47.08% | 0.000 |
| default: Overview hero, n (alive at A) | 35 | 35 | 0 |
| default: Overview today, never had a real market (%) | 90.97% | 90.97% | -0.000 |
| default: Overview today, had one and died (%) | 5.67% | 5.67% | -0.000 |
| default: Overview today, still alive (%; "–" under 5: 29) | 3.37% | 3.37% | -0.000 |
| default: Overview today, still alive (tokens) | 29 | 29 | 0 |
| default: Overview today, n | 727 | 727 | 0 |
| default: Overview longest alive #1 (h): $GLUMLOT (page $GLUMLOT) | 36.73 h | 36.73 h | 0.000 |
| default: Overview longest alive #2 (h): $Burncoin (page $Burncoin) | 32.00 h | 32.00 h | 0.000 |
| default: Overview longest alive #3 (h): $2011 (page $2011) | 29.99 h | 29.99 h | 0.000 |
| default: Overview fastest death #1 (h): $ai (page $ai) | 0.19 h | 0.19 h | 0.000 |
| default: Overview fastest death #2 (h): $FFW (page $FFW) | 0.33 h | 0.33 h | 0.000 |
| default: Overview fastest death #3 (h): $LMAO (page $LMAO) | 0.37 h | 0.37 h | 0.000 |
| default: Overview weekly card, ever had a real market (%) | 7.62% | 7.62% | 0.000 |

  / launchpads card: none with 5 alive: expect "No launchpad has 5 sampled tokens alive at 24 h yet, so none is named." → on the page
  / odds card: 10× 1 token(s): expect "1 token of 225 measured reached 10× their price in minutes 5–15: at best about 1 in 32" → on the page
  / Method strip and Weekly wording: expect "A token counts as alive while it has real volume and trades over the past 24 h" + "last 7 closed days, updated daily" + "base: price in minutes 5–15" → on the page

## Preveri sam (15 tokenov)

Naključni izbor (seme 20261203): 5 nikoli živih, 5 umrlih in 5 živih ob zadnjem branju (stroga definicija). Odpri minutni graf poola na GeckoTerminalu: zadnje pravo trgovanje (zadnja minuta, ko je v 24 h še dovolj prometa in v uri še vsaj 1/24 praga) naj se ujema s časom v tabeli. »Alive at X h« pomeni živ ob našem zadnjem branju (2. 12. okoli 18:30 UTC), ne danes. Pri diplomiranih tokenih je dodan še pool, v katerega so se preselili; minute obeh štejemo skupaj.

| # | Group | Token | Launchpad | Launched (UTC) | Strict | Default | Pool on GeckoTerminal |
|---|---|---|---|---|---|---|---|
| 1 | never alive | cyber | pump-fun | 2026-11-30 19:33 | never | never | [pool](https://www.geckoterminal.com/solana/pools/J7iT4pYSKtbKWPNFa72WFrRePq9azgjUKRXDpNbASdh7) |
| 2 | never alive | $MEOW | raydium-launchlab | 2026-11-30 18:43 | never | never | [pool](https://www.geckoterminal.com/solana/pools/2FFMM75zrfSedSPVDsEviuMup5GP2chATVH2k7uRsj3Z) |
| 3 | never alive | CHIMP | pump-fun | 2026-12-01 05:30 | never | never | [pool](https://www.geckoterminal.com/solana/pools/9G7tGNW3om6WjpkM4zE9wpQ5HKhRBmrGYUBvYtmhmSGB) |
| 4 | never alive | LAGO | pump-fun | 2026-12-01 00:18 | never | never | [pool](https://www.geckoterminal.com/solana/pools/8oXjznE4ZoEpQ5EvcDEMZaz9VB7SKLT2gmR9c1bCaBy3) |
| 5 | never alive | GrenCAT | pump-fun | 2026-11-30 22:30 | never | never | [pool](https://www.geckoterminal.com/solana/pools/C4TZBqec7WN6JaWRoczKEXjJZ41TfNd6s1oAaTtPfJRi) |
| 6 | died (strict) | ST | pump-fun | 2026-12-01 01:20 | last real trade 11.7 h after launch | last real trade 11.7 h after launch | [pool](https://www.geckoterminal.com/solana/pools/AF38aPL9un8ESZEaBmdMqXpBz4TrNsduHNcxwT9YBdG3) |
| 7 | died (strict) | RIKU | meteora-dbc | 2026-11-30 20:58 | last real trade 45 min after launch | last real trade 45 min after launch | [pool](https://www.geckoterminal.com/solana/pools/FmmzqEQsyxACAHE3ZycjyzvDtNRefUPWN73fuYdUEXit) · [graduated pool](https://www.geckoterminal.com/solana/pools/HuKuxtLXeLpo5LkF3e5MWHxD3nAJWaRdk72FwtykvBnh) |
| 8 | died (strict) | SXSI | pump-fun | 2026-11-30 18:41 | last real trade 3.1 h after launch | last real trade 23.7 h after launch | [pool](https://www.geckoterminal.com/solana/pools/3nM28HhfnZ2zPwQadADj5sf66gBRCUEE9gMB7ksQL5AZ) |
| 9 | died (strict) | Haruka | meteora-dbc | 2026-12-01 08:15 | last real trade 1.2 h after launch | last real trade 1.2 h after launch | [pool](https://www.geckoterminal.com/solana/pools/D2TmFaYdHDNz1YbBijBEC7T838RoXmWGmocH98djmEdV) · [graduated pool](https://www.geckoterminal.com/solana/pools/6fexrAcnSh8USGizTAjYhvHrsHkQgYLKMysk4ctJjQRS) |
| 10 | died (strict) | READ | meteora-dbc | 2026-11-30 21:11 | last real trade 26 min after launch | last real trade 26 min after launch | [pool](https://www.geckoterminal.com/solana/pools/6CkvgWaWgvFUiS6bPAqMhtxiPNLAHLDjob9HV4bMHo7u) · [graduated pool](https://www.geckoterminal.com/solana/pools/9wsj2iUeFR8ThvqaP8W1CkGq91AidYLZT6hYGTdRVfbJ) |
| 11 | alive at last read (strict) | XWRAPPED | bags-fm | 2026-12-02 18:06 | alive at 0.5 h | alive at 0.5 h | [pool](https://www.geckoterminal.com/solana/pools/9QvoAGw7fiYwqZgX3zuyv4nXrRQNeNEenL9aqnyXN3BP) |
| 12 | alive at last read (strict) | DEGENKIT | pump-fun | 2026-12-02 14:02 | alive at 4.5 h | alive at 4.5 h | [pool](https://www.geckoterminal.com/solana/pools/GmzebiGxsiGYGuM98vEKqrGZ6ji9grGgsdBkXG7qMMSB) |
| 13 | alive at last read (strict) | AICOIN | raydium-launchlab | 2026-12-02 15:15 | alive at 3.3 h | alive at 3.3 h | [pool](https://www.geckoterminal.com/solana/pools/CsvyisLW7QDq43EBBnZ6AEawT4k5Zg8DJUoDGr5AAaL2) |
| 14 | alive at last read (strict) | Uni | letsbonk-fun | 2026-12-01 15:10 | alive at 17.2 h | alive at 17.2 h | [pool](https://www.geckoterminal.com/solana/pools/9dX1ExgtyqkhyaeFtJMSjwAdpKAqYcDLnsLNoXKh7zA4) |
| 15 | alive at last read (strict) | AICOIN | raydium-launchlab | 2026-12-02 15:13 | alive at 3.3 h | alive at 3.3 h | [pool](https://www.geckoterminal.com/solana/pools/9U5V9nVbgymbvLLUdSyZu64h5Qg2zKxgUoHSpehXvsUs) |
