> Working notes from development (dated). The app no longer shows SOL ETF data; see README for the current scope.

# Long Tail (CoinGecko API × Superteam): raziskava podatkov za Solano

Stanje 1. 12. 2026. Vse številke so iz resničnih klicev s ključem Analyst (skripte v `scripts/`, odgovori v `out/`, ki ni
v gitu). Porabljenih je bilo okoli 80 kreditov za okoli 60 klicev.

## 1. Hackathon na kratko

- **Ime in čas.** »Long Tail: a Coingecko API Hackathon on Solana« (CoinGecko API in Superteam). Gradnja od 1. 12.,
  oddaja na Superteam Earn do **15. 12. 2026, 23:59 UTC**, rezultati 22. 12.
- **Nagrade.** 25.000 $ v USDC in enoletni plani CoinGecko API, štiri sledi, po 5 zmagovalcev na sled.
- **Sledi:** AI Agents, Trading & Financial Markets, Analytics Data & Media, Consumer Apps. En projekt gre lahko samo v
  eno sled.
- **Kako izbrati sled** (Builder Kit): »If the main thing you built is the agent, enter AI Agents. If it's a tool for
  trading or managing money, enter Trading. If people mainly read what it produces, enter Analytics. If they mainly use
  it to do something, enter Consumer.«
- **Oddaja:**
  - javni GitHub;
  - demo video do 3 minut;
  - ime in stavek o projektu;
  - »What role does Coingecko API play«;
  - »How does your project use Solana«;
  - X računi ekipe;
  - povratna informacija o API-ju.
- **Pred oddajo** (Builder Kit):
  - deluje od začetka do konca in sodnik ga zažene iz README;
  - CoinGecko je jedro;
  - Solana je uporabljena: on-chain podatki, povezava denarnice, transakcija, plačilo ali program;
  - `.env.example` brez ključev;
  - oznaka »Data by Coingecko API« povsod, kjer so podatki;
  - objava na X z @coingecko_api in @superteam.
- **Izvirnost:**
  - »Build your own idea. The recipes are here to learn from. A recipe with a new skin won't be considered for prizes.«
  - Samo novo delo od 1. 12.
  - »Leaked keys take an entry out of the running.«

Meril za ocenjevanje in uteži na straneh, ki se naložijo brez JavaScripta, ni.

### Referenčne izvedbe (Builder Kit, `shared/recipes.js`)

| Sled | Recept | Kaj že dela | Endpointi |
|---|---|---|---|
| Consumer Apps | **Wallet interface** (live) | povezava Phantom ali prilepljen naslov; vsa stanja z oceno vrednosti, PnL po žetonu, **varnostna značka** (GT Score pod 40, zastavice), označeni tokenizirani delnice in zlato, 7-dnevni graf | balances, pnl, tokens/multi, token info, rwas/issuers |
| AI Agents | **24/7 market agent** (posnetek) | agent prebere novice, insights in premike ter razloži, **kaj pomenijo za imetja denarnice**; vsaka številka ima povezavo na klic | /news, /insights, search/trending, top_gainers_losers, balances, pnl, market_chart/range |
| Trading | **Screener with a decision log** (posnetek) | presejanje tokeniziranih delnic in žetonov, varnost, kaj dela »smart money«, ocena in zapis Buy/Watch/Avoid z razlogi | megafilter, rwas, coins/markets, tokens/multi, token info, top_holders, top_traders, pnl |
| Analytics | **Tokenized stocks on Solana** (live) | koliko zlata in delnic je tokeniziranih, izdajatelji iste delnice drug ob drugem, kje se trguje na Solani | categories, rwas, rwas market_chart in tickers, token pools, info, trades |

Vzorčne denarnice recepta (»picked from the top holders of xStocks and memecoins; labels describe the holdings, not the
owner«): `4gtnFprf…` xStocks trader, `E9LBfA9F…` delnice in stablecoini, `6QJzieMY…` memecoin whale.

**Posledica za nas.** »AI varuh denarnice« se močno prekriva z dvema receptoma: varnostna značka na imetjih je Wallet
interface, novice za imetja so market agent. »Solana Wrapped 2026« (pogled nazaj na leto, slog trgovanja, kartica) ni
pokrit z nobenim receptom.

## 2. Tri testne denarnice

Izbrane iz podatkov CoinGecko, enako kot vzorci v Builder Kitu. Oznake opisujejo trgovanje, ne lastnika.

| Profil | Naslov | Od kod | Kaj pokažejo podatki |
|---|---|---|---|
| Aktiven trgovec | `8wWW9nkfvyfAbcmS2iJPfuMMRiZhKkvoLntdHVDS5aSa` | top traders JUP | PnL: 16 žetonov, 1.926 poslov, realizirano +4,20 mio $; danes 78 žetonov za 4,73 $ |
| Dolgoročni imetnik | `6QqVvibpcQpju2QCqR7pdD4dzFKdAEDrCFAFCscFmCy6` | top holders JUP #37 | JUP za 3,28 mio $, 18 nakupov, 0 prodaj; realizirano +509 k $ |
| Memecoin degen | `Bapcdwy318WjUcQhUiZWgUksdZpRSWWWsXfvWKf31nH9` | top traders geeg (pump.fun, 30. 11.) | **3.373 žetonov, 26.776 poslov** od konca aprila 2026; realizirano +895 k $, nerealizirano −192 k $ |

Top traderji velikih žetonov (WIF) so boti z 100.000+ posli (`DCAK…`, po vsem videzu izvrševalci DCA). Za »človeške«
profile je treba filtrirati po številu poslov.

## 3. Endpointi na Solani: kaj vrnejo

Vsi endpointi spodaj so na planu Analyst vrnili 200.

### Denarnica

| Endpoint | Struktura | Zgodovina in straničenje | Opažanja |
|---|---|---|---|
| `/onchain/wallets/{a}/balances?networks=solana` | `data.attributes`: `total_value_usd`, `total_holdings`, `balances[]` (symbol, token_type spl/native, balance, price_usd, value_usd, coingecko_coin_id, total_reserve_in_usd) | samo trenutno stanje; `page`, `per_page` ≤ 100 | Solana mora v svoj klic (»same VM family«, sicer 400); 1–2 s; brez cene: 10 od 17 (degen), 18 od 78 (trgovec) |
| `/onchain/wallets/{a}/pnl?networks=solana` | `total_realized/unrealized_pnl_usd`, `total_tokens`, `token_stats[]` (realized/unrealized, average buy/sell price, buy/sell count, količine, USD) | **vsota celotne zgodovine, brez datumskega filtra**; `page`, `per_page` ≤ 300 (degen: 12 strani) | ni datumov (ne prvega nakupa ne zadnje prodaje); razvrščanje samo padajoče, zato najslabši zahteva vse strani; 0,8–1,4 s |
| `/onchain/networks/solana/wallets/{a}/trades` | `data[]`: block_timestamp, tx_hash, kind buy/sell, from/to token, količine, cene v USD, volume_in_usd, pool_dex, is_anomalous; `meta.next_cursor` | `from`/`to` **največ 30 dni**, brez njih zadnjih 7 dni; kurzor, `per_page` ≤ 300, najnovejši najprej; **sega vsaj do januarja 2025** (trgovec: 12 poslov 20.–24. 1. 2025) | celo leto 2026 je pokrito, a v 13 oknih s straničenjem; degen ima okoli 300 poslov na dan, torej okoli 90 klicev za leto; 0,3–2,7 s |
| `/onchain/networks/solana/wallets/{a}/transfers` | `data[]`: direction in/out, token, amount, from/to, block_timestamp; kurzor | enako okno 30 dni; **sega vsaj do junija 2024** (trgovec: 247 prenosov junija 2024) | **prenosi SOL niso podprti** (samo SPL); počasni: 1–7 s na klic |

### Žeton in trg

