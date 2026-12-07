/**
 * Saving files with an honest result:
 *  - 'confirmed'   : written through the File System Access API (the browser
 *                    reported a successful write and close).
 *  - 'unconfirmed' : a classic download was triggered; the browser gives no
 *                    way to know whether the file really reached the disk.
 *  - 'cancelled'   : the user closed the save dialog.
 */
export type FileSaveResult = 'confirmed' | 'unconfirmed' | 'cancelled';

type SaveFilePicker = (options: {
  suggestedName?: string;
  types?: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<{
  createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
}>;

export function supportsConfirmedSave(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';
}

export function triggerAnchorDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function saveFileWithConfirmation(
  blob: Blob,
  filename: string,
  accept: { description: string; mime: string; extensions: string[] }
): Promise<FileSaveResult> {
  if (supportsConfirmedSave()) {
    const picker = (window as unknown as { showSaveFilePicker: SaveFilePicker }).showSaveFilePicker;
    try {
      const handle = await picker({
        suggestedName: filename,
        types: [{ description: accept.description, accept: { [accept.mime]: accept.extensions } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return 'confirmed';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'cancelled';
      // Picker blocked (iframe, permissions…): fall back to a normal download.
    }
  }
  triggerAnchorDownload(blob, filename);
  return 'unconfirmed';
}

export function jsonBlob(data: unknown): Blob {
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
}
