const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const database = require('../database');
const licenseServer = require('./licenseServer');

const MAX_BATCH = 50;
const SESSION_MS = 24 * 60 * 60 * 1000;
const EVENT_TYPES = Object.freeze(['answer', 'pretest', 'posttest', 'progress']);
const ROLES = Object.freeze(['student', 'teacher']);

class SmartBookError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'SmartBookError';
    this.status = status;
    this.code = code;
  }
}

function fail(status, code, message) {
  throw new SmartBookError(status, code, message);
}

function cleanId(value, name) {
  const text = String(value || '').trim();
  if (!/^[a-zA-Z0-9:_-]{1,128}$/.test(text)) {
    fail(400, `INVALID_${name.toUpperCase()}`, `Invalid ${name}.`);
  }
  return text;
}

function sessionSecret() {
  const secret = process.env.SMARTBOOK_SESSION_SECRET || '';
  if (Buffer.byteLength(secret) < 32) {
    fail(503, 'NOT_CONFIGURED', 'Set SMARTBOOK_SESSION_SECRET to at least 32 bytes.');
  }
  return secret;
}

function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function pinMatches(pin, stored) {
  const [salt, expected] = String(stored || '').split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(pin, salt, 64);
  const wanted = Buffer.from(expected, 'hex');
  if (actual.length !== wanted.length) return false;
  return crypto.timingSafeEqual(actual, wanted);
}

function lessonVersion(lessonJson) {
  return crypto.createHash('sha256').update(lessonJson).digest('hex');
}

function readPin(body) {
  const pin = body.pin != null ? body.pin : body.password;
  if (typeof pin !== 'string' || pin.length < 4 || pin.length > 256) {
    fail(400, 'INVALID_PIN', 'PIN must be 4 to 256 characters.');
  }
  return pin;
}

async function requireActiveLicence(schoolId, userId) {
  try {
    await licenseServer.validate(
      { tenant_id: schoolId, user_id: userId, action: 'check' },
      { admin: true, deviceId: null }
    );
  } catch (error) {
    fail(error.status || 403, error.code || 'LICENSE_DENIED', error.message);
  }
}

async function enroll(body, isAdmin) {
  if (!isAdmin) fail(403, 'ADMIN_REQUIRED', 'Admin credential required.');
  const schoolId = cleanId(body.school_id || body.tenant_id, 'school_id');
  const userId = cleanId(body.user_id || body.student_id, 'user_id');
  const role = String(body.role || 'student').toLowerCase();
  if (!ROLES.includes(role)) fail(400, 'INVALID_ROLE', 'Role must be student or teacher.');
  const pin = readPin(body);
  const roleRow = await database.getRoleByCode(role);
  if (!roleRow) fail(500, 'ROLE_MISSING', 'School role is not available.');

  try {
    await licenseServer.validate(
      { tenant_id: schoolId, user_id: userId, action: 'activate' },
      { admin: true, deviceId: null }
    );
  } catch (error) {
    fail(error.status || 403, error.code || 'LICENSE_DENIED', error.message);
  }

  const existing = await database.getUser(userId);
  if (!existing) {
    await database.createUser({
      user_id: userId,
      email: `${userId}.${schoolId}@smartbook.local`.toLowerCase(),
      first_name: userId,
      last_name: role,
      role_id: roleRow.id,
      active: 1
    });
  } else {
    await database.runSql(
      'UPDATE users SET role_id = ?, active = 1 WHERE user_id = ?',
      [roleRow.id, userId]
    );
  }
  await database.runSql(
    'UPDATE users SET pin_hash = ? WHERE user_id = ?',
    [hashPin(pin), userId]
  );
  return { school_id: schoolId, user_id: userId, role };
}