| Endpoint | Ugotovitve |
|---|---|
| `/onchain/networks/solana/tokens/{a}/info` | `gt_score` (0–100) in `gt_score_details` (pool, transaction, creation, info, holders), `gt_verified`, `holders.count` in porazdelitev (top 10, 11–20, 21–40, rest), mint in freeze authority, `developer_holding_percentage`, `launchpad_details` (pump.fun: graduation, migrated pool), kategorije. **`is_honeypot` je na Solani `"unknown"`**. Primer: geeg GT 71,9, 1.425 imetnikov, top 10 = 32 %; JUP GT 89,6, 825 k imetnikov. |
| `…/top_holders` | **največ 40 na Solani**; za največje imetnike je PnL večinoma prazen (`include_pnl_details` ga da le nekaterim). |
| `…/top_traders` | 50, z oznakami; žetoni po 1. 9. 2023 (BONK ne); stablecoini in wSOL ne. Pri velikih žetonih prevladujejo boti. |
| `…/holders_chart` | `days=30`: dnevno (25 točk); `days=max`: tedensko od **7. 10. 2024** (113 točk, JUP). |
| `/onchain/pools/megafilter?networks=solana` | 20 poolov na stran, ni `per_page`. Filtri: likvidnost, volumen, starost, davki, imetniki, top 10 %, `checks=good_gt_score,on_coingecko`. **`checks=no_honeypot` na Solani vrne prazen seznam** (dokumentacija: »Not supported for Solana«). |
| `/onchain/networks/solana/trending_pools` | 20 poolov; večinoma pump.fun žetoni, stari 1–3 dni. |
| OHLCV `…/pools/{pool}/ohlcv/day` | približno 182 sveč na klic kljub `limit=1000`; z `before_timestamp` gre nazaj (preverjeno do 2. 12. 2025). OHLCV je po poolu, ne po žetonu: najprej `tokens/{a}/pools`. |
| `/news` | seznam (brez `data`): title, url, image, author, posted_at, type, source_name, related_coin_ids; `coin_id`, `per_page` ≤ 20, skupaj največ 400 člankov. |
| `/insights` | seznam: title, description (kratek povzetek s številkami in virom), related_coin_ids, posted_at; `coin_id`, `from`/`to`. Na Analystu deluje (od 6. 10. 2026). |

### Plan in omejitve

- Analyst: **500 zahtevkov na minuto, 500.000 kreditov na mesec**, brezplačen za udeležence do 31. 12.; webhooki niso
  vključeni.
- Odgovori nimajo glav z omejitvami (samo `cache-control` z `max-age` 0–30 s); 429 ni bil dosežen.
- Krediti: okoli 80 za okoli 60 klicev. Nekateri klici torej stanejo več kot en kredit; dokumentacija cen po klicu ne navaja.
- Ključ mora biti na strežniku (Builder Kit: »never with the key in client code«).

## 4. Ideja »Solana Wrapped 2026«

**Izvedljivo, z omejitvami.** Sled: Consumer Apps, lahko pa tudi Analytics.

| Del | Vir | Ocena |
|---|---|---|
| P&L za leto 2026 | `trades` po 30-dnevnih oknih, P&L izračunan sam (FIFO iz cen v USD v vsakem poslu) | izvedljivo. Endpoint `pnl` je vsota celotne zgodovine in ga za leto ne moremo uporabiti; za okvir »vse skupaj« da prave številke |
| Najboljši in najslabši trade | `trades` (posamezni posli) + lastni FIFO po žetonu; ali `pnl.token_stats` za vso zgodovino | izvedljivo; za najslabšega je treba prebrati vse strani |
| Najdlje držan žeton | prvi nakup iz `trades` ali prvi prihod iz `transfers` (do 2024) + trenutno stanje iz `balances` | delno: žetoni, kupljeni pred januarjem 2025 ali prejeti izven DEX (airdrop, OTC), nimajo nakupa v `trades`. Primer imetnika: 18 nakupov JUP v PnL, v nobenem preizkušenem oknu `trades` pa nobenega posla |
| Slog trgovanja | iz `trades`: število poslov na dan, čas držanja, delež pump.fun in novih žetonov (`token info`: launchpad, starost poola), velikost pozicij, DEX-i | izvedljivo in najbolj izvirno |
| AI povzetek | model nad izračunanimi številkami (ne nad surovimi posli) | izvedljivo |
| Kartica za deljenje | slika (OG) + Solana: povezava denarnice, po želji mint kartice kot cNFT ali Blink | izvedljivo; Solana je zahtevana (povezava denarnice zadošča, mint je močnejši) |

**Stroški na denarnico za leto 2026:** povprečen uporabnik okoli 13–30 klicev. Hiperaktiven degen okoli 90 klicev za
`trades` (in več za `transfers`), kar traja 1–3 minute. Rešitev: priprava v ozadju z napredkom in predpomnjenje
rezultata.

## 5. Ideja »AI varuh denarnice«

**Izvedljivo, a se močno prekriva z referenčnima izvedbama.** Wallet interface že ima varnostno značko na imetjih,
market agent pa novice za imetja. Za nagrado bi potrebovali nekaj, česar recepta nimata:
- opozorila iz sprememb skozi čas: odliv imetnikov (`holders_chart`), koncentracija top 10, razvijalčev delež,
  pump.fun migracija;
- »kaj bi se zgodilo, če«;
- dejanje na Solani (npr. Blink za zamenjavo tveganega žetona).

Podatki za tveganja: `gt_score` in podrobnosti, mint in freeze authority, porazdelitev imetnikov, developer holding,
launchpad, likvidnost (`total_reserve_in_usd`), novice in insights.

Luknja: **honeypot na Solani ni na voljo** (`is_honeypot: "unknown"`, megafilter `no_honeypot` vrne prazno).

## 6. Luknje v podatkih

1. **PnL brez časa.** `wallets/pnl` je vsota celotne zgodovine, brez datumov in brez filtra po letu. Letni P&L je treba
   izračunati sam iz `trades`.
2. **Neskladje PnL.** Aktivni trgovec ima nerealiziranih −2,58 mio $ ob trenutnem stanju 4,73 $. Verjetno so žetoni, ki
   so zapustili denarnico s prenosom, šteti kot še v lasti. Za uporabnika je to zavajajoče, zato je treba nerealizirano
   računati iz `balances`.
3. **Kratka okna.** `trades` in `transfers` vrneta največ 30 dni na klic, s kurzorjem. Leto pomeni vsaj 13 klicev, za
   aktivne denarnice pa 100 in več.
4. **Starejša zgodovina.** Posli pred januarjem 2025 niso preverjeni (začetek pokritosti ni dokumentiran). Žetoni,
   kupljeni prej ali prejeti izven DEX, v `trades` nimajo nakupa.
5. **Ni prenosov SOL** (samo SPL). Vplačil in izplačil SOL na borzo ne vidimo, zato ni pravega »neto vložka«.
6. **Brez cen za del imetij.** 10 od 17 žetonov pri degenu nima cene (memecoini brez likvidnosti).
7. **Honeypot na Solani ni podprt.** Top holders samo 40 na Solani, PnL za velike imetnike pogosto prazen.
8. **Boti med top traderji.** Pri večjih žetonih jih je treba filtrirati, preden iz njih izpeljemo »smart money«.
9. **OHLCV** je po poolu, 182 sveč na klic.

## 7. Priporočilo

**Solana Wrapped 2026** v sledi Consumer Apps ali Analytics je izvirnejša od »AI varuha« (ta je blizu dvema
referenčnima receptoma), podatki pa jo podprejo. Jedro je lasten izračun letnega P&L in sloga trgovanja iz `trades`
(30-dnevna okna in kurzor, priprava v ozadju), ne endpoint `pnl`. Iz ideje varuha bi lahko vzeli en del (npr. »najbolj
tvegano, kar še držiš« iz `token info`) kot poglavje v Wrapped, ne kot samostojen izdelek.

## 8. Dodatek: »Will it survive?« (sled Analytics, Data & Media)

Ideja: preverba Solana memecoina s statistiko preživetja kohorte (koliko žetonov iz istega launchpada in obdobja je čez
7, 14 ali 30 dni še živih). Preverjeno 1. 12. 2026 z okoli 40 klici (`probe-dexes`, `probe-cohort`,
`probe-pool-history`, `probe-index-rate`, `probe-page-cap`).

### 8.1 Kohorta po obdobju in launchpadu: da, a samo dokler je mlada

- **DEX-i in launchpadi imajo svoje id-je** (`/onchain/networks/solana/dexes`, 40 na Solani):
  - pump.fun: `pump-fun` (krivulja) in `pumpswap` (po »diplomi«);
  - letsbonk: `letsbonk-fun`;
  - Raydium: `raydium-launchlab`;
  - Meteora: `meteora-dbc`, `meteora-damm-v2`;
  - drugi: `bags-fm`, `heaven`, `moonit`, `moonshot`, `boop-fun`, `raydium`, `orca`.
- **Megafilter** sprejme `networks=solana`, `dexes=<en id>`, `pool_created_hour_min/max` (starost v urah) in
  `sort=pool_created_at_desc`. Vrne 20 poolov na stran, skupnega števila ne. Do strani 1000 omejitve ni bilo; stran
  2400 je bila prazna, ker je bilo podatkov konec.
- **`include_unknown_honeypot_tokens` vrne 400**, ker zahteva preverbo honeypota, ki na Solani ni podprta.
- **`/onchain/categories/pump-fun/pools`** vrača samo najnovejše poole (20 v 24 sekundah), kohorte iz preteklosti iz
  njega ne dobimo.
