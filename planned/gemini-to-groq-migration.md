# Byt AI-listgenerering från Gemini till Groq

Undersökt 2026-12-30 för Looplists Vite/React-app, Firebase Authentication och
GitHub Pages.

## Valt upplägg

Vi börjar med ett direktanrop från webbläsaren till Groq. Ägaren har accepterat
att detta är osäkrare eftersom appen används internt bakom inloggning. Cloudflare
Worker är reservlösningen om direktanropet inte fungerar eller om nyckeln senare
inte längre ska vara publik. Firebase Functions/Blaze är inte förstahandsval.

```text
Nu: React-app -> Groq Chat Completions API
Reserv: React-app -> Cloudflare Worker -> Groq Chat Completions API
```

**Viktig risk:** `VITE_GROQ_API_KEY` byggs in i publika JavaScript-filer.
Firebase-inloggning skyddar appens normala UI, men skyddar inte API-nyckeln från
att kopieras och användas utanför appen. CORS begränsar inte vem som får anropa
API:t. Om nyckeln missbrukas måste den återkallas/roteras.

En CORS-preflight från Looplists GitHub Pages-origin till Groq svarade med
`204` och `Access-Control-Allow-Origin: *` den 2026-12-30. Detta visar att ett
direktanrop fungerade tekniskt vid kontrollen; det är ingen säkerhetsgaranti och
kan ändras.

## Groq-val och kompatibilitet

- API: `https://api.groq.com/openai/v1/chat/completions`.
- Modellkandidat: `openai/gpt-oss-20b`. Groqs aktuella modellista anger den som
  produktionsmodell och dokumenterar stöd för Strict Structured Outputs.
  Kontrollera kontoåtkomst och aktuella gränser i Groq Console.
- Anropet använder `system`- och `user`-meddelanden i stället för Geminis
  `systemInstruction`.
- Strikt JSON-schema kräver alla fält och `additionalProperties: false`.
  `categories` och `todos` skickas därför alltid som arrayer; tomma arrayer
  normaliseras till saknade valfria fält i appens befintliga `GeneratedList`.
- Groqs normala inferensanrop sparas inte som standard enligt deras nuvarande
  datadokumentation, men promptar/svar kan tillfälligt loggas i upp till 30 dagar
  för drift och missbruksutredning. Groq anger att lagrade kunddata ligger i USA.

## Checklista för direktvägen

### 1. Groq-konto och nyckel

- [ ] Skapa Groq-konto och API-nyckel i [Groq Console](https://console.groq.com/keys).
- [ ] Kontrollera att `openai/gpt-oss-20b` är tillgänglig och granska priser,
  användningsgränser och eventuella hårda tak i Console.
- [ ] Använd en separat nyckel bara för Looplist. Dela den inte i chatten, lägg
  den inte i Git och använd den inte för andra system.
- [ ] Lägg lokalt `VITE_GROQ_API_KEY` i den ignorerade `.env`-filen och ange
  `VITE_GROQ_MODEL=openai/gpt-oss-20b`. Starta om Vite efter ändring.
- [ ] Lägg samma variabler i GitHub Actions Secrets för GitHub Pages-bygget.
  Secret-skyddet gäller bara före bygget: nyckeln blir publik i den färdiga appen.

### 2. Byt API-anropet

- [x] Byt `src/services/aiService.ts` till direkt `fetch` mot Groq; använd inte
  `groq-sdk` i frontend.
- [x] Flytta instruktionen till Groqs `system`-message och behåll användarens
  prompt som `user`-message.
- [x] Begär Strict Structured Outputs för `title`, `items`, `categories` och
  `todos`; validera svaret innan UI:t använder det.
- [x] Begränsa normal användning till vald modell och en rimlig
  `max_completion_tokens`. Det minskar oavsiktlig användning men kan kringgås av
  någon som har kopierat nyckeln.
- [x] Behåll befintliga felmeddelanden för autentisering, rate limits,
  nätverksfel och Groq-tillgänglighet utan att logga nyckeln.

### 3. Ta bort Gemini-referenser

- [x] Byt modellval, localStorage-nyckel och Gemini-ikoner/texter till Groq eller
  neutral AI-branding.
- [x] Ta bort `@google/generative-ai` och Gemini-nycklar ur appkonfigurationen.
- [x] Uppdatera `.env.example`, README och GitHub Actions till
  `VITE_GROQ_API_KEY` / `VITE_GROQ_MODEL`.
- [ ] Sätt de nya Groq-variablerna lokalt och i GitHub Actions; återkalla inte
  Gemini-nyckeln förrän Groq fungerar i den publicerade appen.

### 4. Test och driftsättning

- [x] Lägg till mockade tester för Groq-request, JSON-normalisering och HTTP-fel.
- [x] Verifiera UI-tester, lint och TypeScript/produktionsbygge.
- [ ] Testa med en riktig nyckel lokalt; generera platt lista, kategorier och
  föreslagna todos.
- [ ] Deploya till GitHub Pages och testa hela flödet med inloggad användare.
- [ ] Kontrollera Groq-användning direkt efter deploy och därefter regelbundet.
- [ ] Bekräfta att ingen nyckel har committats. Utgå från att nyckeln kan läsas
  ur den publicerade bundle:n.
- [ ] När migreringen fungerar: ta bort gamla Gemini-secrets och återkalla den
  gamla Google-nyckeln.

## Reserv: Cloudflare Worker

Använd detta om Groq CORS ändras, om exponerad nyckel blir oacceptabel eller om
Looplist delas med fler användare. En Worker behöver inte använda Firebase
Functions/Blaze, men kräver separat Cloudflare-deploy.

- [ ] Skapa Worker och lägg `GROQ_API_KEY` som server-side secret, aldrig som
  `VITE_*`.
- [ ] Flytta Groq-anropet till Worker och ändra frontendens service till att
  anropa Worker-endpointen.
- [ ] Tillåt bara Looplists produktionsorigin och lokal utvecklingsorigin i CORS.
- [ ] Lägg till autentisering och rate limiting i Worker. Att bara gömma Groq-
  nyckeln räcker inte för att hindra obehörig användning av den publika endpointen.
- [ ] Testa och deploya Worker före frontendändringen; verifiera att nyckeln inte
  förekommer i frontendens bundle eller nätverksanrop.

## Referenser

- [Groq Quickstart](https://console.groq.com/docs/quickstart)
- [Groq OpenAI Compatibility](https://console.groq.com/docs/openai)
- [Groq Chat Completions](https://console.groq.com/docs/text-chat)
- [Groq Structured Outputs och modellstöd](https://console.groq.com/docs/structured-outputs)
- [Groq Models](https://console.groq.com/docs/models)
- [Groq Rate Limits](https://console.groq.com/docs/rate-limits)
- [Groq Your Data](https://console.groq.com/docs/your-data)
- [Groq TypeScript SDK: browser-säkerhetsvarning](https://github.com/groq/groq-typescript#readme)
