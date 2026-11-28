import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'
import { log } from '../utils/log'

const connectionString = process.env.DATABASE_URL
if (!connectionString) {
  throw new Error('DATABASE_URL is not set')
}

const client = postgres(connectionString)

export const db = drizzle(client, {
  schema,
  // Statement only: the params of a links insert are the pasted content and its
  // encryption salt/iv, which do not belong in a log.
  logger: {
    logQuery: (query, params) => log('debug', 'shortky:sql', query, { paramCount: params.length })
  }
})
