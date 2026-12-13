import { resolve } from 'node:path'
export const cacheDirectory = resolve(process.env.PARTY_STORAGE || 'storage')