- **Indeks se z leti prazni.** Gostota pump.fun poolov v megafiltru po starosti:

  | Starost | Pooli na dan v indeksu |
  |---|---|
  | zadnja ura | okoli 40.000 |
  | 7–8 dni | okoli 53.000 |
  | 14–15 dni | okoli 1.200 |
  | 21–22 dni | okoli 520 |
  | 30–60 dni | okoli 200 |

  Po okoli 8–14 dneh izgine okoli 98 % poolov. **Kohorta izpred 30–60 dni iz megafiltra je zato pristranska v korist
  preživelih**, čeprav vsebuje tudi nekaj poolov brez poslov (likvidnost 0–100 $). Brez pristranskosti dobimo kohorto
  samo, če jo shranimo, dokler je mlada (do okoli 7 dni). Za hackathon to pomeni:
  - zbiranje začnemo takoj;
  - danes zajamemo še zadnjih 7 dni (24. 11.–1. 12.);
  - do 15. 12. imamo preživetje do okoli 21 dni;
  - 30-dnevnega preživetja do roka pošteno ne moremo izmeriti.
- **Navidezna likvidnost krivulje.** Pooli na pump.fun krivulji kažejo okoli 1.600 $ `reserve_in_usd` tudi brez enega
  posla. Smrt poola je treba meriti z volumnom in posli, ne z likvidnostjo.

### 8.2 Zgodovina mrtvih poolov: OHLCV da, likvidnost ne

- **OHLCV mrtvega poola vrne sveče, a samo za intervale s posli.** Primeri:
  - CHIBIKO (krivulja, 0 poslov v 24 h): 3 dnevne in 4 urne sveče med 1. in 27. 11.;
  - CRUMB (po diplomi, likvidnost 2 $): 7 dnevnih in 14 urnih sveč.

  Zadnja sveča je torej čas zadnjega posla, kar je dobra mera smrti. Za ceno na 7. ali 30. dan je treba vrednost
  prenesti naprej iz zadnje sveče.
- **Zgodovine likvidnosti ni.** Pool vrne samo trenutno `reserve_in_usd`; preteklih rezerv ni v nobenem preizkušenem
  endpointu. Preživetje merimo z aktivnostjo (posli, volumen) in ceno (padec od vrha), ne z likvidnostjo na 7. in
  30. dan.
- **Neodprto:** ali OHLCV ostane na voljo za poole, ki izpadejo iz megafiltra. Seznam 20 poolov izpred 7–8 dni je
  shranjen v `out/index-rate-created-7-8-days-ago.json`; čez teden dni preveri njihov OHLCV.
- OHLCV obstaja tudi na ravni žetona (`/tokens/{address}/ohlcv/{tf}`, najlikvidnejši pool; tako ga uporablja recept
  Wallet interface), zato iskanje poola ni nujno.

### 8.3 Token Info na Solani (`/onchain/networks/solana/tokens/{a}/info`)

- **GT Score:** `gt_score` (0–100) in `gt_score_details` (`pool`, `transaction`, `creation`, `info`, `holders`),
  `gt_verified`.
- **Pooblastila:** `mint_authority`, `freeze_authority` (vrednosti "yes"/"no").
- **Oznake:** `is_honeypot` (na Solani vedno `"unknown"`), `is_nsfw`.
- **Imetniki:** `holders.count` in `holders.distribution_percentage` (`top_10`, `11_20`, `21_40`, `rest`) z
  `last_updated`.
- **Razvijalec:** `developer_address`, `developer_holding_percentage`.
- **Launchpad:** `launchpad_details` (`graduation_percentage`, `completed`, `completed_at`,
  `migrated_destination_pool_address`), samo za žetone s krivuljo.
- **Ostalo:** `categories` (npr. "Pump Fun"), `coingecko_coin_id` (pri majhnih memecoinih null), metapodatki.

Primeri:

| Žeton | GT | Imetniki | Krivulja | Delež razvijalca |
|---|---|---|---|---|
| CHIBIKO | 28 | 1 (top 10 = 100 %) | 0 % | 1,58 % |
| CRUMB | 38 | `count: null`, chart pa pravi 5 | diplomiral | – |
| forest | 39 | 10 | 4,85 % | – |

Varnostne oznake za Solano so torej pooblastila, koncentracija, delež razvijalca in GT Score; honeypota ni.

### 8.4 Top holders in holders chart za majhne memecoine: delujeta

- **`top_holders`** vrne toliko, kolikor imetnikov je: 1 (CHIBIKO), 5 (CRUMB), 10 (forest); največ 40. Pool je označen
  z `label: "LP"`, zato ga lahko izločimo iz koncentracije (tako dela recept Screener).
- **`holders_chart days=max`** je tedenski: 2–6 točk za te žetone (forest: 35 → 15 imetnikov). Prva točka je teden
  pred nastankom poola (tedenski predal).

### 8.5 Nedavni posli poola (`/onchain/networks/solana/pools/{p}/trades`)

- Vrne zadnje posle (do 300, zadnjih 24 ur): `kind` buy/sell, `volume_in_usd`, `tx_from_address`, čas.
- Primer forest: 10 poslov, 4 nakupi, 6 prodaj, 3 kupci in 4 prodajalci.
- Mrtvi pooli: 0 vrstic. Za pritisk prodaje je to dovolj, za zgodovino ne.
- Za cel žeton čez vse poole obstaja tudi `/onchain/networks/solana/tokens/{a}/trades` (recept Tokenized stocks).
- Okna `m5…h24` z buys, sells, buyers in sellers so že v vsaki vrstici megafiltra, brez dodatnega klica.

### 8.6 Ocena klicev

| Opravilo | Klici |
|---|---|
| **Ena preverba žetona:** token info, top holders, holders chart, token OHLCV (hour), token trades; kohortne stopnje iz lastne baze | **5–6** |
| **Dnevni zajem kohorte:** vsi novi pump.fun pooli dneva (30.000–50.000) po 20 na stran | 1.500–2.500 (okoli 5 minut pri 500/min; okoli 75.000 kreditov na mesec) |
| Isto samo za diplomirane (`pumpswap`) in manjše launchpade (letsbonk, LaunchLab, Meteora DBC, Bags) | nekaj deset |
| **Dnevna osvežitev preživetja:** OHLCV za vzorec, npr. 1.000 poolov na kohorto pri starosti 1, 7, 14 dni | okoli 3.000 |
| Alternativa: štetje živih iz megafiltra (`tx_count_min=1`, `tx_count_duration=24h`) za okno kohorte | okoli število živih / 20 |
| **Enkratni zajem zadnjih 7 dni** (vse pump.fun) | okoli 10.000–15.000 |

Priporočilo: **vzorec** (npr. 1.000 naključnih strani na launchpad na dan) namesto vseh. Plan Analyst (500.000
kreditov) to zmore do konca hackathona z veliko rezerve.

### 8.7 Recepti Builder Kita (iz `xray.json` vsakega recepta)

- **Wallet interface (Consumer):**
  - stanja iz `balances`; skupna vrednost brez žetonov pod 10 k$ likvidnosti;
  - logotipi prek `tokens/multi` (30 naenkrat);
  - PnL po žetonu in skupaj;
  - varnostna značka iz token info za prvih 8 imetij: mint ali freeze, top 10 nad 50 %, GT pod 40;
  - označene tokenizirane delnice (indeks naslovov iz `rwas/issuers`);
  - 7-dnevni graf iz token OHLCV.
- **24/7 market agent (AI Agents):**
  - stanja, povezana z novicami in insights prek `related_coin_ids`;
  - premik cene od objave novice (`market_chart/range`);
  - trg (`/global`), premiki (`top_gainers_losers`), trending, PnL;
  - povzetek, kjer vsaka številka kaže na klic;
  - lasten ključ modela v brskalniku.
- **Screener with a decision log (Trading):**
  - dve poti: tokenizirane delnice in žetoni prek megafiltra;
  - varnost (token info, top holders brez LP);
  - smart money (top traders in njihov PnL: »net buying, holding, split or out«);
  - momentum iz vrstic megafiltra;
  - ocena 0–100 iz štirih delov z zaporami: mint ali freeze, top 10 nad 60 %, razvijalec nad 20 %;
  - Buy/Watch/Avoid z razlogi in obvestilo na Telegram.
- **Tokenized stocks on Solana (Analytics):**
  - delež tokeniziranega zlata in delnic;
  - vsi izdajatelji iste delnice;
  - zgodovina cene in tržne kapitalizacije;
  - Solana pooli in mesta trgovanja;
  - imetniki;
  - posli v živo (vsakih 5 s);
  - gibanje cene, ko je borza NYSE zaprta;
  - lestvica izdajateljev.

