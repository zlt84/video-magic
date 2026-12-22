import type { ModelDef } from "../models.ts";

export interface ImageJob {
  model: ModelDef;
  prompt: string;
  /** Abszolút útvonalak a referenciaképekhez */
  refPaths: string[];
  /** Abszolút kimeneti útvonal kiterjesztés nélkül — a provider dönti el a kiterjesztést */
  outBase: string;
  width: number;
  height: number;
  /** Szerkesztés: a bemeneti kép arányát és kompozícióját meg kell tartani */
  edit?: boolean;
}

export interface VideoJob {
  model: ModelDef;
  prompt: string;
  negativePrompt?: string;
  /** Abszolút útvonal a kezdőképhez */
  startImage: string;
  duration: number;
  /** Abszolút kimeneti útvonal (.mp4) */
  outPath: string;
  width: number;
  height: number;
}

export interface Provider {
  status(): Promise<{ available: boolean; detail: string }>;
  /** Visszaadja a létrehozott fájl abszolút útvonalát */
  image(job: ImageJob): Promise<string>;
  video(job: VideoJob): Promise<string>;
}
