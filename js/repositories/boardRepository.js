import db from '../db.js';
import { BaseRepository } from './baseRepository.js';

class BoardRepository extends BaseRepository {
  constructor() {
    super(db.boards);
  }

  /** Deleting a board removes its images in the same transaction. */
  async delete(id) {
    await db.transaction('rw', db.boards, db.items, async () => {
      await db.items.where('boardId').equals(id).delete();
      await db.boards.delete(id);
    });
  }
}

export const boardRepository = new BoardRepository();
