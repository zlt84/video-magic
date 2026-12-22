# video-magic 🎬

Saját AI filmstúdió-felület: jelenetenként kezdőkép-generálás referenciafotókból,
animálás (image-to-video), jóváhagyás, és egy kattintásos durva vágás.
Első projekt: **One Last Boot – Egy utolsó rendszerindítás**.

Előfizetés nélkül működik: a fal.ai kreditalapú (csak a generálásért fizetsz),
a helyi ComfyUI ingyenes, a `mock` provider pedig teszteléshez van.

## Indítás

```bash
npm install
copy .env.example .env      # majd írd bele a FAL_KEY-t
npm run dev
```

- Felület: http://localhost:5173
- Szerver (API): http://localhost:5174

Éles módban: `npm run build`, majd `npm start` → http://localhost:5174

Az ffmpeg az `ffmpeg-static` csomaggal együtt települ, külön nem kell.

## Munkafolyamat

A kiindulópont mindig a **valódi fotó**: az AI nem rajzolja újra a jelenetet, csak minimálisan módosít rajta.

1. **Jelenet kiválasztása** bal oldalt (blokkonként csoportosítva).
2. **① Fotó kivágás** — válassz fotót, húzd a 16:9-es keretet, a csúszkával totál ↔ közeli.
   „Kivágás → kezdőkép”: ingyenes, AI nélkül, ffmpeg-gel készül 1920×1080-ban.
   Ugyanarról a fotóról több beállítás is kivágható.
3. **② Minimális módosítás** (opcionális) — pl. „Cover everything with fresh snow. Make it night.”
   Az AI csak az aktuális kezdőképet kapja meg, egy „ne változtass semmi mást” előtaggal
   (⚙ beállításokban szerkeszthető). Ha üresen hagyod, a fotó változatlan marad.
   A jó eredményre kattintva az lesz a kezdőkép, és arra újabb módosítás láncolható.
   „⤓ mentés referenciaként”: a kezdőkép bekerül a fotók közé, így más jelenetek is ebből dolgozhatnak
   (pl. egyszer hozzáadod a gépházat, és az évszakok mind erre épülnek).
4. **③ Animálás** — a kezdőkép az első képkocka, a mozgás/kamera prompt szerint mozdul meg.
5. A jó videón **✓ jóváhagy**.
6. **⬇ Durva vágás**: a jóváhagyott videók sorban, egységesen 1920×1080 / 24 fps-re hozva,
   a jelenet hosszára vágva. Ahol még nincs videó, ott a kezdőkép áll (animatic).
   A kész fájl a `projects/<projekt>/exports/` mappába kerül, mellette egy `.txt` lista a forrásokról.

Fotó nélküli jeleneteknél (pl. az 1990-es évekbeli emlékek) a „Teljes AI generálás” panel használható.
A színezés (hideg jelen / meleg emlék) Resolve-ban készül, nem AI-val.

**Hó, eső, apró részecskék:** az AI-videómodellek ezeket villódzva, „timelapse-szerűen” rajzolják.
Ilyen jeleneteknél használd a helyi kameramozgást (`Lassú közelítés` stb.), és a havat Resolve-ban
tedd rá (Fusion részecskék vagy hóeséses overlay felvétel Screen keveréssel) — így minden jelenetben egységes.

**Tipp:** a telefonról az eredeti, teljes felbontású fotókat másold a `refs/` mappába (azonos néven felülírva),
így a közeli kivágások is élesek lesznek.

## Intro és főcím

- **Intro** (⚙ beállítások): minden durva vágás elejére kerül, a vége feketébe úszik, az első jelenet feketéből indul.
- **Animált főcím** (⚙ beállítások): cím + alcím, a megadott időpontban (az intro után számolva) jelenik meg.
  CRT-hatással: vékony fénylő vonalból nyílik ki, kettőt villan, egy pillanatra piros–kék színszórás, aztán lassan elhalványul.
  Betűtípus: Poppins Light (`assets/fonts`, SIL Open Font License). A felirat libass-szal (ASS) kerül a képre.

## Költségkeret

A fejlécben látszik az elköltött és a folyamatban lévő becsült összeg. Ha egy generálás
túllépné a keretet, a szerver nem indítja el. A keret a ⚙ beállításokban módosítható.
Az árak becslések (`server/models.ts`), a valós egyenleget a fal dashboard mutatja.
Minden kész generálás bekerül a `costs.jsonl` naplóba.

## Projekt mappa

```
projects/one-last-boot/
  project.json   beállítások, keret, hangulatok (looks)
  scenes.json    jelenetek + take-ek — kézzel vagy Claude Code-dal is szerkeszthető
  refs/          referenciafotók
  outputs/       generált képek, videók (jelenetenként); törölt take-ek: outputs/_trash
  exports/       durva vágások
```

A `scenes.json`-t futó szerver mellett is lehet szerkeszteni: a szerver észreveszi és
újratölti. A jelenetmezőknél a fájl nyer, a take-eket viszont a szerver kezeli.

## Providerek és modellek

| Provider | Mi kell hozzá | Modellek |
|---|---|---|
| `local` | semmi | lassú közelítés / távolodás / pásztázás a fotón — ffmpeg, AI nélkül, ingyenes, villódzásmentes |
| `fal`   | `FAL_KEY` a `.env`-ben | Nano Banana edit, FLUX Kontext Pro, Kling 2.5 Turbo Pro, Kling 2.6 Pro |
| `comfy` | futó ComfyUI + `workflows/*.json` | helyi kép, Wan 2.2 i2v — lásd `workflows/README.md` |
| `mock`  | semmi | teszt kép / videó, ingyenes |

Új modell: egy bejegyzés a `server/models.ts`-be, és ha a bemeneti mezői eltérnek,
egy ág a `server/providers/fal.ts`-ben.

## Felépítés

```
server/            Express API (TypeScript, tsx-szel fut)
  index.ts         végpontok
  store.ts         JSON tároló, külső szerkesztés észlelése
  jobs.ts          generálási sor, keretellenőrzés
  models.ts        modell-regiszter, árak
  export.ts        durva vágás ffmpeg-gel
  providers/       fal, comfy, mock
shared/types.ts    közös típusok
web/               Vite + React felület
workflows/         ComfyUI API workflow-k
```
