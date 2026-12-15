// Applies the pending migrations. It replaces `drizzle-kit migrate`, which hides the database's error
// message when a migration fails.
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('DATABASE_URL is not set.')
  process.exit(1)
}

const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} })
try {
  await migrate(drizzle(sql), { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname })
  console.log('Migrations applied.')
} catch (error) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error
  console.error('Migration failed:', cause instanceof Error ? cause.message : cause)
  process.exitCode = 1
} finally {
  await sql.end()
}
