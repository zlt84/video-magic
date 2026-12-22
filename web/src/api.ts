import type { Crop, Project, ProjectState, Scene, Take } from "../../shared/types.ts";

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body instanceof FormData || body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  state: () => req<ProjectState>("GET", "/api/state"),
  updateProject: (patch: Partial<Project>) => req<ProjectState>("PUT", "/api/project", patch),
  addScene: (after?: string) => req<Scene>("POST", "/api/scenes", { after }),
  updateScene: (id: string, patch: Partial<Scene>) => req<Scene>("PUT", `/api/scenes/${id}`, patch),
  deleteScene: (id: string) => req("DELETE", `/api/scenes/${id}`),
  reorder: (ids: string[]) => req("POST", "/api/scenes/reorder", { ids }),
  promptPreview: (id: string) => req<{ prompt: string; editPrompt: string }>("GET", `/api/scenes/${id}/prompt-preview`),
  generate: (id: string, kind: "image" | "video", opts: { model?: string; count?: number; mode?: "edit" | "generate" } = {}) =>
    req<Take[]>("POST", `/api/scenes/${id}/generate`, { kind, ...opts }),
  keyframeToRef: (id: string) => req<{ ref: string }>("POST", `/api/scenes/${id}/keyframe-to-ref`),
  crop: (id: string, crop: Crop) => req<Take>("POST", `/api/scenes/${id}/crop`, crop),
  updateTake: (takeId: string, patch: Partial<Take>) => req<Take>("PUT", `/api/takes/${takeId}`, patch),
  deleteTake: (takeId: string) => req("DELETE", `/api/takes/${takeId}`),
  uploadRefs: (files: FileList) => {
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append("files", f);
    return req<ProjectState>("POST", "/api/refs", fd);
  },
  generateAudio: (r: { kind: "sfx" | "music"; prompt: string; duration: number; loop?: boolean; name: string }) =>
    req<{ file: string; estCostUsd: number }>("POST", "/api/audio/generate", r),
  exportCut: (stills: boolean) => req<{ file: string; clips: number }>("POST", "/api/export", { stills }),
};

/** Projektfájl URL-je (refs/…, outputs/…, exports/…) */
export function fileUrl(projectId: string, rel: string) {
  return `/files/${encodeURIComponent(projectId)}/${rel.split("/").map(encodeURIComponent).join("/")}`;
}

export function usd(n: number) {
  return `$${n.toFixed(2)}`;
}
