import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createBeachBalls } from '../src/ball-physics.ts'
import { ballRadius } from '../src/beach-balls.ts'
import { islandSurface } from '../src/island.ts'
import { rock } from '../src/rock.ts'
import { nearProp } from '../src/yard-obstacles.ts'
import { cacheDirectory } from './local-paths.ts'

type SavedBall = {
  id: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  active: number
  wave: number | null
}

export function openBallStorage() {
  mkdirSync(cacheDirectory, { recursive: true })
  const db = new Database(join(cacheDirectory, 'beach-balls.sqlite'))
  db.exec(`CREATE TABLE IF NOT EXISTS balls (
    id INTEGER PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
    vx REAL NOT NULL, vy REAL NOT NULL, vz REAL NOT NULL, active INTEGER NOT NULL, wave REAL
  )`)
  const balls = createBeachBalls()
  for (const row of db.query<SavedBall, []>('SELECT * FROM balls').all()) {
    if (!balls[row.id]) continue
    balls[row.id] = {
      position: [row.x, row.y, row.z],
      velocity: [row.vx, row.vy, row.vz],
      // Wake balls saved in midair or inside the new rock so physics separates them.
      active: !!row.active || row.y > islandSurface(row.x, row.z) + ballRadius + .01 || nearProp(rock, row.x, row.z, ballRadius),
      wave: row.wave ?? undefined
    }
  }
  const write = db.query('INSERT OR REPLACE INTO balls (id,x,y,z,vx,vy,vz,active,wave) VALUES (?,?,?,?,?,?,?,?,?)')
  const save = db.transaction(() => {
    balls.forEach(({ position, velocity, active, wave }, id) => {
      write.run(id, ...position, ...velocity, Number(active), wave ?? null)
    })
  })
  return { balls, save }
}
