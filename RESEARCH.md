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

## Viri

- Hackathon: https://superteam.fun/earn/hackathon/long-tail
- Builder Kit: https://faint-thicket-5vqq.here.now/ (`/start/`, `shared/recipes.js`, `recipes/consumer-wallet/data/presets.json`)
- Dokumentacija: https://docs.coingecko.com/reference/onchain-wallets-overview,
  https://docs.coingecko.com/reference/wallet-pnl, https://docs.coingecko.com/reference/wallet-trades,
  https://docs.coingecko.com/reference/wallet-token-balances, https://docs.coingecko.com/changelog
