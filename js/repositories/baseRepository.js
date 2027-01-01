import { uuid } from "../utils.js";
export const LOCAL_USER_ID = "local-user";

/**
 * Shared async CRUD for every entity. UI code talks to repositories only,
 * so swapping this for a remote API later does not touch components.
 */
export class BaseRepository {
  constructor(table) {
    this.table = table;
  }

  /** Builds a full record with cloud-ready metadata. */
  buildRecord(data) {
    const now = new Date().toISOString();
    return {
      userId: LOCAL_USER_ID,
      ...data,

      id: uuid(),
      isSynced: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  async getAll() {
    return this.table.toArray();
  }

  async getById(id) {
    return (await this.table.get(id)) ?? null;
  }

  async create(data) {
    const record = this.buildRecord(data);
    await this.table.add(record);
    return record;
  }

  async update(id, changes) {
    // id and createdAt are immutable
    const { id: _id, createdAt: _createdAt, ...safe } = changes;
    await this.table.update(id, {
      ...safe,
      updatedAt: new Date().toISOString(),
      isSynced: false, // changed locally, so it needs pushing
    });
    return this.getById(id);
  }

  async delete(id) {
    await this.table.delete(id);
  }
}
