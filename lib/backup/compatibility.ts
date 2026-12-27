import journal from '../../db/migrations/meta/_journal.json'

type MigrationReader = {
    getAllAsync: <T>(sql: string) => Promise<T[]>
}

const knownMigrations = new Set(journal.entries.map((entry) => entry.when))

/**
 * Drizzle only compares the newest applied timestamp, so a database from a diverged
 * ChatterUI (upstream 0.10+) would skip our migrations and break. Every migration
 * recorded in the incoming database must be one of ours. Pre-fork databases pass.
 */
export const checkDatabaseCompatibility = async (database: MigrationReader) => {
    let rows: { created_at: number | string }[]
    try {
        rows = await database.getAllAsync<{ created_at: number | string }>(
            'SELECT created_at FROM __drizzle_migrations'
        )
    } catch {
        return { ok: false as const, reason: 'Not a ChatterUI database (no migration history)' }
    }
    const unknown = rows.filter((row) => !knownMigrations.has(Number(row.created_at)))
    if (unknown.length > 0)
        return {
            ok: false as const,
            reason: `This database is from a different ChatterUI version (${unknown.length} unknown migration${unknown.length === 1 ? '' : 's'}). Official ChatterUI 0.10+ databases cannot be imported into this build.`,
        }
    return { ok: true as const }
}
