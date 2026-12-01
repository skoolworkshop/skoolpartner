# SkoolPartner beheren

Voor Anne. Geen technische handelingen nodig, alleen de schermen. Eerst de
schoollocatie en de punten, daarna de cultuurdag van begin tot eind.

De schermafbeeldingen komen uit de echte applicatie op mijn.skoolworkshop.nl,
gemaakt tijdens de acceptatietest van 18 november 2026. Alle namen erop zijn
verzonnen ("ACCEPTATIETEST", "Testleerling", "@acceptatie.test") en zijn na de
test weer verwijderd.

Inloggen doe je op **mijn.skoolworkshop.nl** met je e-mailadres. Je krijgt een
code per mail, je vult die in, en je bent binnen. Een wachtwoord is er niet.

---

## Een schoollocatie toevoegen

Dit doe je één keer per locatie, voordat er iets anders kan.

**Organisatiebeheer → Schoollocatie toevoegen.** Vul de naam van de **locatie**
in, niet die van het bestuur, en de plaats. Heeft een stichting drie scholen,
dan maak je er drie aan: "Stichting Zuidwest, locatie Noord", "locatie Zuid",
enzovoort. Twee keer dezelfde naam weigert het systeem.

![Organisatiebeheer met het formulier Schoollocatie toevoegen](schermen/beheer-organisaties.jpg)

Dat is geen administratieve haarkloverij. SkoolPoints worden per locatie
opgebouwd. Elke locatie heeft één eigen saldo. Twee locaties van hetzelfde
bestuur delen dus nooit punten, en dat is precies de bedoeling: de school die
boekt, spaart.

Een school kan zich ook zelf aanmelden op mijn.skoolworkshop.nl. Die verschijnt
dan bovenaan Organisatiebeheer onder "nieuw aangemeld". Kijk of het klopt en
klik op **Gecontroleerd**.

### Contactpersonen

Open de locatie en ga naar **Gebruikers**. Vul het e-mailadres van de
contactpersoon in en klik op **Uitnodiging aanmaken**. Die persoon krijgt een
link, meldt zich aan en hoort vanaf dat moment bij de locatie. Een uitnodiging
is veertien dagen geldig.

Een locatie mag meerdere contactpersonen hebben. Ze sparen samen voor hetzelfde
saldo en zien allemaal hetzelfde: het saldo, de geschiedenis en de lopende
inwisselverzoeken van hun locatie. Van een andere locatie zien ze niets, ook
niet als die bij hetzelfde bestuur hoort.

De locatie doet mee aan SkoolPartner vanaf het moment dat de eerste
contactpersoon zich heeft aangemeld. Dat is het startmoment: boekingen en
facturen van daarvoor tellen niet mee.

### De Moneybird-koppeling

Open de locatie en ga naar het blok **Moneybird**. Vul het contact-ID uit
Moneybird in, of zoek op naam, en klik op **Koppelen**. Vind je op naam meer dan
één contact, dan krijg je de lijst terug met de ID's erbij en kies je de juiste.

![Het blok Moneybird bij een locatie, nog zonder koppeling](schermen/beheer-locatie-moneybird.jpg)

Zolang er geen koppeling is, haalt SkoolPartner van deze locatie geen enkele
factuur binnen. Dat is met opzet: wij tonen alleen de financiële gegevens van
scholen die meedoen. In Moneybird zelf verandert er nooit iets.

Drie regels om te onthouden:

- **Eén Moneybird-contact hoort bij één locatie.** Probeer je hetzelfde contact
  bij een tweede locatie te zetten, dan weigert het systeem dat en zegt het bij
  welke locatie het contact al hangt.
- **Factureert een bestuur centraal voor meerdere locaties?** Dan kun je dat ene
  contact maar aan één locatie koppelen. De facturen komen dan allemaal bij die
  ene locatie terecht. Vraag in dat geval of er per locatie gefactureerd kan
  worden, anders klopt de puntenopbouw per locatie niet.
