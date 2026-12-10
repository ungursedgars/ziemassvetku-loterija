# Ziemassvētku loterija

Dāvanu loterija ar vienu kopīgu saiti WhatsApp grupā. Katrs cilvēks:
1. atver saiti un sarakstā izvēlas savu vārdu;
2. izdomā 4 ciparu PIN un nospiež **Izlozēt**;
3. ierauga, kam dāvinās.

Otrreiz izlozēt nevar. Ja cilvēks rezultātu aizmirst, viņš ievada savu PIN un redz to pašu vārdu. Neviens neizvelk pats sevi. Rezultāti ir šifrēti ar katra paša PIN, tāpēc tos neredz arī organizators.

## Kā tas uzbūvēts

| Daļa | Kur | Ko dara |
|---|---|---|
| `docs/index.html`, `docs/config.js` | GitHub Pages | Lapa, ko visi atver |
| `apps-script/Code.gs` | Google Sheet → Apps Script | Glabā dalībniekus un šifrētos rezultātus, izlozē |
| `test/` | lokāli | Loģikas testi (`node test/test-logic.js`) un testa serveris (`node test/server.js`) |

Google Cloud projekts un API atslēga nav vajadzīgi. Apps Script darbojas no organizatora Google konta bez maksas.

## Iestatīšana (vienreiz, ~5 min)

1. Atver <https://sheets.new> un nosauc failu "Ziemassvētku loterija".
2. **Paplašinājumi → Apps Script**. Izdzēs visu, kas tur ir, un ielīmē `apps-script/Code.gs` saturu. Saglabā (Ctrl+S).
3. Pārlādē Sheet failu. Augšā parādīsies izvēlne **🎄 Loterija → Sagatavot lapas**. Pirmajā reizē Google prasīs atļauju: **Turpināt → izvēlies savu kontu → Advanced/Papildu → Go to ... (unsafe) → Allow**. Tas ir tavs paša skripts.
   Tiks izveidotas lapas **Dalībnieki** (10 testa vārdi) un **Iestatījumi** (budžets 20 EUR).
4. Apps Script redaktorā: **Izvietot (Deploy) → Jauna izvietošana**. Pie zobrata izvēlies **Tīmekļa lietotne (Web app)** un iestati:
   - Izpildīt kā: **Es**
   - Kam ir piekļuve: **Ikviens (Anyone)**

   Spied **Izvietot** un nokopē URL (beidzas ar `/exec`).
5. Ieliec šo URL failā `docs/config.js` un iepušo. Lapa sāks strādāt.

## Testēšana un īstā loterija

- Ar testa vārdiem izlozē dažus cilvēkus un pārbaudi, vai viss strādā.
- Pēc tam **🎄 Loterija → Sākt no jauna**, lapā "Dalībnieki" ieraksti īstos vārdus un iestatījumos datumu.
- Saiti ielīmē WhatsApp grupā.

Ko vērts zināt:
- Pēc pirmās izlozes dalībnieku saraksts ir iesaldēts. Lai to mainītu, vajag **Sākt no jauna**, kas dzēš visus rezultātus.
- Kolonnā "Izlozējis" redzams, kurš jau izlozējis, un **🎄 Loterija → Statuss** parāda, kurš vēl nav.
- Ja kāds kļūdas pēc paspiež cita vārdu un izlozē, atsaukt tikai šo vienu izlozi nevar, jo rezultāts ir šifrēts. Tad atliek **Sākt no jauna**.
- 5 nepareizi PIN pēc kārtas bloķē šo vārdu uz 15 minūtēm, lai PIN nevarētu uzminēt.
- Ja maini `Code.gs`, izvieto to kā **Pārvaldīt izvietojumus → rediģēt → Jauna versija**. Tad URL paliek tas pats.

## Privātums

Script Properties glabājas tikai: dalībnieku saraksts, katra izlozētāja šifrētais rezultāts (sāls, šifrteksts, MAC) un aizņemto saņēmēju saraksts alfabētiskā secībā. Pāri "kurš → kam" nekur nav glabāti atklātā veidā. Tā kā PIN ir tikai 4 cipari, kāds ar piekļuvi skriptam teorētiski varētu tos pārlasīt ar pilnu pārlasi. Tas ir pietiekami, lai organizators nejauši neieraudzītu rezultātus, bet nav paredzēts aizsardzībai pret mērķtiecīgu laušanu.