async function login(body) {
  const schoolId = cleanId(body.school_id || body.tenant_id, 'school_id');
  const userId = cleanId(body.user_id || body.student_id, 'user_id');
  const deviceId = cleanId(body.device_id, 'device_id');
  const pin = readPin(body);
  const user = await database.getUser(userId);
  const role = String(user?.role_code || '').toLowerCase();
  if (!user || !user.active || !ROLES.includes(role) || !pinMatches(pin, user.pin_hash)) {
    fail(401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
  }
  const seat = await database.getCampusSeat(schoolId, userId);
  if (!seat) fail(403, 'SEAT_REQUIRED', 'This account is not on that school licence.');
  await requireActiveLicence(schoolId, userId);

  const sessionId = crypto.randomUUID();
  const expiresAt = Date.now() + SESSION_MS;
  await database.runSql('BEGIN IMMEDIATE');
  try {
    await database.runSql(
      'UPDATE smartbook_sessions SET revoked = 1 WHERE tenant_id = ? AND user_id = ?',
      [schoolId, userId]
    );
    await database.runSql(
      `INSERT INTO smartbook_sessions (
         session_id, tenant_id, user_id, role, device_id, expires_at, revoked
       ) VALUES (?, ?, ?, ?, ?, ?, 0)`,
      [sessionId, schoolId, userId, role, deviceId, expiresAt]
    );
    await database.runSql('COMMIT');
  } catch (error) {
    await database.runSql('ROLLBACK');
    throw error;
  }
  const token = jwt.sign(
    { sid: sessionId, school_id: schoolId, user_id: userId, role, device_id: deviceId },
    sessionSecret(),
    { algorithm: 'HS256', expiresIn: '24h', issuer: 'neocampus-smartbook' }
  );
  return {
    token,
    expires_at: new Date(expiresAt).toISOString(),
    school_id: schoolId,
    user_id: userId,
    role,
    device_id: deviceId
  };
}

async function verify(token) {
  let claims;
  try {
    claims = jwt.verify(token, sessionSecret(), {
      algorithms: ['HS256'],
      issuer: 'neocampus-smartbook'
    });
  } catch (error) {
    fail(401, 'INVALID_SESSION', 'Invalid or expired session.');
  }
  const row = await database.getSql(
    'SELECT * FROM smartbook_sessions WHERE session_id = ?',
    [claims.sid]
  );
  if (!row || row.revoked || row.expires_at <= Date.now()) {
    fail(401, 'SESSION_REVOKED', 'Session expired or revoked.');
  }
  if (row.tenant_id !== claims.school_id || row.user_id !== claims.user_id || row.device_id !== claims.device_id) {
    fail(401, 'INVALID_SESSION', 'Invalid session.');
  }
  await requireActiveLicence(row.tenant_id, row.user_id);
  return row;
}

function canonical(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    fail(400, 'INVALID_EVENT', 'Event object required.');
  }
  const eventId = cleanId(event.event_id, 'event_id');
  const lessonId = cleanId(event.lesson_id, 'lesson_id');
  if (!EVENT_TYPES.includes(event.type)) fail(400, 'INVALID_TYPE', 'Invalid event type.');
  if (!event.payload || typeof event.payload !== 'object' || Array.isArray(event.payload)) {
    fail(400, 'INVALID_PAYLOAD', 'Payload object required.');
  }
  const payloadJson = JSON.stringify(event.payload);
  if (Buffer.byteLength(payloadJson) > 8192) fail(413, 'PAYLOAD_TOO_LARGE', 'Payload exceeds 8 KB.');
  const normalized = { event_id: eventId, lesson_id: lessonId, type: event.type, payload_json: payloadJson };
  return {
    ...normalized,
    lesson_version: event.lesson_version ? String(event.lesson_version) : '',
    fingerprint: crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
  };
}

async function publishedLesson(schoolId, lessonId) {
  const row = await database.getAppLesson(lessonId);
  if (!row || row.tenant_id !== schoolId || row.status !== 'PUBLISHED') {
    fail(403, 'LESSON_FORBIDDEN', 'Lesson is not published for this school.');
  }
  return { row, version: lessonVersion(row.lesson_json) };
}