- **Alleen facturen van na het startmoment komen binnen.** Oude facturen halen
  wij niet op. Een locatie die wel gekoppeld is maar nog geen contactpersoon
  heeft die zich heeft aangemeld, krijgt nog niets binnen.

Na het koppelen: **Integraties → Moneybird → Nu synchroniseren**.

### Hoe je ziet dat het klopt

Facturen staan niet in het beheer. Een klant ziet in zijn eigen portaal onder
**Facturen** alleen de facturen van zijn eigen organisatie. Een factuur die niet
bij precies één locatie hoort, komt niet binnen. Onder Integraties zie je bij de
laatste synchronisatie hoeveel facturen zijn overgeslagen en waarom.

---

## SkoolPoints

### Van wie zijn de punten

Van de locatie. Niet van de docent die boekte. Boeken twee collega's van
dezelfde school, dan telt het op bij één saldo. Bij elke regel in de
geschiedenis blijft wel staan welke contactpersoon erbij betrokken was.

Zo ziet een contactpersoon het in het klantportaal. In dit voorbeeld spaarde
Anna de 850 punten, en ziet haar collega Bram precies hetzelfde saldo:

![Het SkoolPoints-scherm in het klantportaal](schermen/klantportaal-skoolpoints.jpg)

Wil je zien wat een klant ziet? **Gebruikers**, zoek de persoon op en klik
**Ga naar klantportaal**. Bovenin staat dan een oranje balk; met **Terug naar
beheer** ben je weer terug. Vanuit die weergave kun je geen punten inwisselen,
dat blijft iets van de klant zelf.

### Wanneer komen er punten bij

- **Welkomstbonus**: één keer per locatie, als de eerste contactpersoon zich
  aanmeldt. Een tweede collega levert geen tweede bonus op.
- **Na een workshop**: zodra de boeking is bevestigd staan de punten op "in
  behandeling". Ze worden beschikbaar als de factuur volledig is betaald.
- **Na een review**: als jij de review hebt gecontroleerd.
- **CJP-bonus**: één keer per locatie, bij minimaal € 1.000 geparkeerd tegoed.

Punten zijn 24 maanden geldig. Daarna vervallen ze vanzelf; de geschiedenis
blijft staan.

### CJP-tegoed namens een school

Een school kan zelf CJP-tegoed parkeren in het klantportaal. Geeft een school
het bedrag liever aan jullie door, dan voer je het zelf in: **CJP-tegoed →
Nieuwe CJP-aanvraag**. Kies de school of locatie; de schoolnaam, het
CJP-nummer en de gegevens van de contactpersoon staan er dan al in. Vul het
bedrag in, kijk de rest na en zet er eventueel een interne notitie bij (die
ziet de school niet).

De aanvraag komt bij **Aangevraagd** te staan, met erbij dat Skool Workshop hem
namens de school heeft aangemaakt. Daarna bevestig je hem zoals altijd. Het
bedrag wordt eurotegoed, nooit punten. Per locatie kan er maar één aanvraag
tegelijk openstaan.

### Een inwisselverzoek afhandelen

Een contactpersoon vraagt in het klantportaal aan om punten te gebruiken voor
een bevestigde workshop die nog moet komen. Op dat moment worden de punten
**gereserveerd**: ze zijn nog niet weg, maar een collega kan ze niet nog een
keer aanvragen. Er gebeurt verder niets tot jij beslist.

**Inwisselen** in het menu. Bij elk verzoek kies je onder **Beslissing** een van
de drie en klik je op **Opslaan**:

![Een openstaand inwisselverzoek in het beheer](schermen/beheer-inwisselverzoek.jpg)

- **Goedkeuren**: akkoord, de korting moet nog op de factuur.
- **Verwerkt op de factuur**: de korting staat erop. Vul het factuurnummer in;
  zonder nummer gaat het niet door. Pas nu zijn de punten echt gebruikt.
- **Afwijzen**: de punten komen terug op het saldo.

Een klant kan een verzoek niet zelf intrekken in het portaal. Vraagt hij erom,
wijs het verzoek dan af; de punten komen dan terug.

### Een correctie

