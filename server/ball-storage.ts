import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createBeachBalls } from '../src/ball-physics.ts'
import { ballRadius } from '../src/beach-balls.ts'
import { limitToIsland, islandSurface } from '../src/island.ts'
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
    // A changed coastline can strand an old save beyond swimming range or under the sand.
    const [x, z] = limitToIsland(row.x, row.z)
    const floor = islandSurface(x, z)
    balls[row.id] = {
      position: [x, Math.max(floor, row.y), z],
      velocity: [row.vx, row.vy, row.vz],
      // Wake balls saved in midair or inside the new rock so physics separates them.
      active: !!row.active || Math.abs(row.y - floor - ballRadius) > .01 || x !== row.x || z !== row.z || nearProp(rock, x, z, ballRadius),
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
