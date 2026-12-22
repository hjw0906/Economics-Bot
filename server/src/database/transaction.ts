import mongoose, { type ClientSession } from 'mongoose';

/**
 * Runs fn inside a MongoDB multi-document transaction.
 * Requires a replica set (MongoDB Atlas or a local replica set).
 * On any error the whole transaction is rolled back.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    let hasResult = false;
    await session.withTransaction(
      async () => {
        result = await fn(session);
        hasResult = true;
      },
      {
        readPreference: 'primary',
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
      },
    );
    if (!hasResult) throw new Error('Transaction finished without a result');
    return result as T;
  } finally {
    await session.endSession();
  }
}