Open de locatie, blok **SkoolPoints**, onderaan **Handmatige correctie**. Vul
het aantal punten in (negatief mag) en een reden. De reden is verplicht en komt
in het logboek. Een contactpersoon erbij kiezen mag, maar hoeft niet: de
correctie gaat altijd op het saldo van de locatie.

![Het saldo van een locatie met twee contactpersonen, en de handmatige correctie](schermen/beheer-locatie-skoolpoints.jpg)

Een regel helemaal terugdraaien doe je onder **SkoolPoints** in het menu, met de
knop **Terugdraaien** achter de regel. De regel blijft zichtbaar in de
geschiedenis maar telt niet meer mee.

### Een contactpersoon vertrekt

De punten blijven bij de school. Twee manieren:

- De contactpersoon stapt zelf uit via het klantportaal (Account → organisatie
  verlaten).
- Jij blokkeert of verwijdert de gebruiker onder **Gebruikers**.

Vanaf dat moment ziet die persoon het saldo niet meer en kan hij er geen verzoek
meer op indienen. Een nieuwe collega die je uitnodigt, ziet het hele saldo.

**Let op bij de laatste contactpersoon.** Verwijder je een gebruiker definitief
terwijl hij de enige van zijn locatie is, dan verwijdert het systeem de hele
locatie mee, inclusief de punten. Nodig daarom eerst de opvolger uit en wacht
tot die zich heeft aangemeld. Daarna pas de oude verwijderen.

---

## 1. De dag klaarzetten

![Het scherm van een cultuurdag: status, inschrijflink en toegangscode](schermen/beheer-cultuurdag.jpg)

**Inschrijfdagen → Nieuwe inschrijfdag.** Kies de school (die moet eerst als
locatie bestaan, zie hierboven), geef de dag een naam
(bijvoorbeeld Cultuurdag of CKV Dag), vul de datum en de locatie in.

De dag staat nu op **concept**. Dat betekent: alleen jij ziet hem, en de
inschrijflink doet nog niets.

## 2. De rondes

In het blok **Rondes** staat "Rooster in één keer maken". Vul in hoe laat de dag
begint, hoe lang een ronde duurt en hoeveel rondes er zijn. Bij **Pauze
ertussen** kies je hoeveel minuten er tussen de rondes zitten.

Een pauze telt nergens mee: er hoeft niets gekozen te worden en hij komt niet in
de controles terug. Hij staat wel gewoon op het rooster dat de leerling ziet.

Wil je er later nog eentje bij of iets aanpassen, gebruik dan "Losse ronde
toevoegen" of "Aanpassen" achter een ronde.

## 3. De workshops

In het blok **Rooster** klik je op "Workshops kiezen uit ons aanbod". Daar staat
ons hele aanbod in; vink aan wat die dag draait. Elke workshop komt automatisch
in elke ronde te staan, met het standaardmaximum.

Daarna kun je per uitvoering (een workshop in één ronde) aanpassen:

- **Maximum**: hoeveel leerlingen erin passen.
- **Ruimte en docent**: handig voor de lijsten.
- **Draait niet**: zet een uitvoering uit als die ronde niet doorgaat.
- **Alleen voor bepaalde klassen**: vink aan welke klassen erin mogen. Vink je
  niets aan, dan mag iedereen erin.

Draait een workshop twee keer naast elkaar met twee docenten, voeg dan een
tweede uitvoering toe in dezelfde ronde.

**Reken even na.** Tel de maxima van één ronde bij elkaar op. Dat getal moet
groter zijn dan het aantal leerlingen, anders blijft er een groep over zonder
workshop. Het scherm waarschuwt je ook, maar reken het zelf na: dit is het enige
dat echt misgaat op de dag zelf.

## 4. De klassen en de leerlingen

Zet eerst de klassen erin: blok **Klassen**, **Klassen toevoegen**, één per regel.

Daarna sleep je in het blok **Leerlingenlijst** het bestand van de school naar
binnen, of plak je kolommen uit Excel in **Of plakken**.
Excel, Word, PDF of CSV, met alle klassen door elkaar of met een tabblad per
klas; het systeem zoekt het uit.

