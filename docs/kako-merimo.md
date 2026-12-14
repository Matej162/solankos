# Kako merimo

Solankos meri, kako dolgo novi žetoni na Solani ostanejo živi: koliko jih trguje še po eni uri, po enem dnevu, po
tednu, in kako se to razlikuje med launchpadi. Data by CoinGecko API.

## Vzorec

- Vsak dan iz CoinGeckovega seznama novih poolov (megafilter, razvrščen po času nastanka) vzamemo **sistematičen
  vzorec** za vsak launchpad: cele strani, enakomerno razporejene čez dan, z naključnim začetkom. Vsak nov pool ima enako
  možnost, da pride v vzorec, ne glede na to, ali bo kdaj trgoval.
- Velikost na dan: pump.fun 400, PumpSwap 250, drugi launchpadi po 100 (ali vsi, če jih je manj).
- Lastnosti žetona (GT Score, delež top 10 imetnikov, delež razvijalca, krivulja) shranimo **ob zajemu**, ker jih
  CoinGecko kaže le za trenutno stanje.
- Prvi teden (24.–30. 11. 2026) je bil zajet za nazaj. Pooli, stari 7 dni in več, iz indeksa že izpadajo, zato je
  kohorta 7. dne iz tega zajema pristranska v korist preživelih. Od 1. 12. zajemamo vsak dan sproti.

## Kdaj je žeton živ

Žeton je **živ**, če v 24 urah doseže vse tri pogoje:

| | Ohlapna definicija (Loose) | Stroga definicija (Strict) |
|---|---|---|
| Volumen | ≥ 500 $ | ≥ 5.000 $ |
| Posli | ≥ 10 | ≥ 25 |
| Različni kupci | ≥ 3 | ≥ 10 |

- **Diplomiran žeton** (krivulja launchpada je končana) ocenjujemo po poolu, v katerega se je preselil. Diploma ni smrt,
  pa tudi ne uspeh.
- **Navidezne likvidnosti krivulje ne štejemo.** Krivulja pump.fun kaže okoli 1.600 $ likvidnosti tudi brez enega posla.
  Živost merimo samo s posli, nikoli z likvidnostjo.
- Stroga definicija je tu, da pokaže **robustnost**: če se vrstni red launchpadov pri strožjih mejah ne spremeni,
  ugotovitev ni posledica izbire meje.

## Čas smrti

- Za vsak pool preberemo **minutne sveče** (OHLCV), tudi za pool po diplomi. CoinGecko vrne samo minute, v katerih je
  bil vsaj en posel.
- **Zadnji pravi posel** je zadnja minuta, za katero velja oboje:
  - 24 ur do te minute izpolni definicijo;
  - v zadnji uri do te minute je bilo vsaj 1/24 dnevnega praga volumna (ohlapno 21 $, strogo 208 $).

  Drugi pogoj je potreben, ker bi sicer drobni posli za enim samim izbruhom »življenje« podaljšali do 24 ur, čeprav
  trga ni več. Življenjska doba je čas od nastanka poola do zadnjega pravega posla. Žeton, ki definicije ne izpolni
  nikoli, ima življenjsko dobo 0.
- **Živ ob branju.** Pool, ki je imel pravi posel v zadnjih 6 urah pred branjem, je ob branju še živ. Za krivuljo je
  »cenzuriran«, ne mrtev.
- **Spodnja meja za posle.** Minutna sveča pove, da je bil v minuti vsaj en posel, ne pa koliko jih je bilo. Zato
  štejemo **minute s posli** in ne posle. To je spodnja meja: dejanskih poslov je vsaj toliko. Krivulje preživetja so
  zato **rahlo prenizke**, nikoli previsoke.
- **Brez pogoja kupcev v časovni analizi.** Sveče ne kažejo, kdo je kupoval, zato pogoja »različni kupci« pri času
  smrti ne preverjamo. Preverjamo ga v dnevnih posnetkih poolov (število kupcev v 24 urah), ki jih zajemamo od
  1. 12. 2026.
- **Diploma.** Minuta diplome vsebuje še zadnje nakupe na krivulji. Kot posle po diplomi štejemo šele minute za njo.

## Krivulja preživetja

- Kohorte so različno stare: pool, nastal včeraj, je star en dan in o njegovem tednu še ne vemo ničesar. Zato krivulje
  računamo po metodi **Kaplan–Meier**. Pool, ki je ob zadnjem branju še živ, je »cenzuriran«: šteje, dokler ga
  opazujemo, in nikoli kot mrtev.
- Krivulja je **urna za prvi dan** (večina žetonov umre v prvih urah) in **dnevna do 7. dne**.
- Ob vsaki točki je **število poolov, ki so takrat še opazovani in živi**. Kjer je to število majhno, točka ni zanesljiva.
- **Deleži** imajo 95-odstotni interval zaupanja (Wilson).
- Delež poolov, ki niso bili **nikoli živi**, računamo samo za poole, stare vsaj 24 ur ob branju. Mlajši pool še ni
  imel priložnosti.

