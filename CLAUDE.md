# video-magic — tudnivalók Claude Code-nak

Saját AI filmstúdió-felület (Node 22+, TypeScript, Express 5 + Vite/React 19). Windowson fut.

- Indítás: `npm run dev` (szerver: 5174, felület: 5173). Típusellenőrzés: `npm run typecheck`.
- Nincs adatbázis: a projekt állapota a `projects/<id>/scenes.json` és `project.json` fájlokban van.
- A `scenes.json` futó szerver mellett is szerkeszthető; a szerver újratölti.
  A jelenetmezőket (prompt, hossz, refs, look stb.) szabadon írhatod; a `takes` tömbhöz ne nyúlj, azt a szerver kezeli.
- Alapelv: a valódi fotó a kiindulópont (scene.crop → kivágás), az AI csak minimálisan módosít (scene.editPrompt, project.editPrefix). Teljes generálás (scene.imagePrompt) csak fotó nélküli jelenetekhez.
- Jelenet-promptok angolul, a felület szövegei magyarul.
- Modellek és árak: `server/models.ts`. fal bemeneti mezők: `server/providers/fal.ts`
  (a fal modelloldalak `/llms.txt` sémája alapján — új modellnél ott ellenőrizd a mezőneveket).
- Ne adj hozzá natív függőséget (better-sqlite3, sharp stb.): Windowson build nélkül kell települnie.
- Fájltörlés helyett a szerver `outputs/_trash`-be mozgat.
- Teszteléshez a `mock-image` / `mock-video` modell ingyenes.
- One Last Boot: a valódi monitor (Hyundai, törtfehér CRT) TALPON áll az avarban, a képcső betört, mellette a letört hátlap. A bekapcsolásjelző LED az alsó peremen, a gombok mellett van. A régi (fejjel lefelé fotózott) anyag a projects/one-last-boot/_archiv-fejjel-lefele mappában van, ne használd.