Je krijgt eerst een **voorbeeld** te zien: hoeveel leerlingen, hoeveel klassen,
welke kolommen hij heeft herkend. Klopt er iets niet, wijs de kolommen dan zelf
aan. Pas als je op bevestigen klikt, gaat er iets de database in.

Komt er een nieuwe lijst van de school, dan kun je kiezen: erbij zetten, of
vervangen. Vervangen vraagt eerst om bevestiging als er al keuzes zijn gemaakt.

**Staat er een verkeerde lijst in**, bijvoorbeeld van een andere school? Klik
onder de leerlingenlijst op **Verkeerde lijst? Alles verwijderen**. Je ziet
eerst hoeveel leerlingen, klassen en keuzes er weggaan; pas na **Ja, alles
verwijderen** gebeurt het. De rondes, de workshops en de toegangscode blijven
staan, dus de goede lijst kan er meteen in.

## 5. Openzetten

Druk op **Inschrijving openzetten** in het blok Status. Het systeem controleert
eerst of het rooster klopt en of er een werkende toegangscode is. Is er nog geen
code, dan maakt hij er zelf een.

Daarna deel je twee dingen met de school, en je kunt ze in één keer kopiëren met
de knop **"Link en code kopiëren"**:

1. De **inschrijflink** van de dag. Die is kort: de naam van de school en de
   naam van de dag, bijvoorbeeld `mijn.skoolworkshop.nl/inschrijven/curio-effent-cultuurdag`.
   Heeft dezelfde school al een dag met die naam, dan komt het jaartal erachter.
2. De **toegangscode van de dag**, die voor iedere leerling hetzelfde is.

De link komt niet in Google, en na de dag zelf werkt hij niet meer. Een oude,
lange link die al verstuurd was, stuurt vanzelf door naar de korte. Trek je
de link in, dan werken de oude links niet meer en komt er een nieuwe.

Meer is er niet nodig. Een leerling vult de toegangscode in, kiest zijn klas en
zoekt zijn eigen naam op. Persoonlijke codes per leerling worden niet meer
uitgedeeld. Een nieuwe dag staat daar meteen op; bij **Gegevens van de dag**
heet het "Door de eigen naam op te zoeken".

Dat regelt zich vanzelf. Lees je een lijst in terwijl de dag nog op een
manier staat waarmee niemand binnenkomt (een oude dag op persoonlijke codes,
of een cijfercode op het schooladres terwijl er geen adressen in de lijst
staan), dan zet het systeem hem op "eigen naam" en zegt het waarom. Kies je
zelf bewust voor de cijfercode op het schooladres en staan er adressen in de
lijst, dan blijft dat staan. Je kunt het altijd zelf aanpassen bij **Gegevens
van de dag**.

Staat er nog geen lijst in, of heb je hem net verwijderd, dan kan niemand zich
inschrijven: er valt geen klas of naam te kiezen. Wie de link dan opent, ziet
"De inschrijving is nog niet klaar". Bij een open dag zonder lijst staat
bovenaan in het beheer een waarschuwing.

**Hoe het voor de leerling gaat.** Hij vult de toegangscode van de dag in,
kiest zijn klas, typt zijn naam en vult zijn e-mailadres in. Dat adres is
verplicht. Daarna kiest hij per ronde een workshop uit een keuzelijst, alles op
één scherm. Pauzes staan er niet bij, daar valt niets te kiezen. Een keuze
staat meteen vast, zodat niemand anders zijn plek inpikt.
Heeft hij in elke ronde iets, dan drukt hij op **Bevestigen** en krijgt hij zijn
planning per mail, in de huisstijl van Skool Workshop. Zolang de inschrijving
open staat, kan hij nog wisselen. Staat de dag op schoolmail, dan vult hij geen
adres in: de bevestiging gaat dan naar zijn schoolmail.

Het adres dat een leerling zelf intypt, wordt apart bewaard en geeft nergens
toegang toe. Het verdwijnt samen met de rest als de bewaartermijn voorbij is.

