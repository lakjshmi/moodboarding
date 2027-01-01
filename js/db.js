// Dexie is loaded as a global from the script tag in index.html.
// Only indexed fields are listed. isSynced is a boolean, and IndexedDB cannot index booleans,
// so it is filtered in queries instead.
export const db = new Dexie('moodboard-db');

db.version(1).stores({
  boards: 'id, userId, updatedAt',
  items: 'id, boardId, userId, updatedAt',
});

export default db;