**Kje se »Will it survive?« razlikuje.** Noben recept ne meri preživetja skozi čas in ne primerja žetona z njegovo
kohorto. Najbližji je Screener (trenutna ocena enega žetona z varnostnimi zaporami). Če preverba žetona postane kartica
z oceno, je to zelo blizu njemu. Jedro mora biti statistika kohorte: krivulje preživetja po launchpadu, deležu
razvijalca, koncentraciji ob nastanku in uri lansiranja. Žeton dobi samo svoje mesto na teh krivuljah.

### 8.8 Izvedljivost

**Izvedljivo, s pošteno omejitvijo časa.**
- Preživetje do okoli 21 dni brez pristranskosti preživelih je mogoče, če kohorte zajemamo od zdaj naprej in danes
  zajamemo še zadnjih 7 dni.
- 30-dnevno preživetje do 15. 12. ni mogoče brez pristranskosti. Lahko ga pokažemo kot »spodnjo mejo iz indeksa« z
  jasno oznako.
- Merilo smrti so posli in volumen, ne likvidnost.
- Lastnosti ob nastanku (razvijalec, koncentracija, GT Score) moramo shraniti ob zajemu: token info kaže samo trenutno
  stanje.

## 9. Solana Pulse: zajem kohort (od 1. 12. 2026)

### 9.1 Kaj teče

| Skripta | Kaj dela | Klici |
|---|---|---|
| `scripts/pulse/capture.ts` | vzorec poolov zadnjih 24 h po launchpadu + Token Info vsakega žetona | okoli 1.100 na dan |
| `capture.ts --backfill` | enkratni zajem dni 1–7 (manjši vzorec) + dnevi od nastanka iz urnega OHLCV | okoli 2.900 (1. 12., enkrat) |
| `capture.ts --window 24,48` | nadomestni zajem zamujenega dne (sproži ga `daily.ts` sam) | po potrebi |
| `scripts/pulse/refresh.ts` | dnevni posnetek vseh sledenih poolov (do 22 dni): posli, kupci, prodajalci, volumen, likvidnost, krivulja, najkrajše okno s poslom; pri diplomiranih žetonih se bere pool, v katerega so se preselili | 1 na 30 poolov |
| `scripts/pulse/graduated.ts` | OHLCV novega poola diplomiranih žetonov za dneve, zgrajene za nazaj | 1 na žeton |
| `scripts/pulse/status.ts` | stanje, poraba, prve krivulje preživetja | 0 |
| `scripts/pulse/daily.ts` | vse zgoraj po vrsti (refresh, nadomestni zajem, capture, graduated, status), zapisnik v `data/logs/` | – |

- **Shramba:** `data/pulse.sqlite` (vgrajeni `node:sqlite`, `data/` je v `.gitignore`).
- **Poraba:** vsak klic se pred izvedbo zapiše v tabelo `usage`. Pri meji (`PULSE_DAILY_CALL_LIMIT`, privzeto 4.500) se
  opravilo ustavi, shranjeno ostane, naslednji zagon nadaljuje. Hitrost je 240 klicev na minuto, pol plana.

**Vzorčenje.** Megafilter, razvrščen po času nastanka, je seznam vseh indeksiranih poolov okna. Vzamemo cele strani,
enakomerno razporejene od naključnega začetka (sistematičen vzorec). Vsak pool ima enako možnost, aktiven ali ne, in
vzorec pokrije ves dan.

| Launchpad | Velikost vzorca na dan |
|---|---|
| pump-fun | 400 |
| pumpswap | 250 |
| letsbonk-fun, raydium-launchlab, meteora-dbc, bags-fm, heaven, moonit, boop-fun | po 100 |

### 9.2 Prvi zajem (1. 12. 2026)

- **Dnevni zajem 17:47–17:55 UTC:** 1.013 poolov, vsi s Token Info, 1.112 klicev.
- **Zajem dni 1–7 17:56–18:2x UTC:** 1.001 pool, 2.872 klicev.
- **Skupaj 2.014 poolov in 4.039 klicev pulse;** raziskava tega dne je porabila še okoli 300.

| Launchpad | Pooli v indeksu v 24 h | Dnevni vzorec | Za nazaj (dnevi 1–7) |
|---|---|---|---|
| pump-fun | okoli 41.000 | 400 | 420 |
| pumpswap | okoli 2.900 | 260 | 280 |
| meteora-dbc | okoli 1.760 | 100 | 140 |
| raydium-launchlab | okoli 380 | 100 | 104 |
| bags-fm | okoli 120 | 100 | 129 |
| letsbonk-fun | okoli 60 | 48 (vsi) | 107 |
| moonit | okoli 20 | 5 | 60 |
| heaven, boop-fun | 0 | 0 | 0 |

- **Indeks se prazni že od 7. dne.** Pump.fun ima za dneve 1–6 po okoli 1.800 strani, za 7. dan le še 252, zato je
  kohorta 7. dne pristranska.
- **Lastnosti ob nastanku:** mint in freeze authority sta pri vseh vzorčenih žetonih izklopljeni (pump.fun in drugi
  launchpadi ju ugasnejo ob ustvarjanju), zato kot ločilo nista uporabni. Ločijo GT Score, delež top 10, delež
  razvijalca in krivulja.
- **Diplomiranje pri `meteora-dbc` (89 %) in `bags-fm` (38 %) je resnično, a takojšnje** (preverjeno 2. 12. na
  vzorcu 16 diplomiranih in 6 kontrolnih žetonov, `scripts/probe-graduation.ts`):
  - pri vseh 16 obstaja preseljeni pool `meteora-damm-v2`, nastal **0–20 minut po launch poolu**; `completed_at` se
    ujema s časom nastanka novega poola;
  - po selitvi ima launch pool 0–10 $ likvidnosti, novi pool pa **0–3 $**. Posle v zadnjih 24 h imajo le 3 od 16
    (npr. Haruka 1.659 poslov in 68 k$ volumna);
  - kontrolni (nediplomirani) imajo krivuljo pod 0,2 % in okoli 2.000 $ navidezne likvidnosti krivulje, brez poslov;
  - razlaga: krivuljo v nekaj minutah odkupi en kupec ali skupina (bundle), žeton se preseli, likvidnost novega poola
    nato izgine. Diploma pri teh launchpadih zato **ni znak uspeha**. Definicija preživetja to že pravilno obravnava,
    ker žeton ocenjuje po poslih v novem poolu. V aplikaciji »diplomiral v < 1 h« ne prikazujemo kot uspeh.

### 9.3 Predlog definicije »preživel na dan N« (odločiš ti)

V 24 urah dneva N po nastanku (dan 0 = prvih 24 ur) mora držati vse tole:

1. **Volumen ≥ 500 $.** Pod tem en sam prodajalec za 50 $ premakne ceno za več deset odstotkov, kar ni trg.
2. **≥ 10 poslov in ≥ 3 različni kupci** (iz dnevnega posnetka). To izloči trgovanje ene denarnice same s seboj in
   posamezne bote.
3. **Za dneve, zgrajene za nazaj** (OHLCV nima števila poslov): posli v **≥ 3 različnih urah**. Tako izločimo en sam
   izbruh, npr. izčrpanje likvidnosti v eni uri.
4. **Diplomiran žeton** se ocenjuje po poolu, v katerega se je preselil (diploma ni smrt). Navidezna likvidnost
   krivulje se ne šteje nikjer.

Prvi rezultati iz zgodovine za nazaj s to definicijo (brez popravka za diplomirane, ki ga doda `graduated.ts`):

| Launchpad | Dan 0 | Dan 1 | Dan 3 | Dan 7 |
|---|---|---|---|---|
| pump-fun | 11 % | 1 % | 0 % | 0 % |
| pumpswap (diplomirani) | 31 % | 4 % | 4 % | 5 % |
| raydium-launchlab | 13 % | 0 % | – | – |
| letsbonk-fun | 10 % | 0 % | – | – |

Pri blažji meji (100 $, 1 ura) se številke skoraj ne spremenijo: memecoini umrejo v prvih urah. Krivulja bo zato
zanimiva v urah dneva 0, ne le po dnevih. Urni OHLCV to omogoča.

**Potrjeno 2. 12. 2026:** zgornja definicija je privzeta (`default`). Za prikaz robustnosti obstaja še stroga
različica (`strict`: ≥ 5.000 $, ≥ 25 poslov, ≥ 10 kupcev). Obe sta v `scripts/pulse/definitions.ts`, izbira s
`--definition default|strict`.

### 9.3a Čas smrti iz minutnega OHLCV (2. 12. 2026)

> **Popravek 2. 12. 2026 (popoldne):** številke v 9.3a in 9.3b so izračunane s prvotnim pravilom, ki je drobnim poslom
> po izbruhu dovolil podaljšati »življenje« do 24 ur. Pri 6 h in 24 h so zato previsoke. Veljavne številke po popravku
> so v 9.8.

