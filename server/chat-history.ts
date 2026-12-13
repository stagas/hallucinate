import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chatHistoryMax, type ChatMessage } from '../src/chat-protocol.ts'
import { cacheDirectory } from './local-paths.ts'

let database: Database | undefined

function chatDatabase() {
  if (database) return database
  const directory = join(cacheDirectory, 'chat')
  mkdirSync(directory, { recursive: true })
  const db = new Database(join(directory, 'history.sqlite'))
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        sequence INTEGER PRIMARY KEY,
        world TEXT NOT NULL,
        id INTEGER NOT NULL,
        nickname TEXT NOT NULL,
        text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS messages_by_world ON messages (world, sequence);
    `)
  } catch (error) {
    db.close()
    throw error
  }
  return database = db
}

export function chatHistory(world: string) {
  return chatDatabase().query<ChatMessage, [string, number]>(`
    SELECT id, nickname, text FROM messages WHERE world = ? ORDER BY sequence DESC LIMIT ?
  `).all(world, chatHistoryMax).reverse()
}

export function saveChatMessage(world: string, { id, nickname, text }: ChatMessage) {
  const db = chatDatabase()
  db.transaction(() => {
    db.query('INSERT INTO messages (world, id, nickname, text) VALUES (?, ?, ?, ?)').run(world, id, nickname, text)
    db.query(`
      DELETE FROM messages WHERE world = ? AND sequence <= (
        SELECT sequence FROM messages WHERE world = ? ORDER BY sequence DESC LIMIT 1 OFFSET ?
      )
    `).run(world, world, chatHistoryMax)
  })()
}
