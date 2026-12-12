const database = require('../database');
const licenseServer = require('./licenseServer');
const ultraAi = require('./ultraAi');
const { generateId } = require('../config/neocareAi');

class AppBuilderError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'AppBuilderError';
    this.status = status;
    this.code = code;
  }
}

function draftLesson(input, source, content) {
  const grade = String(input.grade || '2');
  const topic = String(input.topic || 'Addition');
  const subject = String(input.subject || 'Mathematics');

  return {
    grade,
    subject,
    topic,
    objectives: [`Practice ${topic} at grade ${grade}.`],
    steps: [
      `Show an example of ${topic}.`,
      'Ask the learner to try one item.',
      'Check the answer with the learner.'
    ],
    content: content || null,
    source
  };
}

function present(row) {
  return {
    lesson_id: row.lesson_id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    role: row.role,
    status: row.status,
    source: row.source,
    lesson: JSON.parse(row.lesson_json),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

class AppBuilder {
  async validateAccess(tenantId, userId, auth, session, row = null) {
    if (session) {
      if (session.role !== 'teacher') {
        throw new AppBuilderError(
          403,
          'Only teachers can access App Builder.',
          'TEACHER_REQUIRED'
        );
      }

      if (
        row &&
        (
          String(row.tenant_id) !== String(session.tenant_id) ||
          String(row.user_id) !== String(session.user_id)
        )
      ) {
        throw new AppBuilderError(
          403,
          'You do not have permission to access this lesson.',
          'LESSON_ACCESS_DENIED'
        );
      }
    }

    await licenseServer.validate({
      tenant_id: tenantId,
      user_id: userId,
      product: 'APP_BUILDER',
      action: 'check'
    }, auth);
  }

  async createLesson(input, auth) {
    if (input.lesson && typeof input.lesson === 'object' && !Array.isArray(input.lesson)) {
      return this.storeLesson(input, auth, 'DRAFT');
    }

    const completion = await ultraAi.complete({
      tenant_id: input.tenant_id,
      user_id: input.user_id,
      role: input.role,
      module: 'app_builder',
      prompt: `${input.subject || 'Mathematics'} grade ${input.grade || '2'} ${input.topic || 'Addition'}`
    }, auth);

    await this.validateAccess(
      completion.tenant_id,
      completion.user_id,
      auth,
      null
    );

    const now = new Date().toISOString();

    const lesson = {
      lesson_id: generateId('les'),
      tenant_id: completion.tenant_id,
      user_id: completion.user_id,
      role: completion.role,
      status: 'DRAFT',
      lesson_json: JSON.stringify(
        draftLesson(input, completion.source, completion.result)
      ),
      source: completion.source,
      created_at: now,
      updated_at: now
    };

    await database.insertAppLesson(lesson);

    return present(lesson);
  }

  async storeLesson(input, auth, status) {
    const tenantId = String(input.tenant_id || '').trim();
    const userId = String(input.user_id || '').trim();
    const role = String(input.role || '').trim();

    if (!tenantId || !userId || !role) {
      throw new AppBuilderError(
        400,
        'tenant_id, user_id, and role are required.',
        'MISSING_FIELD'
      );
    }

    if (
      !input.lesson ||
      typeof input.lesson !== 'object' ||
      Array.isArray(input.lesson)
    ) {
      throw new AppBuilderError(
        400,
        'A valid lesson document is required.',
        'INVALID_LESSON'
      );
    }

    await this.validateAccess(tenantId, userId, auth, null);

    const now = new Date().toISOString();

    const row = {
      lesson_id: generateId('les'),
      tenant_id: tenantId,
      user_id: userId,
      role,
      status,
      lesson_json: JSON.stringify(input.lesson),
      source: 'app_builder',
      created_at: now,
      updated_at: now
    };

    await database.insertAppLesson(row);

    return present(row);
  }

  async getLesson(lessonId, auth, session = null) {
    const row = await database.getAppLesson(lessonId);

    if (!row) {
      throw new AppBuilderError(
        404,
        'Lesson not found.',
        'LESSON_NOT_FOUND'
      );
    }

    await this.validateAccess(
      row.tenant_id,
      row.user_id,
      auth,
      session,
      row
    );

    return present(row);
  }

  async saveLesson(lessonId, lessonDocument, auth, session = null) {
    const row = await database.getAppLesson(lessonId);

    if (!row) {
      throw new AppBuilderError(
        404,
        'Lesson not found.',
        'LESSON_NOT_FOUND'
      );
    }

    if (
      !lessonDocument ||
      typeof lessonDocument !== 'object' ||
      Array.isArray(lessonDocument)
    ) {
      throw new AppBuilderError(
        400,
        'A valid lesson document is required.',
        'INVALID_LESSON'
      );
    }

    await this.validateAccess(
      row.tenant_id,
      row.user_id,
      auth,
      session,
      row
    );

    const updatedAt = new Date().toISOString();
    const lessonJson = JSON.stringify(lessonDocument);

    await database.setAppLessonStatus(
      lessonId,
      'DRAFT',
      updatedAt,
      lessonJson
    );

    return present({
      ...row,
      status: 'DRAFT',
      lesson_json: lessonJson,
      updated_at: updatedAt
    });
  }

  async setStatus(
    lessonId,
    status,
    auth,
    lessonDocument = null,
    session = null
  ) {
    const row = await database.getAppLesson(lessonId);

    if (!row) {
      throw new AppBuilderError(
        404,
        'Lesson not found.',
        'LESSON_NOT_FOUND'
      );
    }

    await this.validateAccess(
      row.tenant_id,
      row.user_id,
      auth,
      session,
      row
    );

    if (
      lessonDocument !== null &&
      (
        typeof lessonDocument !== 'object' ||
        Array.isArray(lessonDocument)
      )
    ) {
      throw new AppBuilderError(
        400,
        'The lesson document must be a valid object.',
        'INVALID_LESSON'
      );
    }

    const updatedAt = new Date().toISOString();

    const lessonJson = lessonDocument
      ? JSON.stringify(lessonDocument)
      : null;

    await database.setAppLessonStatus(
      lessonId,
      status,
      updatedAt,
      lessonJson
    );

    return present({
      ...row,
      status,
      lesson_json: lessonJson || row.lesson_json,
      updated_at: updatedAt
    });
  }
}

module.exports = new AppBuilder();
module.exports.AppBuilderError = AppBuilderError;