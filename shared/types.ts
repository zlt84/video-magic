// Közös típusok a szerver és a felület között.

export type TakeKind = "image" | "video";
export type TakeStatus = "queued" | "running" | "done" | "failed";
export type ProviderId = "local" | "fal" | "comfy" | "mock";

export interface Take {
  id: string;
  kind: TakeKind;
  model: string;
  prompt: string;
  status: TakeStatus;
  /** Projektmappához relatív útvonal, pl. outputs/s01/abc.png */
  file?: string;
  /** Videónál: melyik képből indult (projektmappához relatív) */
  sourceImage?: string;
  estCostUsd: number;
  error?: string;
  createdAt: string;
  finishedAt?: string;
  /** Szabad szöveges megjegyzés / értékelés */
  note?: string;
  /** crop = fotó kivágás, edit = AI módosítás a kezdőképen, generate = teljes AI generálás, video */
  mode?: "crop" | "edit" | "generate";
}

/** 16:9-es kivágás egy referenciafotóból, a fotó méretéhez viszonyított (0–1) koordinátákkal. A magasság a szélességből és a 16:9 arányból adódik. */
export interface Crop {
  ref: string;
  x: number;
  y: number;
  w: number;
}

/** Hangeffekt egy jeleneten belül */
export interface SfxCue {
  /** hang/ mappán belüli fájlnév */
  file: string;
  /** Kezdés a jelenet elejétől (mp) */
  offset: number;
  /** Hangerő (1 = eredeti) */
  volume: number;
  /** Ismétlődjön a jelenet végéig (háttérzajokhoz) */
  fill?: boolean;
  fadeIn?: number;
  fadeOut?: number;
}

/**
 * Folyamatos háttérhang (alapzaj) több jeleneten át: nem vágódik el a vágásoknál.
 * A szomszédos alapzajok a jelenethatáron átúsznak egymásba (fadeIn/fadeOut a határra középre igazítva).
 */
export interface AmbienceCue {
  file: string;
  /** Első jelenet azonosítója */
  from: string;
  /** Utolsó jelenet azonosítója (ugyanaz is lehet) */
  to: string;
  volume: number;
  /** Átúszás hossza az elején / végén (mp) */
  fadeIn: number;
  fadeOut: number;
  /** Eltolás a „from” jelenet elejétől (mp, pl. később induló zúgás) */
  startOffset?: number;
  /** Ha meg van adva: a „to” jelenet elejétől számítva ekkor ér véget (különben a jelenet végén) */
  endAt?: number;
  note?: string;
}

/** Egy zeneszám egy szakaszra: melyik jelenettől meddig, a szám melyik pontjától */
export interface MusicTrack {
  file: string;
  /** Kezdő jelenet (a „start” ehhez képest eltolás, mp) */
  startScene: string;
  start: number;
  /** A számon belül innen indul (mp) */
  inPoint: number;
  /** Ennek a jelenetnek az elején ér véget (üres: a film végéig) */
  endScene?: string;
  /** Eltolás az endScene elejéhez képest (pl. átúszáshoz pozitív) */
  endOffset?: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  note?: string;
}