- **Vir.** Minutni OHLCV (`/pools/{p}/ohlcv/minute`) vrne samo minute s posli, najnovejše najprej, največ 1.000 na klic
  (`before_timestamp` za starejše). Za mrtev pool en klic pokrije celo življenje. Pri diplomiranih žetonih se prebere še
  novi pool, minute se seštejejo. 2.253 poolov in 417 preseljenih je stalo 2.695 klicev; 2.249 zgodovin je popolnih
  (4 aktivni pooli so presegli 4 strani). Shranjeno je 70.521 minut, baza ima 13 MB.
- **Zadnji pravi posel** je konec zadnjega 24-urnega okna, ki izpolni definicijo: volumen in **aktivne minute kot spodnja
  meja za posle**. Življenjska doba je zadnji pravi posel minus nastanek, 0 če okno nikoli ne zadosti. Pool, ki definicijo
  izpolni še v zadnjih 24 urah pred branjem, je živ (cenzuriran). Kupcev OHLCV ne kaže, zato pogoja kupcev tu ni.
  Ocena preživetja je zaradi spodnje meje rahlo prenizka.
- **Krivulja:** Kaplan–Meier po launchpadu, ker so kohorte različno stare (`scripts/pulse/survival.ts`, točke tudi v
  `out/survival-<definicija>.json`). Ob vsakem odstotku je število poolov, ki so bili tisti trenutek še opazovani in živi.

| Launchpad | Pooli | Kdaj živ | Mediana med živimi | 1 h | 6 h | 24 h | 3 d | 7 d |
|---|---|---|---|---|---|---|---|---|
| **privzeta** | | | | | | | | |
| pump-fun | 820 | 10 % | 15,2 h | 8,9 % | 6,3 % | 2,2 % | 0,3 % | 0 % |
| pumpswap | 540 | 58 % | 8,0 h | 42,8 % | 35,0 % | 17,1 % | 6,1 % | 3,5 % (n = 3) |
| meteora-dbc | 240 | 40 % | 60 min | 20,0 % | 11,7 % | 7,8 % | – | – |
| bags-fm | 229 | 27 % | 15 min | 3,1 % | 1,3 % | 0 % | 0 % | 0 % |
| raydium-launchlab | 204 | 13 % | 14,7 h | 11,8 % | 9,8 % | 4,6 % | 2,0 % | 0 % |
| letsbonk-fun | 155 | 9 % | 6,1 h | 7,7 % | 5,2 % | 1,9 % | 0 % | 0 % |
| moonit | 65 | 0 % | – | 0 % | 0 % | 0 % | 0 % | 0 % |
| **stroga** | | | | | | | | |
| pump-fun | 820 | 3 % | 23,7 h | 2,8 % | 2,7 % | 0,9 % | 0 % | 0 % |
| pumpswap | 540 | 33 % | 8,5 h | 26,7 % | 19,8 % | 8,3 % | 2,6 % | 1,2 % (n = 2) |
| meteora-dbc | 240 | 6 % | 1,3 h | 3,8 % | 1,7 % | 0,6 % | 0 % | 0 % |
| bags-fm | 229 | 0,4 % | 21,3 h | 0,4 % | 0,4 % | 0 % | 0 % | 0 % |
| raydium-launchlab | 204 | 6 % | 24,1 h | 6,4 % | 5,9 % | 3,3 % | 1,0 % | – |
| letsbonk-fun | 155 | 4 % | 20,8 h | 3,9 % | 3,2 % | 0 % | 0 % | 0 % |
| moonit | 65 | 0 % | – | 0 % | 0 % | 0 % | 0 % | 0 % |

Mediana čez vse poole je povsod 0 (pumpswap 24 min), ker večina žetonov definicije ne izpolni nikoli. Zato je bolj
povedna mediana med pooli, ki so bili kdaj živi. Opombe:
- Po 3 in 7 dneh je vzorcev malo (0–8 živih) in vsi so iz zajema za nazaj. Kohorta 7. dne je pristranska (9.2), zato
  ti številki še nista zanesljivi.
- Pumpswap so že diplomirani žetoni, zato je pri njih delež živih višji. Življenje na krivulji pump.fun pred diplomo
  pri njih ni zajeto.
- Vrstni red launchpadov je pri obeh definicijah enak, kar kaže na robustnost.
- Meteora DBC ima 40 % kdaj živih, a mediano 60 min. To se ujema s takojšnjim diplomiranjem (9.2).

### 9.3b Glavni uvidi za aplikacijo (2. 12. 2026)
> **Popravek 2. 12. 2026 (popoldne):** glej opombo v 9.3a; veljavne številke so v 9.8.

`scripts/pulse/insights.ts` (rezultat tudi v `out/insights.json`, korak v `daily.ts`). Metodologija za aplikacijo je v
[docs/kako-merimo.md](docs/kako-merimo.md). Deleži imajo 95-odstotni interval zaupanja (Wilson), v oklepaju.

**A. Nikoli živi** (pooli, stari ≥ 24 h ob branju):

| Launchpad | n | Privzeta | Stroga |
|---|---|---|---|
| pump-fun | 660 | 88,9 % (86,3–91,1) | 96,7 % (95,0–97,8) |
| pumpswap | 420 | 41,7 % (37,0–46,4) | 64,5 % (59,8–68,9) |
| bags-fm | 212 | 71,7 % (65,3–77,3) | 99,5 % (97,4–99,9) |
| meteora-dbc | 190 | 58,4 % (51,3–65,2) | 92,6 % (88,0–95,6) |
| raydium-launchlab | 164 | 86,0 % (79,8–90,5) | 93,3 % (88,4–96,2) |
| letsbonk-fun | 114 | 91,2 % (84,6–95,2) | 97,4 % (92,5–99,1) |
| moonit | 63 | 100 % (94,3–100) | 100 % (94,3–100) |

**B. Diplomiranje na Meteora DBC in Bags**: vsi diplomirani v vzorcu (214 in 86, ne le 16). Novi pool je vedno
Meteora DAMM v2. Za posle po diplomi štejejo šele minute po minuti diplome.

| | Meteora DBC | Bags |
|---|---|---|
| diplomirani / vzorec | 214 / 240 = 89,2 % (84,6–92,5) | 86 / 229 = 37,6 % (31,5–44,0) |
| čas do diplome: mediana, 90. percentil | 1,6 min, 15,1 min | 5,4 min, 5,7 min |
| diplomirani v 60 min | 99,5 % (97,4–99,9) | 100 % (95,7–100) |
| likvidnost novega poola (ob zadnjem branju 2. 12.): mediana | 1 $ | 0 $ |
| novi pool pod 100 $ likvidnosti | 100 % (98,2–100) | 97,7 % (91,9–99,4) |
| prvih 24 h po diplomi: mediana volumna, minut s posli | 355 $, 7 | 1.798 $, 8 |
| brez posla po diplomi | 3,7 % (1,9–7,2) | 0 % (0–4,3) |
| kdaj živ po diplomi, privzeta | 23,4 % (18,2–29,5) | 18,6 % (11,8–28,1) |
| kdaj živ po diplomi, stroga | 2,3 % (1,0–5,4) | 1,2 % (0,2–6,3) |

Trditev je trdna: diploma na teh launchpadih je takojšnja (v minutah) in skoraj nikoli ne vodi do trajnega trga. Po
strogi definiciji je po diplomi kdaj živih 1–2 %. Omejitev: likvidnost je trenutna, ne ob diplomi (zgodovine
likvidnosti ni). Da je bila ob diplomi višja in je izginila, kažejo posli v prvih minutah po diplomi.

**C. pump.fun → PumpSwap kot pogojna verjetnost.** Krivulja PumpSwap je pogojena z diplomo, zato je s krivuljo pump.fun
neposredno ne primerjamo.

| Privzeta (stroga) | 1 h | 6 h | 1 d | 3 d | 7 d |
|---|---|---|---|---|---|
| pump.fun od starta (n = 820) | 8,9 % (2,8) | 6,3 (2,7) | 2,2 (0,9) | 0,3 (0) | 0 (0) |
| PumpSwap po diplomi (n = 540) | 42,8 (26,7) | 35,0 (19,8) | 17,1 (8,3) | 6,1 (2,6) | 3,5 (1,2) |
| na vsak start pump.fun, t po diplomi | 0,7 (0,4) | 0,6 (0,3) | 0,3 (0,1) | 0,1 (0) | 0,1 (0) |
| pump.fun, če živ po 1 h | 100 | 71,2 (95,7) | 24,9 (32,2) | 3,0 (0) | 0 (0) |
| PumpSwap, če živ po 1 h | 100 | 81,8 (74,3) | 40,0 (31,1) | 14,2 (9,8) | 8,3 (4,4) |