async function sync(session, events) {
  if (session.role !== 'student') fail(403, 'STUDENT_REQUIRED', 'Student session required.');
  if (!Array.isArray(events) || events.length < 1 || events.length > MAX_BATCH) {
    fail(400, 'INVALID_BATCH', 'Batch must contain 1 to 50 events.');
  }
  const normalized = events.map(canonical);
  const ids = new Set(normalized.map((event) => event.event_id));
  if (ids.size !== normalized.length) fail(400, 'DUPLICATE_IN_BATCH', 'Duplicate event IDs in batch.');

  const results = [];
  await database.runSql('BEGIN IMMEDIATE');
  try {
    for (const event of normalized) {
      const lesson = await publishedLesson(session.tenant_id, event.lesson_id);
      if (event.lesson_version && event.lesson_version !== lesson.version) {
        fail(409, 'LESSON_VERSION_MISMATCH', 'Lesson version does not match the published package.');
      }
      const previous = await database.getSql(
        `SELECT fingerprint FROM smartbook_events
         WHERE tenant_id = ? AND user_id = ? AND event_id = ?`,
        [session.tenant_id, session.user_id, event.event_id]
      );
      if (previous) {
        results.push({
          event_id: event.event_id,
          status: previous.fingerprint === event.fingerprint ? 'ALREADY_STORED' : 'CONFLICT',
          server_time: new Date().toISOString()
        });
        continue;
      }
      const serverTime = new Date().toISOString();
      await database.runSql(
        `INSERT INTO smartbook_events (
           tenant_id, user_id, event_id, lesson_id, lesson_version, type,
           payload_json, fingerprint, server_time
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          session.tenant_id, session.user_id, event.event_id, event.lesson_id,
          lesson.version, event.type, event.payload_json, event.fingerprint, serverTime
        ]
      );
      results.push({ event_id: event.event_id, status: 'STORED', server_time: serverTime });
    }
    await database.runSql('COMMIT');
  } catch (error) {
    await database.runSql('ROLLBACK');
    throw error;
  }
  return { results, stored: results.filter((item) => item.status === 'STORED').length };
}

function presentEvent(row) {
  return {
    event_id: row.event_id,
    user_id: row.user_id,
    lesson_id: row.lesson_id,
    lesson_version: row.lesson_version,
    type: row.type,
    payload: JSON.parse(row.payload_json),
    server_time: row.server_time
  };
}

async function progress(session) {
  const rows = await database.allSql(
    `SELECT * FROM smartbook_events
     WHERE tenant_id = ? AND user_id = ?
     ORDER BY server_time ASC, rowid ASC`,
    [session.tenant_id, session.user_id]
  );
  return {
    school_id: session.tenant_id,
    user_id: session.user_id,
    events: rows.map(presentEvent)
  };
}

async function teacherResults(session) {
  if (session.role !== 'teacher') fail(403, 'TEACHER_REQUIRED', 'Teacher session required.');
  const rows = await database.allSql(
    `SELECT * FROM smartbook_events
     WHERE tenant_id = ?
     ORDER BY server_time ASC, rowid ASC
     LIMIT 1000`,
    [session.tenant_id]
  );
  return { school_id: session.tenant_id, events: rows.map(presentEvent) };
}

async function listLessons(session) {
  const rows = await database.allSql(
    `SELECT * FROM app_lessons
     WHERE tenant_id = ? AND status = 'PUBLISHED'
     ORDER BY updated_at ASC`,
    [session.tenant_id]
  );
  return {
    school_id: session.tenant_id,
    lessons: rows.map((row) => ({
      lesson_id: row.lesson_id,
      lesson_ref: row.lesson_id,
      version: lessonVersion(row.lesson_json),
      updated_at: row.updated_at
    }))
  };
}

async function readLesson(session, lessonId) {
  const lesson = await publishedLesson(session.tenant_id, cleanId(lessonId, 'lesson_id'));
  return {
    lesson_id: lesson.row.lesson_id,
    lesson_ref: lesson.row.lesson_id,
    school_id: lesson.row.tenant_id,
    version: lesson.version,
    updated_at: lesson.row.updated_at,
    lesson: JSON.parse(lesson.row.lesson_json)
  };
}

module.exports = {
  enroll,
  login,
  verify,
  sync,
  progress,
  teacherResults,
  listLessons,
  readLesson,
  canonical,
  SmartBookError
};
