import mongoose from 'mongoose';
import { logger, errorMeta } from '../utils/logger';

let stopping = false;
let reconnectTimer: NodeJS.Timeout | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function setStopping(value: boolean) {
  stopping = value;
  if (value && reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

/**
 * Connects to MongoDB. The driver reconnects automatically after a drop.
 * If the first connection fails (e.g. network down at boot), we retry with backoff.
 */
export async function connectDatabase(uri: string): Promise<void> {
  mongoose.set('strictQuery', true);
  mongoose.set('bufferCommands', true);

  mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected; driver will try to reconnect');
  });
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (err) => logger.error('MongoDB connection error', errorMeta(err)));

  const options: mongoose.ConnectOptions = {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 20000,
    socketTimeoutMS: 45000,
    maxPoolSize: 10,
    minPoolSize: 0,
    retryWrites: true,
    autoIndex: true,
    heartbeatFrequencyMS: 10000,
  };

  let attempt = 0;
  // First connection: retry until it succeeds or the process is stopping.
  while (!stopping) {
    attempt += 1;
    try {
      await mongoose.connect(uri, options);
      return;
    } catch (err) {
      const delay = Math.min(30000, 2000 * attempt);
      logger.error(`MongoDB initial connection failed (attempt ${attempt}). Retrying in ${delay}ms`, errorMeta(err));
      await sleep(delay);
    }
  }
  throw new Error('Database connection aborted (shutting down)');
}

export async function disconnectDatabase(): Promise<void> {
  setStopping(true);
  try {
    await mongoose.disconnect();
    logger.info('MongoDB connection closed');
  } catch (err) {
    logger.error('Error while closing MongoDB connection', errorMeta(err));
  }
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
