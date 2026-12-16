import app from './app.js';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';

async function startServer() {
  try {
    await connectDB();
    app.listen(env.port, () => {
      console.log(`CareSync server running on http://localhost:${env.port}`);
    });
  } catch (error) {
    console.error('Failed to start CareSync server:', error.message);
    process.exit(1);
  }
}

startServer();
