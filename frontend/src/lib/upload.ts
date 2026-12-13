// Collect dropped files and folders (spec 5.1: "Drag and drop files or folders").
const AUDIO = /\.(flac|mp3|m4a|mp4|aac|wav|wave|ogg|oga|opus|aif|aiff|aifc)$/i;

export interface PickedFile {
  file: File;
  path: string;
}

type Entry = FileSystemEntry & { isFile: boolean; isDirectory: boolean; fullPath: string };

function readEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  return new Promise((resolve) => {
    const all: FileSystemEntry[] = [];
    const next = () =>
      reader.readEntries(
        (batch) => {
          if (!batch.length) return resolve(all);
          all.push(...batch);
          next();
        },
        () => resolve(all),
      );
    next();
  });
}

async function walk(entry: Entry, out: PickedFile[]) {
  if (entry.isFile) {
    const file: File = await new Promise((res, rej) => (entry as unknown as FileSystemFileEntry).file(res, rej));
    if (AUDIO.test(file.name)) out.push({ file, path: entry.fullPath.replace(/^\//, "") });
  } else if (entry.isDirectory) {
    for (const child of await readEntries(entry as unknown as FileSystemDirectoryEntry)) await walk(child as Entry, out);
  }
}

export async function filesFromDrop(dt: DataTransfer): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  const entries = Array.from(dt.items)
    .map((it) => (it.kind === "file" ? (it.webkitGetAsEntry?.() as Entry | null) : null))
    .filter(Boolean) as Entry[];
  if (entries.length) {
    for (const e of entries) await walk(e, out);
    return out;
  }
  return Array.from(dt.files)
    .filter((f) => AUDIO.test(f.name))
    .map((file) => ({ file, path: file.name }));
}

export function filesFromInput(list: FileList | null): PickedFile[] {
  return Array.from(list ?? [])
    .filter((f) => AUDIO.test(f.name))
    .map((file) => ({ file, path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name }));
}

export function isFileDrag(e: DragEvent | React.DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}