De mail komt van **Team Skool Workshop** en is ook zo ondertekend. Dat geldt
voor alle automatische mails. Alleen de mail met de lijsten aan de school
houdt de persoonlijke handtekening van Clinten.

**Wie zit er in een klas?** Klik in het beheer bij Klassen op de naam van een
klas. Je ziet dan in een pop-up alle leerlingen met wat ze per ronde hebben.
Wie nog niets heeft gekozen, staat in het rood.

Zo ziet de leerling het op zijn telefoon (voorbeeld met verzonnen gegevens):

![De inschrijving zoals een leerling hem op de telefoon ziet](schermen/leerling-mobiel-voorbeeld.png)

**Krijgt iemand "Deze pagina bestaat niet" bij de inschrijflink?** Dan staat de
leerlingenpagina voor de hele site nog uit. Dat is een schakelaar bij Clinten,
niet bij jou. Zolang hij uit staat, kan geen enkele leerling erin, ook niet bij
een dag die op open staat.

**Heeft de school e-mailadressen aangeleverd?** Dan kun je bij "Gegevens van de
dag" kiezen voor "Met een cijfercode op het schooladres". De leerling kiest dan
zijn klas en naam, en krijgt een code van zes cijfers op het adres dat de school
van hem heeft. Komt hij niet bij zijn mail, zoek hem dan op bij **Eén leerling
opzoeken**: daar staat zijn persoonlijke code, die hij invult via "Ik kan niet
bij mijn schoolmail".

### Wat de school zelf ziet

Heeft de school een account in het klantportaal, dan staat daar het menu-item
**Inschrijvingen** zodra de dag openstaat. De contactpersonen zien wie er
meedoet, wie nog niet klaar is en wat iedereen heeft gekozen, en ze kunnen de
klassen- en workshoplijsten downloaden.

De workshoplijsten hebben het logo van Skool Workshop en per leerling een vakje
**Aanwezig**, zodat de workshopdocent kan afvinken wie er is. Onderaan staat
ruimte voor het aantal aanwezigen en de naam van de docent. In de Excel-versie
staat dezelfde kolom.

Staat de dag nog op concept, of heeft de school geen inschrijfdag, dan ziet
ze in het portaal niets van dit onderdeel. Een school zonder account gebruikt
de online inzage uit stap 7.

## 6. Terwijl de inschrijving loopt

Bovenin zie je hoeveel leerlingen helemaal klaar zijn en hoeveel er nog niets
gekozen hebben.

Belt er iemand, zoek de leerling dan op bij **Eén leerling opzoeken**. Op naam of op
de code die iemand voorleest. Daar kun je:

- **Nieuwe code** geven als een leerling op een dag met schoolmail zijn code
  kwijt is. De oude vervalt meteen.
- **Vrijstellen** wie niet meedoet. Die telt dan nergens meer mee.
- **Inschrijving vrijgeven** als iemand zich voor een ander heeft ingeschreven.
  De gemaakte keuzes blijven dan staan; die haal je apart weg als dat ook nodig
  is.
- **Verwijderen** wie helemaal niet op de lijst hoort.

Gaat er iets echt mis, bijvoorbeeld een link die op internet is beland, dan zet
je de **toegangscode uit**. Er komt dan niemand meer binnen, ook niet wie het
scherm nog open heeft staan. Alle keuzes blijven bewaard.

## 7. Afronden

Druk op **Inschrijving sluiten**. Leerlingen kunnen nu niets meer wijzigen.

1. **Wat er nog niet klopt en automatisch indelen.** In dezelfde kaart zie je
   wie nog een ronde mist. Klik op **Voorstel bekijken**: je ziet wie waar
   terechtkomt. Pas als je op **Indeling bevestigen** klikt, wordt het uitgevoerd. Wie zelf gekozen
   heeft, blijft staan waar hij staat.
2. **Lijsten versturen.** Vul bij **Naar** het adres van de school in en klik "Mail
   bekijken". Je ziet precies wat er verstuurd wordt, met de vier bestanden als
   bijlage. Daarna versturen.
