
/**
 * Jest setupFiles — runs before any test module is loaded.
 * Loads local environment variables while keeping tests isolated.
 */

require('dotenv').config();

process.env.NODE_ENV = 'test';
process.env.DB_PATH = './database/test_neocard.db';
process.env.AI_MODE = 'mock';

process.env.SMARTBOOK_SESSION_SECRET =
  process.env.SMARTBOOK_SESSION_SECRET ||
  'smartbook-test-session-secret-32b';