- P(diploma | start na pump.fun) = 1,7 % (0,8–3,4), 7 od 420 poolov, katerih stanje je bilo prebrano pri starosti
  ≥ 24 h (zajem za nazaj). Stanje, prebrano ob rojstvu, kasnejših diplom ne vidi; dnevni posnetki ga od 2. 12. naprej
  posodabljajo.
- Pri 3 in 7 dneh je živih le 0–8 poolov, zato te točke še niso zanesljive.
- `lifetimes.ts` od 2. 12. znova prebere poole, pri katerih je diploma odkrita po zadnjem branju. Prej pri teh žetonih
  manjkajo minute novega poola.
- Pri 96 od 540 vzorčenih poolov PumpSwap Token Info kaže na drug pool istega žetona. Minute obeh štejemo skupaj kot
  trgovanje žetona.

### 9.8 Delovni prostor: preverba strani (2. 12. 2026, popoldne)

`scripts/pulse/workspace.ts` (izpis in `out/workspace.json`). Podatki: 2.253 poolov iz lokalne baze (enaki kot v Neonu
po prvem zagonu v oblaku), zajem za nazaj 23.–30. 11. in dnevni zajem 30. 11.–1. 12. Obe definiciji, n povsod.

**Popravek pravila časa smrti.** Prvotno pravilo je dovolilo drobnim poslom po izbruhu podaljšati življenje do 24 ur.
Od 91 smrti pri 12–24 h jih je imelo 85 v zadnjih 6 urah manj kot 125 $ volumna. Pri kdaj živih poolih se 95 %
volumna zgodi v mediani v 16 minutah. Novo pravilo zahteva še sprotno hitrost (v zadnji uri ≥ 1/24 dnevnega praga). Pool
je ob branju živ, če je imel tak posel v zadnjih 6 urah. Vse spodnje številke so po popravku. Krivulje so nižje, zlasti
pri 6 h in 24 h.

**1. Lijak** (privzeta / stroga; KM delež živih, v oklepaju število poolov, ki so takrat še opazovani in živi):

| Launchpad | izidov na dan | vzorec | trgovani | kdaj živi | živi 1 h | živi 24 h | diplomirani* | živi 7 d |
|---|---|---|---|---|---|---|---|---|
| pump-fun | ~41.000 | 820 | 99,6 % | 8,5 / 2,4 % | 5,6 % (46) / 2,2 % (18) | 1,0 % (8) / 0,2 % (2) | 1,7 % [0,8–3,4] n = 420 | 0 / 0 |
| pumpswap | ~2.900 | 540 | 99,6 % | 55,9 / 31,9 % | 25,2 % (136) / 21,5 % (116) | 5,5 % (26) / 3,3 % (15) | – (že diplomirani) | 1,6 % (3) / 0,9 % (2) |
| meteora-dbc | ~1.800 | 240 | 100 % | 40,0 / 6,3 % | 12,1 % (29) / 3,3 % (8) | 0,8 % (2) / 0,4 % (1) | 87,9 % [81,4–92,3] n = 140 | – |
| bags-fm | ~120 | 229 | 100 % | 25,8 / 0,4 % | 0,9 % (2) / 0,4 % (1) | 0 / 0 | 61,2 % [52,6–69,2] n = 129 | – |
| raydium-launchlab | ~380 | 204 | 99,5 % | 12,3 / 5,4 % | 8,8 % (18) / 3,9 % (8) | 2,0 % (4) / 1,5 % (3) | 4,8 % [2,1–10,8] n = 104 | – |
| letsbonk-fun | ~60 | 155 | 99,4 % | 7,1 / 3,9 % | 5,2 % (8) / 3,2 % (5) | 0 / 0 | 0,9 % [0,2–5,1] n = 107 | – |
| moonit | ~20 | 65 | 98,5 % | 0 / 0 | 0 | 0 | 0 % [0–6,0] n = 60 | – |

\* Med pooli, katerih stanje je bilo prebrano pri starosti ≥ 24 h. Pri Meteora DBC in Bags je diploma takojšnja in ni
znak uspeha (9.3b).

Omejitve:
- Stopnje niso gnezdene: diplomiran žeton je lahko mrtev, živ žeton ni nujno diplomiral. Lijak je zato zaporedje
  deležev od izida, ne pa strogo gnezdenje.
- Pri 7 d je opazovanih največ 3 pooli. Ta stopnja bo smiselna šele okoli 9. 12.
- Število izidov na dan je ocena iz števila strani megafiltra (20 poolov na stran) v dnevnem zajemu.

**2. Kill zone** (vsi launchpadi; pri pump.fun in PumpSwap ločeno v `out/workspace.json`):

| | privzeta | stroga |
|---|---|---|
| kdaj živi / pooli | 563 / 2.253 | 225 / 2.253 |
| čas smrti med kdaj živimi: Q1, mediana, Q3 | 21 min, 51 min, 1,8 h | 57 min, 1,4 h, 7,6 h |
| smrti po starosti | < 15 min 77, 15–60 min 246, 1–3 h 134, 3–24 h 58, > 1 d 23 | 15–60 min 68, 1–3 h 87, 3–24 h 42, > 1 d 12 |
| živ 24 h od izida | 2,0 % (40) | 1,1 % (21) |
| živ 24 h, če živ po 1 h | 19,3 % = **9,4-krat** | 16,6 % = 14,4-krat |
| živ 24 h, če živ po 3 h | 43,5 % = **21-krat** | 37,0 % = 32-krat |
| živ 24 h, če živ po 6 h | 49,5 % = 24-krat | 43,9 % = 38-krat |

- **Kill zone je prvih 15–60 minut:** 246 od 538 opaženih smrti (privzeta). Prelom je pri 3 urah: kdor jih preživi, ima
  skoraj polovično možnost, da preživi dan.
- Zadnji posel kakršne koli velikosti (brez definicije) ima mediano 1,1 h, Q3 pa 3,2 d. Drobni posli tečejo še dolgo
  po smrti trga.
- pump.fun sam: živ 24 h 1,0 % (8), če živ po 1 h 18,6 % (17,8-krat), n = 46 pri 1 h. Pri strogi definiciji je n
  premajhen (18 pri 1 h, 2 pri 24 h).

**3. Loterija: cen še ni.** Shranjene minute so imele samo čas in volumen, odgovor OHLCV pa vsebuje tudi ceno. Od
2. 12. se shranjujejo `open`, `high` in `close` (brez dodatnih klicev za nove poole).
- Predlog poštene izhodiščne cene: volumsko tehtana cena minut 5–15 po izidu. Prve minute pripadajo sniperjem in
  bundlu ob izidu.
- Vrh: najvišja zaključna cena kasnejše minute z ≥ 50 $ volumna, da en sam drobni posel ne naredi »100x«.
- Prikaz: »1 od N« z intervalom (obrnjen Wilsonov interval deleža). Pooli brez posla v minutah 5–15 so izločeni in
  prešteti.
- Občutljivost: isto za izhodišče 1–5 min in 15–30 min, da se vidi, koliko izbira premakne rezultat.
- Prve številke bodo iz poolov od 2. 12. naprej (okoli 1.000 na dan). Za za nazaj bi bilo treba minute obstoječih
  2.253 poolov prebrati znova (okoli 2.700 klicev).

**4. Toplotna karta: samo po uri, in še to ne zanesljivo.**
- Dan v tednu × ura ni izvedljiv: vsak dan v tednu je v podatkih le 1–2-krat, 46 od 168 celic je praznih, mediana
  celice je 14 poolov.
- Po uri (vsi launchpadi skupaj) se delež kdaj živih razlikuje (χ² p < 0,001; 3–43 %). Razlika pa izvira večinoma iz
  mešanice launchpadov po urah, ker so bili vzorci za nazaj zajeti v različnih urah.
- Znotraj pump.fun po 4-urnih blokih razlike ni (privzeta p = 0,38: 5,7–12,5 %; stroga p = 0,67).
- Živi 24 h po urah: 0–4 pooli na celico, neuporabno.
- Priporočilo: 24 stolpcev po uri za »kdaj živ« in »živ 1 h«, ločeno po launchpadu, celice z n < 50 zasenčene. Dan v
  tednu šele po ≥ 3 tednih dnevnega zajema.

**5. Sestavine Degen Indexa po dnevih** (utež = izidi / vzorec po launchpadu):
- Izidov na dan okoli 46.000 (dnevni zajem). Zajem za nazaj kaže 38.000–42.000, 23. 11. pa le 5.900 zaradi praznjenja
  indeksa. Dnevi za nazaj zato za indeks niso uporabni.
