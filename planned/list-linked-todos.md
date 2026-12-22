# Att göra kopplat till en lista

## Bakgrund

En lista som **Resa till Stockholm** innehåller ofta saker som ska packas, men också förberedelser som behöver utföras: vattna blommor, slänga soporna eller ordna med nycklar. De här punkterna är uppgifter, inte saker att bocka av i packlistan.

I dag finns två relevanta modeller:

- `Item` hör till en lista och passar för saker som ska packas eller checkas av.
- `Todo` är en fristående uppgift med titel, beskrivning, prioritet och status.

Målet är att kunna koppla en eller flera befintliga eller nya todos till en lista, utan att blanda ihop dem med packlistans innehåll. Uppgifter ska fortsatt gå att hitta i den globala att göra-vyn.

## Rekommendation

Utöka `Todo` med en valfri `listId`-koppling och visa kopplade todos i en egen **Att göra**-sektion på listans detaljsida. Den globala att göra-vyn fortsätter visa alla todos, men visar listnamnet för kopplade uppgifter och kan erbjuda filtrering per lista.

Exempel på **Resa till Stockholm**:

- **Packlista:** kläder, laddare, tandborste
- **Att göra:** vattna blommorna, slänga soporna, ordna nycklar

Det återanvänder befintlig Todo-modell och dess prioritet/status, undviker dubblerad funktionalitet och gör kopplingen synlig från båda håll.

## Alternativ

### 1. Koppla befintliga todos till listor — rekommenderat

Lägg till en valfri koppling från `Todo` till `List`. En todo kan skapas direkt i listans Att göra-sektion eller kopplas till en lista i den globala vyn.

**Fördelar**

- Återanvänder befintlig modell för todos, inklusive beskrivning, prioritet och slutförd-status.
- Samma uppgift visas i listvyn och den globala att göra-vyn; ingen synkronisering av dubbla poster.
- Kopplingen kan tas bort utan att uppgiften behöver raderas.

**Att ta ställning till**

- Om en todo ska kunna kopplas till högst en lista. Börja med en lista per todo för tydlig ägarskap och enklare UI.
- Om arkivering eller radering av en lista ska lämna dess todos kvar som fristående uppgifter. Rekommendation: arkivering behåller kopplingen; radering av listan tar bort kopplingen men inte själva todos.

### 2. En särskild att-göra-sektion i listan

Lagra uppgifter som en separat lista inuti listan, med samma Todo-fält som i den globala vyn.

**Fördelar:** Listans tillhörighet blir självklar och uppgifterna kan hämtas tillsammans med listan.

**Nackdelar:** Todos riskerar att få två lagrings- och synkroniseringsflöden. Den globala att göra-vyn behöver läsa både fristående todos och listornas inbäddade uppgifter, vilket ökar komplexiteten för redigering, realtidssynk och radering.

### 3. Använd vanliga listpunkter med en särskild sektion

Skapa exempelvis sektionen **Att göra** och lägg uppgifterna som vanliga `Item`-objekt.

**Fördelar:** Minsta synliga förändring i datamodellen och återanvänder listans befintliga sektioner.

**Nackdelar:** Uppgifter kan inte visas i den globala att göra-vyn utan ytterligare koppling eller duplicering. De saknar också Todo-modellens beskrivning och prioritet. En sektion blandar olika typer av innehåll och kan ge oväntat beteende i sortering, trestegsläge och statistik.

## UX-förslag

1. Lägg till en tydligt åtskild **Att göra**-sektion på listans detaljsida, vid sidan av eller efter packlistans innehåll.
2. Visa antal ofärdiga uppgifter i sektionsrubriken, till exempel **Att göra (2)**.
3. Erbjud snabb tilläggning med titel. Beskrivning och prioritet kan redigeras i samma vy som övriga todos.
4. Låt användaren markera en uppgift som klar, redigera den, ta bort den eller koppla loss den från listan.
5. I den globala att göra-vyn visas kopplad lista som en länk eller etikett; öppning navigerar till listan.
6. När en lista saknar uppgifter visas en enkel uppmaning att lägga till förberedelser.
7. Separera visuellt listans `Item`-checklista från todos så att **att packa** inte blandas ihop med **att utföra**.

## Föreslagen teknisk plan

### 1. Datamodell och kompatibilitet

- Lägg till `listId?: string` på `Todo`.
- Befintliga todos utan `listId` förblir fristående; ingen obligatorisk migrering behövs.
- Använd befintliga Todo-ID:n och skapa inte en separat kopia när en uppgift visas på en lista.

### 2. Persistens och synkronisering

- Följ befintligt flöde för todos i context och Firestore, och säkerställ att `listId` sparas, uppdateras och synkroniseras.
- Hantera äldre dokument där `listId` saknas.
- Definiera uttryckligt beteende för radering och arkivering av en lista. Föreslagen standard: arkivering påverkar inte kopplingen; radering tar bort kopplingen men bevarar uppgiften.
- Kontrollera import/export och eventuell lokal lagring så att kopplingen inte tappas.

### 3. Listvyn

- Hämta todos vars `listId` matchar den öppna listan.
- Lägg till separat Att göra-sektion med snabbskapande och befintliga åtgärder för todos.
- Visa antal ofärdiga uppgifter och lämpligt tomt läge.
- Säkerställ att vanliga listfunktioner, som sortering och trestegsläge, bara påverkar packlistans `Item`-objekt.

### 4. Globala att göra-vyn

- Behåll befintligt beteende för fristående uppgifter.
- Visa listnamn på kopplade uppgifter och gör listan öppningsbar.
- Lägg vid behov till filtrering per lista, men håll första versionen enkel.

### 5. Testning och utrullning

- Testa att skapa, redigera, slutföra, koppla loss och radera en kopplad todo från båda vyerna.
- Testa att äldre fristående todos fungerar oförändrat och att flera listor inte visar varandras uppgifter.
- Testa arkivering/radering, realtidssynk samt relevanta Firestore-regler.
- Kontrollera mobil layout, svenska/engelska texter och att packlistans sortering och trestegsläge inte påverkas.

## Avgränsning för första versionen

- En todo kopplas till högst en lista.
- Ingen ny typ av checklistpunkt eller duplicerad Todo-modell.
- Inga förfallodatum, beroenden mellan uppgifter eller uppgiftsmallar i första versionen.
- Fristående todos fortsätter fungera precis som tidigare.

## Beslut att bekräfta före implementation

- Ska en todo kunna tillhöra flera listor? Rekommendation: nej i första versionen.
- Ska uppgifter finnas kvar som fristående todos om deras lista raderas? Rekommendation: ja.
- Ska den globala att göra-vyn kunna filtrera på lista i första versionen? Rekommendation: visa listkopplingen först och lägg filter till senare om behov finns.
