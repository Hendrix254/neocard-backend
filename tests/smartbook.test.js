const request = require('supertest');
const app = require('./app');
const db = require('../database');

const ADMIN_KEY = 'neocard_admin_demo_key_2024';

describe('SmartBook Offline on the existing school licence', () => {
  const stamp = Date.now();
  const schoolA = `SCHOOL-SB-A-${stamp}`;
  const schoolB = `SCHOOL-SB-B-${stamp}`;
  const expiredSchool = `SCHOOL-SB-X-${stamp}`;
  const studentA = `sb-student-a-${stamp}`;
  const teacherA = `sb-teacher-a-${stamp}`;
  const studentB = `sb-student-b-${stamp}`;
  const lessonId = `les_sb_${stamp}`;
  let studentToken;
  let teacherToken;
  let version;

  beforeAll(async () => {
    await db.connect();
    const now = new Date().toISOString();
    for (const tenantId of [schoolA, schoolB]) {
      await db.saveCampusLicense({
        tenant_id: tenantId,
        school_name: tenantId,
        license_status: 'ACTIVE',
        seat_limit: 10,
        storage_quota_gb: 20,
        storage_used_gb: 0,
        expires_at: '2027-12-31T00:00:00.000Z',
        renewed_at: null,
        suspended_at: null,
        created_at: now,
        updated_at: now
      });
    }
    await db.saveCampusLicense({
      tenant_id: expiredSchool,
      school_name: expiredSchool,
      license_status: 'ACTIVE',
      seat_limit: 10,
      storage_quota_gb: 20,
      storage_used_gb: 0,
      expires_at: '2020-01-01T00:00:00.000Z',
      renewed_at: null,
      suspended_at: null,
      created_at: now,
      updated_at: now
    });
    await db.insertAppLesson({
      lesson_id: lessonId,
      tenant_id: schoolA,
      user_id: teacherA,
      role: 'teacher',
      status: 'PUBLISHED',
      lesson_json: JSON.stringify({ grade: '6', subject: 'Mathematics', topic: 'Fractions' }),
      source: 'app_builder',
      created_at: now,
      updated_at: now
    });
  });

  afterAll(async () => {
    await db.runSql("DELETE FROM smartbook_events WHERE tenant_id LIKE 'SCHOOL-SB-%'");
    await db.runSql("DELETE FROM smartbook_sessions WHERE tenant_id LIKE 'SCHOOL-SB-%'");
    await db.runSql("DELETE FROM app_lessons WHERE lesson_id LIKE 'les_sb_%'");
    await db.runSql("DELETE FROM campus_license_seats WHERE tenant_id LIKE 'SCHOOL-SB-%'");
    await db.runSql("DELETE FROM campus_licenses WHERE tenant_id LIKE 'SCHOOL-SB-%'");
    await db.runSql("DELETE FROM users WHERE user_id LIKE 'sb-%'");
    await db.close();
  });

  test('an expired school licence is refused', async () => {
    const response = await request(app)
      .post('/v1/smartbook/admin/enroll')
      .set('x-api-key', ADMIN_KEY)
      .send({
        school_id: expiredSchool,
        user_id: `sb-expired-${stamp}`,
        role: 'student',
        pin: '2468'
      });
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('LICENSE_EXPIRED');
  });

  test('a student signs in, downloads the published lesson, and syncs once', async () => {
    const enrolled = await request(app)
      .post('/v1/smartbook/admin/enroll')
      .set('x-api-key', ADMIN_KEY)
      .send({ school_id: schoolA, user_id: studentA, role: 'student', pin: '2468' });
    expect(enrolled.status).toBe(201);

    await request(app)
      .post('/v1/smartbook/admin/enroll')
      .set('x-api-key', ADMIN_KEY)
      .send({ school_id: schoolA, user_id: teacherA, role: 'teacher', pin: '1357' });

    const login = await request(app)
      .post('/v1/smartbook/login')
      .send({ school_id: schoolA, student_id: studentA, pin: '2468', device_id: 'tablet-a' });
    expect(login.status).toBe(200);
    expect(login.body.data.school_id).toBe(schoolA);
    studentToken = login.body.data.token;

    const lessons = await request(app)
      .get('/v1/smartbook/lessons')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(lessons.status).toBe(200);
    expect(lessons.body.data.lessons).toHaveLength(1);
    version = lessons.body.data.lessons[0].version;
    expect(lessons.body.data.lessons[0].lesson_ref).toBe(lessonId);

    const downloaded = await request(app)
      .get(`/v1/smartbook/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(downloaded.status).toBe(200);
    expect(downloaded.body.data.lesson.topic).toBe('Fractions');
    expect(downloaded.body.data.version).toBe(version);

    const synced = await request(app)
      .post('/v1/smartbook/sync')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        events: [
          { event_id: 'pre-1', lesson_id: lessonId, lesson_version: version, type: 'pretest', payload: { score: 4 } },
          { event_id: 'ans-1', lesson_id: lessonId, lesson_version: version, type: 'answer', payload: { score: 8 } },
          { event_id: 'post-1', lesson_id: lessonId, lesson_version: version, type: 'posttest', payload: { score: 9 } }
        ]
      });
    expect(synced.status).toBe(200);
    expect(synced.body.data.results.map((item) => item.status)).toEqual(['STORED', 'STORED', 'STORED']);

    const stored = await db.getSql(
      'SELECT COUNT(*) AS count FROM smartbook_events WHERE tenant_id = ? AND user_id = ?',
      [schoolA, studentA]
    );
    expect(stored.count).toBe(3);
  });

  test('a repeated sync does not create a second row, and a changed payload conflicts', async () => {
    const again = await request(app)
      .post('/v1/smartbook/sync')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        events: [
          { event_id: 'ans-1', lesson_id: lessonId, lesson_version: version, type: 'answer', payload: { score: 8 } }
        ]
      });
    expect(again.status).toBe(200);
    expect(again.body.data.results[0].status).toBe('ALREADY_STORED');

    const changed = await request(app)
      .post('/v1/smartbook/sync')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        events: [
          { event_id: 'ans-1', lesson_id: lessonId, lesson_version: version, type: 'answer', payload: { score: 1 } }
        ]
      });
    expect(changed.status).toBe(200);
    expect(changed.body.data.results[0].status).toBe('CONFLICT');

    const stored = await db.getSql(
      'SELECT COUNT(*) AS count FROM smartbook_events WHERE tenant_id = ? AND user_id = ? AND event_id = ?',
      [schoolA, studentA, 'ans-1']
    );
    expect(stored.count).toBe(1);
  });

  test('the teacher reads this school only, and another school cannot', async () => {
    const teacherLogin = await request(app)
      .post('/v1/smartbook/login')
      .send({ school_id: schoolA, user_id: teacherA, pin: '1357', device_id: 'tablet-teacher' });
    expect(teacherLogin.status).toBe(200);
    teacherToken = teacherLogin.body.data.token;

    const results = await request(app)
      .get('/v1/smartbook/teacher/results')
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(results.status).toBe(200);
    expect(results.body.data.events.map((event) => event.event_id)).toEqual(['pre-1', 'ans-1', 'post-1']);
    expect(results.body.data.events[1].payload.score).toBe(8);

    const studentView = await request(app)
      .get('/v1/smartbook/teacher/results')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentView.status).toBe(403);

    await request(app)
      .post('/v1/smartbook/admin/enroll')
      .set('x-api-key', ADMIN_KEY)
      .send({ school_id: schoolB, user_id: studentB, role: 'student', pin: '8080' });
    const otherLogin = await request(app)
      .post('/v1/smartbook/login')
      .send({ school_id: schoolB, student_id: studentB, pin: '8080', device_id: 'tablet-b' });
    const otherLessons = await request(app)
      .get('/v1/smartbook/lessons')
      .set('Authorization', `Bearer ${otherLogin.body.data.token}`);
    expect(otherLessons.body.data.lessons).toHaveLength(0);

    const otherProgress = await request(app)
      .get('/v1/smartbook/progress')
      .set('Authorization', `Bearer ${otherLogin.body.data.token}`);
    expect(otherProgress.body.data.events).toHaveLength(0);

    const wrongPin = await request(app)
      .post('/v1/smartbook/login')
      .send({ school_id: schoolA, student_id: studentA, pin: '0000', device_id: 'tablet-a' });
    expect(wrongPin.status).toBe(401);
  });

  test('a mismatched lesson version is refused', async () => {
    const response = await request(app)
      .post('/v1/smartbook/sync')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        events: [
          {
            event_id: 'ver-1',
            lesson_id: lessonId,
            lesson_version: 'not-the-published-version',
            type: 'answer',
            payload: { score: 3 }
          }
        ]
      });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('LESSON_VERSION_MISMATCH');
  });

  test('stored answers remain after the database connection restarts', async () => {
    await db.close();
    await db.connect();
    const login = await request(app)
      .post('/v1/smartbook/login')
      .send({ school_id: schoolA, student_id: studentA, pin: '2468', device_id: 'tablet-a2' });
    expect(login.status).toBe(200);
    const progress = await request(app)
      .get('/v1/smartbook/progress')
      .set('Authorization', `Bearer ${login.body.data.token}`);
    expect(progress.status).toBe(200);
    expect(progress.body.data.events.map((event) => event.event_id)).toEqual(['pre-1', 'ans-1', 'post-1']);
    expect(progress.body.data.events[1].payload.score).toBe(8);
  });
});
