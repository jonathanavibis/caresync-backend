import mongoose from 'mongoose';
import { env } from './env.js';

const globalForMongoose = globalThis;

if (!globalForMongoose.__caresyncMongooseCache) {
  globalForMongoose.__caresyncMongooseCache = {
    conn: null,
    promise: null,
  };
}

const cache = globalForMongoose.__caresyncMongooseCache;

/**
 * Establishes and caches a MongoDB Atlas connection across serverless invocations.
 */
export async function connectDB() {
  if (cache.conn && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  if (!env.mongoUri) {
    throw new Error('MONGODB_URI is not defined in environment variables.');
  }

  if (!cache.promise) {
    const opts = {
      dbName: env.mongoDbName,
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
      family: 4,
    };

    cache.promise = mongoose
      .connect(env.mongoUri, opts)
      .then((mongooseInstance) => mongooseInstance)
      .catch((err) => {
        cache.promise = null;
        throw err;
      });
  }

  cache.conn = await cache.promise;
  return cache.conn;
}
