import { drizzle } from 'drizzle-orm/expo-sqlite'
import { drizzle as drizzleAsync } from 'drizzle-orm/sqlite-proxy'
import { openDatabaseSync, bundledExtensions } from 'expo-sqlite'

import * as schema from './schema'

//deleteDatabaseAsync('db.db')
export const sqliteDB = openDatabaseSync('db.db', { enableChangeListener: true })
const extension = bundledExtensions['sqlite-vec']
if (extension) sqliteDB.loadExtensionAsync(extension?.libPath, extension?.entryPoint)
export const db = drizzle(sqliteDB, { schema })

// Drizzle's Expo driver runs every query synchronously on the JS thread, even when awaited.
// Reads that can be large go through this async driver instead so the UI keeps rendering.
// Same connection and schema, so result shapes match `db`. Keep writes on `db`.
export const readDb = drizzleAsync(
    async (query, params, method) => {
        const statement = await sqliteDB.prepareAsync(query)
        try {
            const result = await statement.executeForRawResultAsync(params)
            if (method === 'get') {
                const row = await result.getFirstAsync()
                return { rows: (row ?? undefined) as unknown as unknown[] }
            }
            return { rows: method === 'run' ? [] : await result.getAllAsync() }
        } finally {
            await statement.finalizeAsync()
        }
    },
    { schema }
)

// Schema changes belong exclusively to db/migrations. Keeping ad-hoc ALTER TABLE
// statements here can race the migrator and leave its journal out of sync.
sqliteDB.execSync('PRAGMA foreign_keys = ON;')