## pump.fun in PumpSwap

Pool na PumpSwap nastane šele, ko žeton diplomira s krivulje pump.fun. Krivulja PumpSwap je zato **pogojna**: pove, koliko
žetonov je živih t ur po diplomi, **med tistimi, ki so diplomirali**. S krivuljo pump.fun (od starta, vsi žetoni) ni
neposredno primerljiva. Prikazujemo:

- verjetnost diplome za žeton, ki starta na pump.fun;
- krivuljo po diplomi (PumpSwap);
- njun zmnožek: delež vseh žetonov s pump.fun, ki so živi t ur po diplomi;
- obe krivulji pogojno na to, da je žeton živ po 1 uri (primerjava enakega z enakim).

## Česa ne vemo

- **Zgodovine likvidnosti ni.** CoinGecko kaže samo trenutno likvidnost poola. Likvidnost po diplomi je zato
  »ob zadnjem branju«, ne ob diplomi.
- **Honeypot na Solani ni podprt**, zato ga ne ocenjujemo.
- Pri delu vzorčenih poolov PumpSwap (96 od 540) je vzorčeni pool drugotni pool žetona. Minute obeh poolov štejemo
  skupaj kot trgovanje žetona.

## Trg Solane: dominanci in zgodovina

- **Meme dominance** = tržna kapitalizacija Solana memecoinov (CoinGecko kategorija »Solana Meme«) / tržna
  kapitalizacija SOL. Pove, kako velik je memecoin trg na Solani v primerjavi s samo verigo. 2. 12. 2026: okoli 1,9 mrd $
  proti 42,8 mrd $, torej okoli 4,5 %.
- **Stablecoin dominance** = ponudba USDC in USDT na Solani / tržna kapitalizacija SOL. Ponudba na Solani je količina
  žetonov, izdanih na Solani (SPL), ne globalna kapitalizacija USDC ali USDT na vseh verigah. 2. 12. 2026: okoli
  12,1 mrd $ proti 42,8 mrd $, torej okoli 28 %.
- Kapitalizacija SOL je iz CoinGeckove zgodovine cene SOL, ob isti uri kot števec.
- **»Solana ekosistem« ne uporabljamo.** CoinGeckova kategorija »Solana Ecosystem« vsebuje vse žetone, ki imajo
  pogodbo tudi na Solani, večinoma večverižne stablecoine in zavite žetone (USDT, USDC, WBTC …). Kot mera Solane bi
  bila zavajajoča.
- **Zgodovina.** CoinGecko ne hrani zgodovine kategorij in ponudbe po verigah. Zato jih od 2. 12. 2026 beležimo
  vsak dan sami.
- **Rekonstrukcija.** Starejšo zgodovino memecoinov sestavimo iz današnjih 50 največjih memecoinov (okoli 90 %
  kategorije danes). Je **podcenjena**, ker žetoni, ki so bili prej veliki in so medtem propadli, manjkajo. Vsak graf in
  vsaka številka iz rekonstrukcije sta v aplikaciji vedno označena z »rekonstrukcija«, nikoli prikazana kot izmerjena.
- **Enodnevni skoki v rekonstrukciji.** Dan, ki je za več kot 25 % nad obema sosednjima dnevoma ali pod njima in se
  naslednji dan vrne, je napaka v podatkih posameznega kovanca. Nadomestimo ga s povprečjem sosedov. V letu 2026 sta
  bila taka 2 dneva (10. 2. in 12. 3.).

## Loterijske možnosti (Odds)

- **Izhodiščna cena** je volumsko tehtana cena minut 5–15 po izidu. Prve minute pripadajo sniperjem in bundlu ob
  izidu; kdor kupi pozneje, plača to ceno. Pooli brez posla v minutah 5–15 so izločeni in prešteti.
- **Vrh** je najvišja cena, ki je **zdržala dve zaporedni minuti s posli** (nižja od obeh), prva z vsaj 50 $ volumna.
  Enominutna konica, npr. ob izpraznitvi poola (cena za eno minuto 1.000–35.000-krat višja in takoj nazaj), ni cena, po
  kateri bi kdo lahko prodal.
- **»1 od N«** je obratna vrednost deleža žetonov, ki so dosegli večkratnik; interval je 95-odstotni Wilsonov interval
  deleža, obrnjen. »Nobeden od n« pomeni, da v vzorcu ni bilo nobenega; resnična možnost je kvečjemu tolikšna, kot kaže
  meja intervala.
- Cene shranjujemo od 2. 12. 2026, zato so loterijske številke iz poolov od tega dne naprej.
