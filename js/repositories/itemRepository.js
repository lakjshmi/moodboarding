import db from '../db.js';
import { BaseRepository } from './baseRepository.js';

class ItemRepository extends BaseRepository {
  constructor() {
    super(db.items);
  }

  getByBoard(boardId) {
    return this.table.where('boardId').equals(boardId).toArray();
  }

  /** Batch insert, used when several images are added from the gallery at once. */
  async createMany(itemsData) {
    const records = itemsData.map((data) => this.buildRecord(data));
    await this.table.bulkAdd(records);
    return records;
  }
}

export const itemRepository = new ItemRepository();
