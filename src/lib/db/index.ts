import fs from 'node:fs'
import path from 'node:path'

/** Runs one SQL statement inside the current transaction and returns its rows. */
export type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>

interface Driver {
  kind: 'pglite' | 'postgres'
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>
  exec(sql: string): Promise<void>
}

export const isDemoMode = () =>
  !(process.env.DATABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)

export const demoDataDir = () => process.env.TB_DATA_DIR || path.join(process.cwd(), '.demo-data')
const migrationsDir = () => path.join(process.cwd(), 'supabase', 'migrations')

const g = globalThis as unknown as { __tbDriver?: Promise<Driver> }

export async function createPgliteDriver(dataDir?: string): Promise<Driver> {
  const { PGlite } = await import('@electric-sql/pglite')
  // dates stay 'YYYY-MM-DD' strings; bigint and numeric become numbers (same as the pg driver below)
  const parsers = { 1082: (v: string) => v, 20: (v: string) => Number(v), 1700: (v: string) => Number(v) }
  const db = new PGlite(dataDir)
  await db.waitReady
  return {
    kind: 'pglite',
    exec: async (sql) => { await db.exec(sql) },
    tx: (fn) => db.transaction(async (t) => fn(async (sql, params) => (await t.query(sql, params as any[], { parsers })).rows as any[])) as Promise<any>,
  }
}

async function createPostgresDriver(): Promise<Driver> {
  const pg = await import('pg')
  pg.types.setTypeParser(1082, (v: string) => v)
  pg.types.setTypeParser(20, (v: string) => Number(v))
  pg.types.setTypeParser(1700, (v: string) => Number(v))
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
  return {
    kind: 'postgres',
    exec: async (sql) => { await pool.query(sql) },
    tx: async (fn) => {
      const client = await pool.connect()
      try {
        await client.query('begin')
        const out = await fn(async (sql, params) => (await client.query(sql, params as any[])).rows)
        await client.query('commit')
        return out
      } catch (e) {
        await client.query('rollback').catch(() => {})
        throw e
      } finally { client.release() }
    },
  }
}

/** Applies the demo auth shim and every migration. Used by demo mode and by the test suite. */
export async function applyMigrations(driver: Driver) {
  await driver.exec(fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'db', 'demo-shim.sql'), 'utf8'))
  for (const f of fs.readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql')).sort()) {
    await driver.exec(fs.readFileSync(path.join(migrationsDir(), f), 'utf8'))
  }
}

async function boot(): Promise<Driver> {
  if (!isDemoMode()) return createPostgresDriver()
  fs.mkdirSync(demoDataDir(), { recursive: true })
  const driver = await createPgliteDriver(path.join(demoDataDir(), 'pg'))
  const [{ exists }] = await driver.tx((q) => q<{ exists: boolean }>(`select to_regclass('public.trips') is not null as exists`))
  if (!exists) {
    await applyMigrations(driver)
    const { seedSampleTrip } = await import('@/lib/demo/seed')
    await driver.tx((q) => seedSampleTrip(q))
  }
  return driver
}

export function getDriver(): Promise<Driver> {
  if (!g.__tbDriver) g.__tbDriver = boot()
  return g.__tbDriver
}
export function setDriverForTests(d: Driver) { g.__tbDriver = Promise.resolve(d) }

/**
 * Runs `fn` as the signed-in user: Postgres role "authenticated" with the user's id in the JWT
 * claims, so every Row Level Security policy and guard trigger applies to every statement.
 */
export async function asUser<T>(userId: string, fn: (q: Q) => Promise<T>): Promise<T> {
  const d = await getDriver()
  return d.tx(async (q) => {
    await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })])
    await q(`set local role authenticated`)
    return fn(q)
  })
}

/** Privileged access. Only for: demo sign-in/user creation, seeding and the public invitation preview. */
export async function asSystem<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const d = await getDriver()
  return d.tx(fn)
}

export function friendlyDbError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/row-level security|permission denied/i.test(msg)) return 'You do not have permission to do that.'
  if (/media_dedupe/.test(msg)) return 'That file is already in this trip’s library (duplicate detected).'
  if (/duplicate key/.test(msg)) return 'That already exists.'
  if (/violates check constraint/.test(msg)) return 'One of the values is out of range.'
  return msg
}
