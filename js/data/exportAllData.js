import db from '../db.js';

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * Dumps every IndexedDB table into one JSON-serialisable object.
 * Image blobs become data URLs so the export is portable.
 */
export async function exportAllData() {
  const tables = {};

  for (const table of db.tables) {
    const rows = await table.toArray();
    tables[table.name] = await Promise.all(
      rows.map(async (row) => {
        if (row.blob instanceof Blob) {
          const { blob, ...rest } = row;
          return { ...rest, blobDataUrl: await blobToDataUrl(blob) };
        }
        return row;
      })
    );
  }

  return {
    app: 'moodboard',
    schemaVersion: db.verno,
    exportedAt: new Date().toISOString(),
    tables,
  };
}
