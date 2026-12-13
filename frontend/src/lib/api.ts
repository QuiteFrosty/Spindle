// Backend client (spec section 10). The dev server proxies /api to :8000.
import type { Disc, DrivesResponse, Health, Job, ShelfItem, SourceFile } from "./types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(method: string, url: string, body?: unknown, raw = false): Promise<T> {
  const init: RequestInit = { method, headers: {} };
  if (body instanceof FormData || body instanceof Blob) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError(0, "Can't reach the Spindle backend. Is it running? (spindle / uvicorn on port 8000)");
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {
      /* not json */
    }
    throw new ApiError(res.status, msg || `HTTP ${res.status}`);
  }
  if (raw) return res as unknown as T;
  return res.json() as Promise<T>;
}

export const api = {
  health: () => req<Health>("GET", "/api/health"),
  settings: () => req<Record<string, string>>("GET", "/api/settings"),
  saveSettings: (s: Record<string, string | null>) => req<Record<string, string>>("PUT", "/api/settings", s),

  library: (q = "") => req<SourceFile[]>("GET", `/api/library${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  scan: (path: string) => req<Job>("POST", "/api/library/scan", { path }),
  upload: (files: { file: File; path: string }[]) => {
    const fd = new FormData();
    for (const f of files) {
      fd.append("files", f.file, f.file.name);
      fd.append("paths", f.path);
    }
    return req<{ added: SourceFile[]; failed: { name: string; error: string }[] }>("POST", "/api/library/upload", fd);
  },
  editSource: (id: string, patch: Partial<Pick<SourceFile, "title" | "artist" | "album" | "year" | "genre">>) =>
    req<SourceFile>("PATCH", `/api/library/${id}`, patch),
  deleteSource: (id: string) => req<{ ok: boolean }>("DELETE", `/api/library/${id}`),
  peaks: (id: string, n = 1600) => req<{ durationMs: number; peaks: number[] }>("GET", `/api/library/${id}/peaks?n=${n}`),
  audioUrl: (id: string) => `/api/library/${id}/audio`,

  discs: () => req<Disc[]>("GET", "/api/discs"),
  createDisc: (d: Partial<Disc> = {}) => req<Disc>("POST", "/api/discs", d),
  disc: (id: string) => req<Disc>("GET", `/api/discs/${id}`),
  patchDisc: (id: string, patch: Partial<Disc>) => req<Disc>("PATCH", `/api/discs/${id}`, patch),
  deleteDisc: (id: string) => req<{ ok: boolean }>("DELETE", `/api/discs/${id}`),
  duplicateDisc: (id: string) => req<Disc>("POST", `/api/discs/${id}/duplicate`),
  analyze: (id: string) => req<Job>("POST", `/api/discs/${id}/analyze`),
  prepare: (id: string) => req<Job>("POST", `/api/discs/${id}/prepare`),
  prepared: (id: string) => req<{ upToDate: boolean; prepared: Record<string, unknown> | null }>("GET", `/api/discs/${id}/prepared`),
  exportZipUrl: (id: string, mode: string) => `/api/discs/${id}/export.zip?mode=${mode}`,
  exportProjectUrl: (id: string, audio: boolean) => `/api/discs/${id}/export.spindle?audio=${audio}`,
  importProject: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return req<{ discId: string; droppedTracks: number }>("POST", "/api/discs/import", fd);
  },
  uploadThumb: (id: string, png: Blob) => req<{ thumbUrl: string }>("POST", `/api/discs/${id}/thumbnail`, png),
  uploadAsset: (file: File | Blob, name = "image.png") => {
    const fd = new FormData();
    fd.append("file", file, name);
    return req<{ assetId: string; url: string; width: number; height: number }>("POST", "/api/assets", fd);
  },

  drives: () => req<DrivesResponse>("GET", "/api/drives"),
  burn: (id: string, o: { drive: string; speed: number; verify: boolean; eject: boolean; simulate: boolean }) =>
    req<Job>("POST", `/api/discs/${id}/burn`, o),
  job: (id: string) => req<Job>("GET", `/api/jobs/${id}`),
  jobs: () => req<Job[]>("GET", "/api/jobs"),
  cancelJob: (id: string) => req<Job>("POST", `/api/jobs/${id}/cancel`),
  shelf: () => req<ShelfItem[]>("GET", "/api/shelf"),
};

/** Follow a job's live progress (Server-Sent Events). Returns an unsubscribe function. */
export function watchJob(id: string, onUpdate: (j: Job) => void): () => void {
  const es = new EventSource(`/api/jobs/${id}/events`);
  let closed = false;
  es.onmessage = (e) => {
    try {
      onUpdate(JSON.parse(e.data));
    } catch {
      /* ignore */
    }
  };
  es.addEventListener("end", () => {
    closed = true;
    es.close();
  });
  es.onerror = () => {
    if (closed) return;
    // fall back to one poll so the UI still ends in the right state
    es.close();
    api.job(id).then(onUpdate).catch(() => undefined);
  };
  return () => {
    closed = true;
    es.close();
  };
}

export function waitJob(job: Job, onUpdate?: (j: Job) => void): Promise<Job> {
  return new Promise((resolve) => {
    if (["success", "failed", "cancelled"].includes(job.status)) return resolve(job);
    const stop = watchJob(job.id, (j) => {
      onUpdate?.(j);
      if (["success", "failed", "cancelled"].includes(j.status)) {
        stop();
        resolve(j);
      }
    });
  });
}