3. **Online inzage voor de school.** Voor een school zonder account in het
   klantportaal. Vul bij **Toegang aanmaken en mailen** de naam en het
   e-mailadres van de contactpersoon in. Die krijgt een mail in de huisstijl
   met een korte link (de naam van de school en de dag, bijvoorbeeld
   `mijn.skoolworkshop.nl/indeling/curio-effent-cultuurdag`) en een inlogcode.
   Link en code staan ook één keer op je scherm. Je kunt de toegang op elk
   moment intrekken.

Zelf de lijsten bekijken? Op het tabblad **Afronden** openen **Klassenlijsten**
en **Workshoplijsten** als PDF in je browser. Daar kun je ze downloaden of
printen.
4. **Definitieve planning naar leerlingen.** Alleen als de school adressen heeft
   aangeleverd. Vooral bedoeld voor wie automatisch is ingedeeld, want die weet
   nog van niets.

   Zo ziet de school het, na het invullen van de code:

   ![De online inzage voor de school](schermen/school-indeling.jpg)

## 8. Na de dag

Je hoeft niets te doen. Dertig dagen na de cultuurdag verdwijnen de namen, de
adressen, de codes en de keuzes vanzelf. De dag zelf blijft staan met zijn
rooster en workshops, zodat je altijd kunt terugkijken wat er die dag gedraaid
heeft.

Heeft een school een andere afspraak, zet dan bij "Gegevens van de dag" een
eigen datum bij **Leerlinggegevens bewaren tot**. In het scherm staat altijd in
gewone taal wanneer het gaat gebeuren.

---

## Als iets niet lukt

| Wat je ziet | Wat er aan de hand is |
| --- | --- |
| "Zet eerst minstens één ronde klaar" | De dag heeft nog geen rondes, of alleen pauzes. |
| "Het rooster klopt nog niet" | Er is een ronde waarin een klas niets kan kiezen. Het scherm zegt welke. |
| "De toegangscode van deze dag staat uit" | Zet hem weer aan bij de inschrijflink. |
| Een leerling zegt: mijn code werkt niet | Zoek hem op bij Eén leerling opzoeken. Staat hij er niet, dan ontbreekt hij op de lijst van de school. |
| "Even wachten, er zijn te veel pogingen gedaan" | Iemand heeft te vaak een foute code ingetypt. Na tien minuten mag het weer. |
| Een leerling krijgt geen mail | Kijk of er een adres bij hem staat. Zo niet, zet de dag bij Gegevens van de dag op "Door de eigen naam op te zoeken". |
| Een factuur komt niet binnen | Vier mogelijke redenen, en bij de synchronisatie staat welke: de locatie heeft geen Moneybird-koppeling, het contact hangt aan twee locaties, de locatie doet nog niet mee, of de factuur is van vóór het startmoment. |
| Een factuur staat bij de verkeerde school | Dat kan niet automatisch gebeuren: we koppelen alleen op het Moneybird-contact-ID. Staat hij er toch, dan is het contact bij de verkeerde locatie gekoppeld. Ontkoppel het daar en koppel het bij de juiste. |
| Punten worden niet toegekend | Vier gebruikelijke redenen: de contactpersoon van de boeking heeft nog geen account, hij is geen actief lid van die locatie, de boeking dateert van vóór het startmoment van de locatie, of de factuur is nog niet volledig betaald (dan staan ze op "in behandeling"). |
| Een contactpersoon ziet minder punten dan verwacht | Kijk bij Inwisselen of er een verzoek openstaat. Die punten zijn gereserveerd tot je het verzoek afhandelt. |
| "Onvoldoende saldo" bij een verzoek | Een collega van dezelfde locatie heeft al een verzoek lopen. Het saldo is van de locatie, dus dat telt mee. |
| Een klant kan niet inloggen | Kijk of hij een actieve uitnodiging heeft en of zijn e-mailadres klopt. Een uitnodiging verloopt na veertien dagen. |

Kom je er niet uit, bel Clinten. Er gaat niets stuk: alles wat ingrijpend is
vraagt eerst om een bevestiging, en gemaakte keuzes worden nooit zomaar
weggegooid.
