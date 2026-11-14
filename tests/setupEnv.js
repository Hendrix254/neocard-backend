/**
 * Jest setupFiles — runs before any test module is loaded.
 * Forces an isolated SQLite file so tests cannot open the live DB.
 */
process.env.NODE_ENV = 'test';
process.env.DB_PATH = process.env.DB_PATH || './database/test_neocard.db';
process.env.AI_MODE = 'mock';
process.env.SMARTBOOK_SESSION_SECRET = process.env.SMARTBOOK_SESSION_SECRET
  || 'smartbook-test-session-secret-32b';
