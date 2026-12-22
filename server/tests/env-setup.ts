// Sets environment variables before any application module is imported.
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/poke_test?replicaSet=rs0';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync('AdminPass123', 10);
process.env.COOKIE_SECURE = 'false';
process.env.TRUST_PROXY = 'true';
process.env.SESSION_TTL_HOURS = '2';
process.env.DISABLE_WORKERS = 'true';
process.env.LOG_LEVEL = 'error';
process.env.DISCORD_TOKEN = '';