/** Zenesáv a filmen */
export interface MusicCue {
  file: string;
  /** Ha meg van adva, ennek a jelenetnek az elejéhez igazodik (a start ehhez képest eltolás) */
  startScene?: string;
  /** Kezdés a film elejétől, az intro után (mp) */
  start: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

export interface Scene {
  id: string;
  /** Felvonás / blokk, pl. "I. Az elfeledett monitor" */
  act?: string;
  title: string;
  /** A végső vágásban használt hossz másodpercben */
  duration: number;
  /** "present" = hideg jelen, "memory" = meleg emlék — a projekt looks-ából fűz a prompthoz */
  look?: string;
  /** Referenciaképek (refs/ mappán belüli fájlnevek) — képgenerálásnál bemenetként mennek */
  refs: string[];
  /** Fotó kivágás (a valódi fotó a kiindulópont) */
  crop?: Crop;
  /** Minimális AI módosítás a kezdőképen (pl. „add snow”) — üresen hagyva a fotó változatlan marad */
  editPrompt?: string;
  /** Teljes AI generálás promptja — csak fotó nélküli jelenetekhez (pl. emlékek) */
  imagePrompt: string;
  videoPrompt: string;
  negativePrompt?: string;
  imageModel?: string;
  editModel?: string;
  videoModel?: string;
  /** A kiválasztott kezdőkép (projektmappához relatív): egy kép-take vagy egy ref */
  keyframe?: string;
  /** A jóváhagyott videó-take azonosítója */
  approvedVideo?: string;
  /** Hang / zene jegyzet a vágáshoz */
  audio?: string;
  /** Kihagyva a vágásból (a jelenet és az anyagai megmaradnak) */
  excluded?: boolean;
  /** Szerkesztésnél (edit mód) a kezdőkép mellé küldött extra referenciaképek (refs/ fájlnevek) */
  editRefs?: string[];
  /** Hangeffektek / háttérzajok ehhez a jelenethez */
  sfx?: SfxCue[];
  notes?: string;
  takes: Take[];
}

/** Animált főcím a durva vágásban */
export interface TitleCard {
  enabled: boolean;
  text: string;
  subtitle?: string;
  /** Megjelenés a film elejétől (az intro után) másodpercben */
  start: number;
  /** Teljes hossz az elhalványulással együtt */
  duration: number;
  /** Elhalványulás hossza */
  fadeOut: number;
}

export interface Project {
  id: string;
  title: string;
  budgetUsd: number;
  fps: number;
  width: number;
  height: number;
  defaultImageModel: string;
  defaultEditModel: string;
  defaultVideoModel: string;
  /** Az AI módosítás elé fűzött utasítás, hogy a fotó többi része érintetlen maradjon */
  editPrefix: string;
  /** Minden képprompt végére fűzött stílus, look szerint */
  looks: Record<string, string>;
  /** Mindig hozzáfűzött szöveg (pl. a monitor leírása a konzisztenciához) */
  globalImageSuffix?: string;
  /** Minden export elejére kerülő intro videó (abszolút útvonal a gépen) */
  intro?: string;
  /** Bekerüljön-e az intro az exportba */
  useIntro?: boolean;
  /** Animált főcím */
  titleCard?: TitleCard;
  /** Zenesáv */
  music?: MusicCue;
  /** Több zeneszám a filmen (ha meg van adva és nem üres, a „music” helyett ezek szólnak) */
  musicTracks?: MusicTrack[];
  /** Folyamatos alapzajok */
  ambience?: AmbienceCue[];
  /** Hanggenerálásra költött összeg (USD) */
  audioSpentUsd?: number;
}

export interface ModelInfo {
  id: string;
  label: string;
  kind: TakeKind;
  provider: ProviderId;
  /** Ember által olvasható árinfó */
  priceHint: string;
  /** Becsült ár: base + max(0, hossz - baseSec) * perSec (képnél csak base) */
  price: { base: number; baseSec?: number; perSec?: number };
  supportsRefs: boolean;
  /** Videómodellnél a támogatott hosszak (mp) */
  durations?: number[];
}

export interface ProjectState {
  project: Project;
  scenes: Scene[];
  refs: string[];
  models: ModelInfo[];
  providers: Record<ProviderId, { available: boolean; detail: string }>;
  spentUsd: number;
  pendingUsd: number;
  exports: string[];
  /** A hang/ mappa fájljai */
  audioFiles: string[];
  /** Az intro fájl állapota (megvan-e, milyen hosszú, van-e hangja) */
  intro?: { exists: boolean; duration?: number; hasAudio?: boolean };
}

/** Becsült költség egy generálásra (USD). */
export function estimateUsd(model: Pick<ModelInfo, "price">, durationSec = 0): number {
  const { base, baseSec = 0, perSec = 0 } = model.price;
  return base + Math.max(0, durationSec - baseSec) * perSec;
}

/** A generált klip hossza: a modell által támogatott legkisebb hossz, ami ≥ a jelenet hossza. */
export function pickDuration(model: Pick<ModelInfo, "durations">, sceneDuration: number): number {
  const ds = model.durations ?? [5];
  return ds.find((d) => d >= sceneDuration) ?? ds[ds.length - 1];
}
