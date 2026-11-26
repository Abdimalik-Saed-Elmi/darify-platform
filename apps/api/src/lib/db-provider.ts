/*
 * WHICH DATABASE THIS PROCESS IS ON, read ONCE, in ONE place.
 *
 * lib/prisma.ts constructs its client from this constant, and utils/mongo-filters.ts chooses its
 * filter arm from the same constant, so the client and the filters cannot be given different
 * answers. They could before: prisma.ts read SUKAAN_DB once at module load and the helper re-read
 * it on every call, and the dangerous direction was silent - a MongoDB client handed the
 * PostgreSQL arm `{ f: null }` drops every never-written document with no error.
 *
 * The expression is the one that stood at lib/prisma.ts:21, unchanged.
 */
export const usePostgres = (process.env.SUKAAN_DB || '').toLowerCase() === 'postgres';
