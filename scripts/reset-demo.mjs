// Deletes the local demo database and uploaded files. The sample trip is re-created on next start.
import fs from 'node:fs'
import path from 'node:path'
const dir = process.env.TB_DATA_DIR || path.join(process.cwd(), '.demo-data')
fs.rmSync(dir, { recursive: true, force: true })
console.log(`Removed ${dir}. Start the app again to get a fresh sample trip.`)