- Živi 24 h (tehtano): 0,3–3,3 % (privzeta) po dnevih.
- Diplome: za dnevni zajem še ni (stanje je prebrano ob rojstvu, posnetki ga posodabljajo od 2. 12.).
- **Skupnega volumna iz vzorca ni mogoče oceniti.** 10 poolov ima 52 % volumna vzorca, en pool PumpSwap 47 mio $ v
  prvih 24 h. Z utežmi to da 0,15–3,7 mrd $ na dan, kar je šum. Robustna mera je mediana volumna v prvih 24 h na pool:
  pump.fun 377 $, PumpSwap 33.398 $, Meteora DBC 2.709 $, Bags 316 $.

**6. Teme iz simbolov: ne zanesljivo.**
- Shranjeno je samo ime poola (simbol / kotirni žeton). Imena in opisa žetona nimamo, kategorije CoinGecko pa so pri
  98 % prazne ali »Pump Fun«.
- S ključnimi besedami ostane **neuvrščenih 85,4 %** (1.924 od 2.253), 56 simbolov je samo v nelatinični pisavi.
- Uvrščeni: mačke 108, psi 71, AI 46 (večinoma kopije enega mema, »JENSEN«), denar 37, žabe 20, internet 18,
  politika 17, druge živali 16.
- Natančnost je dvomljiva: »COIN«, »PUMP« in »MOON« so generični, »JENSEN« je en mem, kopiran 10-krat.

### 9.9 Tržni del za Solano (2. 12. 2026, 25 klicev, `scripts/probe-market.ts`)

| Podatek | Endpoint | Izvedljivo? | Opažanja |
|---|---|---|---|
| Cena SOL | `/simple/price` | da | 72,26 $, kapitalizacija 42,8 mrd $, volumen 2,19 mrd $, 24 h −1,5 % |
| Zgodovina SOL | `/coins/solana/market_chart` | da | `days=1`: 5 min (289 točk); `90`: urno (2.160); `365`: dnevno; `max`: dnevno od 10. 4. 2020 (2.429). Cena, kapitalizacija, volumen. `/ohlc` 30 d: 180 sveč |
| Kapitalizacija »Solana ekosistema« | `/coins/categories` | **ne** | `solana-ecosystem` ima `market_cap: null`. Vsota `/coins/markets?category=solana-ecosystem` (250) je 366,6 mrd $, a so to večinoma večverižni žetoni s pogodbo na Solani (USDT 173 mrd $, USDC 69 mrd $, WBTC, LINK, USDS …), ne Solana |
| Zgodovina kategorije | `/coins/categories/{id}/market_chart` | **ne** (404) | sestavimo sami (spodaj) |
| Solana memecoini | `/coins/categories` → `solana-meme-coins` | da (trenutno) | 1,93 mrd $, 24 h −0,4 %, volumen 681 mio $; `pump-fun` 798 mio $, `letsbonk-fun-ecosystem` 100 mio $. Top 10 = 64 % kategorije, top 50 = 90 %, top 100 = 95 % |
| Delež memecoinov | – | delno | »delež v ekosistemu« nima smiselnega imenovalca. Predlog: razmerje memecoini / SOL (danes 4,5 %), z zgodovino |
| Stablecoini na Solani | `/onchain/networks/solana/tokens/multi/{mints}` | da (trenutno) | ponudba SPL: **USDC 8,34 mrd $, USDT 3,84 mrd $**. Polje `market_cap_usd` je globalna kapitalizacija (69 in 174 mrd $), ni za Solano. `/coins/usd-coin` ponudbe po verigah nima. Zgodovine ponudbe ni |
| Top gainers/losers | `/coins/top_gainers_losers?category=solana-ecosystem` | da, s filtrom | 30 + 30. Prevladujejo zelo majhni žetoni (RITUAL +933 %); kapitalizacije v odgovoru ni, filtrirati je treba po volumnu. Za memecoine: `/coins/markets?category=solana-meme-coins`, razvrščeno po 24 h spremembi |
| Trending pooli | `/onchain/networks/solana/trending_pools` | da | 20 (CLAUDIA, TRUMP, Warren/BRK.Bx, STONK, USELESS …) |
| Največji volumen | `/onchain/networks/solana/pools?sort=h24_volume_usd_desc` | da | 20; SOL/USDC 75 mio $, nato tokenizirane delnice (BUFFETT, HOOD, CYBERCAB). Označiti jih je treba kot delnice |
| Novice Solana | `/news?coin_id=solana` | da | 20 novic v 18 urah; `/insights?coin_id=solana` 10 |
| Novice memecoinov | `/news?coin_id=bonk`, `dogwifcoin` | slabo | bonk zadnja 24. 11., wif 22. 9. Filtra po kategoriji ni; novi memecoini nimajo `coin_id`, zato novic zanje ni |

**Kako sestavimo zgodovino, ki je CoinGecko ne da:**
- **Memecoini za nazaj** (enkrat, okoli 50 klicev): vsota `market_chart` (365 d, dnevno) današnjih top 50 memecoinov,
  ki pokrijejo 90 % kategorije. Pristranskost: žetoni, ki so bili prej veliki in so propadli, manjkajo, zato je
  preteklost podcenjena. Na grafu jasno označeno kot rekonstrukcija.
- **Od 2. 12. naprej dnevni posnetek** (2 klica na dan v `daily.ts`):
  - `/coins/categories`: memecoini, pump-fun, letsbonk;
  - `tokens/multi`: ponudba USDC in USDT na Solani; po želji še PYUSD, USDG in USDS, katerih pogodbe na Solani dobimo
    enkrat iz `/coins/{id}`.

  Graf stablecoinov na Solani bo zato imel zgodovino šele od 2. 12.

**Odločeno in uvedeno 2. 12.:** dnevni posnetek `scripts/pulse/market.ts` (2 klica, tabela `market_snapshots`, korak v
`daily.ts`). Ploščici »Meme dominance« (memecoini / SOL) in »Stablecoin dominance« (USDC + USDT na Solani / SOL),
razlaga v `docs/kako-merimo.md`. Kapitalizacija SOL ni iz wSOL: kapitalizacija wSOL na verigi je samo zavita ponudba
(okoli 1,0 mrd $). Imenovalec je iz `/coins/solana/market_chart` ob uri posnetka. Rekonstruirana zgodovina ima
`reconstructed = 1` in je v aplikaciji vedno označena.

### 9.10 Hackathonski ključ in rekonstrukcija memecoinov (2. 12. 2026)

- **Ključ:** `/key` vrne 500 klicev na minuto in 500.000 na mesec, ob zamenjavi 0 porabljenih. Ključ je samo za ta
  projekt, s Coinleejem si ga ne delimo več.
- **Varovalo** (`limitFromQuota` v `budget.ts`, kliče ga `daily.ts` ob vsakem zagonu, 1 klic):
  - dnevna meja = (preostanek meseca / preostali dnevi − 2.500 za aplikacijo) / 1,3 kredita na klic, največ 8.000;
  - 2. 12.: 499.999 preostalih, 30 dni → 8.000.
  - 6. 12.: faktor 1,0 kredita na klic (izmerjeno 4.–5. 12.: `/key` −6.782 pri ≈ 6.790 klicih poslov), največ 15.000 na dan
    (večji vzorec in novo pravilo ponovnega branja; glej docs/data-audit.md, »Vzorec in ponovna branja«).
  - Če `/key` ne odgovori, je meja 4.500.
  - Ker meja sledi dejanskemu preostanku, se sama zniža, če poraba (tudi aplikacije) raste.
- **Rekonstrukcija memecoinov** (`scripts/pulse/meme-history.ts`, 51 klicev):
  - vsota dnevnih kapitalizacij današnjih top 50 Solana memecoinov (90,8 % kategorije danes);
  - 365 dni: 3. 12. 2025 5,25 mrd $ (podatke ima 37 od 50 žetonov), 4. 3. 2026 3,66 mrd $, 3. 6. 2,77 mrd $,
    2. 9. 3,06 mrd $, 2. 12. 1,72 mrd $ (49 žetonov);
  - shranjena pod svojim ključem z `reconstructed = 1`, ločeno od izmerjenih posnetkov;
  - podcenjena, bolj kot gremo nazaj;
  - v oblaku jo enkrat naredi `daily.ts`, ko je v bazi še ni.

### 9.4 Zagon vsak dan

**Stanje 2. 12.:** naloga »Solana Pulse« je bila registrirana 1. 12. ob 21:10, torej po 19:00. Prvi zagon je zato
2. 12. ob 19:00 in zapisnikov še ni. Nastavitev »ne zaženi na bateriji« (`DisallowStartIfOnBatteries`) je vklopljena,
zato na bateriji zagon izpade. Izklopljena 2. 12. (skupaj z »ustavi ob prehodu na baterijo«).

Priporočilo: **Windows Task Scheduler** na tvojem računalniku z možnostjo »zaženi takoj, ko je zamujen«, ker:
- podatki ostanejo lokalni;
- ni treba nastaviti oblaka ne skrivnosti;
- `daily.ts` sam nadomesti zamujene dni, dokler jih indeks še hrani (okoli 6 dni), zato ugasnjen računalnik za dan
  ali dva ne izgubi kohorte.

Oblak (GitHub Actions s podatki v zasebnem repozitoriju) je zanesljivejši, a zahteva več nastavitve; smiselno pozneje,
če bo računalnik pogosto ugasnjen več dni.

Korake ima poročilo v klepetu.

### 9.5 Kategorije, novice, MCP (prvi vtis)

- **Kategorije za narative.** `/coins/categories` vrne 782 kategorij s tržno kapitalizacijo, spremembo v 24 h, volumnom
  in prvimi tremi kovanci. Solana jih ima vsaj 13 (`solana-meme-coins`, `pump-fun`, `letsbonk-fun-ecosystem`,
  `bagsapp-ecosystem`, `believe-app-ecosystem`, `jupiter-dtf` …). Filtra po verigi ni; `solana-ecosystem` je 1. 12.
  vrnil ničelno kapitalizacijo. Rotacijo izračunamo iz dnevnih posnetkov kategorij.
- **Novice in insights po žetonu.** `coin_id` deluje le za žetone s CoinGecko id-jem. Nov memecoin ga nima
  (`coingecko_coin_id: null`), zato novic zanj ni.
- **CoinGecko MCP.**
  - Oddaljeni `https://mcp.pro-api.coingecko.com/mcp`, ključ se vnese v brskalniku; ali lokalni
    `npx @coingecko/coingecko-mcp` s `COINGECKO_PRO_API_KEY`.
  - Ima dve orodji, `search_docs` in `execute`, ki izvaja TypeScript nad SDK, vključno z megafiltrom, denarnicami,
    novicami, insights in kategorijami.
  - Je za agenta, ki piše kodo, ne za aplikacijo.
- **Docs MCP:** `https://docs.coingecko.com/mcp`.
- **Agent Skill:** `https://github.com/coingecko/skills` (`npx skills add coingecko/skills`).
- **Solana:** stran o agentih je vrnila 429, ni prebrana.
- **SOL ETF (SoSoValue):** glej 9.6.

### 9.6 SOL ETF v SoSoValue (preverjeno 1. 12. 2026)

Skripta `scripts/probe-sol-etf.ts`, odgovori v `out/sosovalue/`; skupaj 16 klicev. Osnova `https://openapi.sosovalue.com`,
glava `x-soso-api-key`.

- **Plan in meje.** Ključ je na planu **free**: 100 klicev na minuto, **10.000 na mesec** (glave `x-ratelimit-*`; 1. 12.
  ostalo okoli 9.880). Ključ si deli s Coinleejem, zato mora biti poraba majhna.
- **Zgodovina samo 30 dni.** `start_date`/`end_date` starejši od 30 dni vrneta 403 (»Plan free: history is limited to
  the last 30 day(s)«). `limit=300` in `page=2` vrneta istih 20 trgovalnih dni (2. 11.–30. 11. 2026). Daljšo vrsto
  dobimo samo z dnevnim zajemom od zdaj (do 15. 12. okoli 6 tednov) ali z višjim planom.
- **Seznam skladov** (`/openapi/v1/etfs?symbol=SOL&country_code=US`): 9 ameriških SOL ETF-jev: BSOL (Bitwise), GSOL
  (Grayscale), VSOL (VanEck), FSOL (Fidelity), SOLC (Canary Marinade), TSOL (21Shares), SOEZ (Franklin), QSOL (Invesco
  Galaxy), MSOL (Morgan Stanley). Polja: ticker, name, exchange.
- **Skupaj po dnevih** (`/openapi/v1/etfs/summary-history?symbol=SOL&country_code=US`): `date`, `total_net_inflow`,
  `total_value_traded`, `total_net_assets`, `cum_net_inflow`.
- **Po skladu** (`/openapi/v1/etfs/{ticker}/history`): `date`, `net_inflow`, `cum_inflow`, `net_assets`,
  `currency_share`, `prem_dsc`, `value_traded`, `volume`. `…/market-snapshot` vrne zadnji dan (z datumom 1. 12., a s
  številkami 30. 11.).
- **November 2026:**
  - neto odliv okoli −65 mio $ (kumulativno 1.469 → 1.404 mio $); največji dan 6. 11. (−25,1 mio $), edini večji priliv
    16. 11. (+11,7 mio $);
  - neto sredstva 1.358 → 994 mio $ (−27 %, večinoma zaradi cene SOL);
  - BSOL ima 706 mio $ od 994 mio $ (71 %), sledita FSOL (132 mio $) in GSOL (93 mio $); ostali pod 32 mio $.
- **Neskladja:**
  - vsota `cum_inflow` po skladih (okoli 1.504 mio $) je za okoli 100 mio $ večja od skupnega `cum_net_inflow`
    (1.404 mio $); neto sredstva se ujemajo (994 mio $). Verjetno GSOL (preoblikovan trust) ali TSOL (`cum_inflow` 0).
    Kumulativnih vsot zato ne prikazujemo;
  - **popravek:** 9. in 10. 11. nista podvojena dneva. Pretoka sta −10,63 in −10,56 mio $ iz različnih skladov (9. 11.
    BSOL, TSOL, FSOL, SOEZ, VSOL; 10. 11. BSOL, GSOL). Zaokroženo sta bila oba −10,6. Ne ujema se le skupni
    `cum_net_inflow`, ki se 10. 11. ne zmanjša;
  - dnevi, ko imajo vsi skladi pretok 0 (2.–4., 17.–18., 25. 11.), so verjetno neobjavljeni. Neto sredstva se ta dan
    vseeno spreminjajo s ceno SOL.

### 9.7 SOL ETF: dnevni zajem in pravilo »ni objavljeno« (od 1. 12. 2026)

Stranski panel ob krivulji preživetja: **dnevni neto pretoki in neto sredstva, skupaj in po skladu**. Kumulativnih vsot ne
prikazujemo.

- **Zajem.** `scripts/pulse/etf.ts` (korak v `daily.ts` pred `status.ts`): seznam skladov, `summary-history` in zgodovina
  vsakega sklada, okoli 11 klicev na dan. Vsak zagon prepiše zadnjih 30 dni z zadnjo različico SoSoValue, zato se zamujeni
  dnevi (do okoli 4 tedne) zapolnijo sami. Tabele `etf_funds`, `etf_fund_days`, `etf_summary_days`. Lastna evidenca
  porabe v `soso_usage` z mejo `SOSO_DAILY_CALL_LIMIT` (privzeto 30 na dan), ker ima ključ 10.000 klicev na mesec skupaj
  s Coinleejem.
- **Pravilo »ni objavljeno«** (`scripts/pulse/etf-panel.ts`). Vrednost dobi oznako »ni objavljeno« (v aplikaciji brez
  stolpca in z oznako, nikoli kot 0), kadar:
  1. **vsi skladi 0** (`all_zero`): vsi skladi imajo ta dan pretok 0 ali brez vrednosti. Ni objavljen pretok tega dne,
     skupni in pri vsakem skladu. Neto sredstva ostanejo;
  2. **podvojen dan** (`duplicate`): neničelna vrednost je na cent enaka vrednosti istega sklada (ali skupni vrednosti)
     prejšnji trgovalni dan. Velja posebej za pretok in posebej za neto sredstva. Če je podvojen pretok katerega koli
     sklada, ni objavljen niti skupni pretok tega dne;
  3. **manjka** (`missing`): ni vrstice ali je vrednost `null` (npr. sklad za zadnji dan še ni poročal).

  Na dan, ko vsaj en sklad poroča, je 0 pri drugem skladu pravi 0 (ni bilo vplačil ali izplačil).
- **Prvi zajem 1. 12. 2026:** 11 klicev, 9 skladov, 20 dni (2.–30. 11.). Oznako »ni objavljeno« dobijo dnevi 2.–4.,
  17.–18. in 25. 11. (`all_zero`, 60 vrednosti pretoka). Podvojenih in manjkajočih vrednosti ni.

## Viri

- Hackathon: https://superteam.fun/earn/hackathon/long-tail
- Builder Kit: https://faint-thicket-5vqq.here.now/ (`/start/`, `shared/recipes.js`, `recipes/consumer-wallet/data/presets.json`)
- Dokumentacija: https://docs.coingecko.com/reference/onchain-wallets-overview,
  https://docs.coingecko.com/reference/wallet-pnl, https://docs.coingecko.com/reference/wallet-trades,
  https://docs.coingecko.com/reference/wallet-token-balances, https://docs.coingecko.com/changelog
