const database = require('../database');
const licenseServer = require('./licenseServer');
const { generateId } = require('../config/neocareAi');

class HomeworkReviewError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = 'HomeworkReviewError';
    this.status = status;
    this.code = code;
  }
}

function requiredId(value, field) {
  const text = String(value || '').trim();
  if (!text) throw new HomeworkReviewError(400, `${field} is required.`, 'MISSING_FIELD');
  return text;
}

function publicReview(row) {
  const score = row.score;
  const numeric = Number(score);
  return {
    review_id: row.review_id,
    tenant_id: row.tenant_id,
    user_id: row.user_id,
    teacher_id: row.teacher_id,
    usage_id: row.usage_id,
    subject: row.subject,
    lesson: row.lesson,
    submission: row.submission,
    score: score !== '' && Number.isFinite(numeric) && String(numeric) === score ? numeric : score,
    feedback: row.feedback,
    teacher_approved: row.teacher_approved === 1,
    created_at: row.created_at
  };
}

async function assertSchool(tenantId, userId, auth) {
  await licenseServer.validate({
    tenant_id: tenantId,
    user_id: userId,
    action: 'check'
  }, auth);
}

class HomeworkReviewStore {
  async saveApproved(input, auth) {
    if (input.teacher_approved !== true) {
      throw new HomeworkReviewError(400, 'teacher_approved must be true.', 'NOT_APPROVED');
    }
    const tenantId = requiredId(input.tenant_id, 'tenant_id');
    const userId = requiredId(input.user_id, 'user_id');
    if (input.score === undefined || input.score === null || String(input.score).trim() === '') {
      throw new HomeworkReviewError(400, 'score is required.', 'MISSING_FIELD');
    }
    const score = String(input.score).trim();
    const feedback = input.feedback == null ? '' : String(input.feedback);
    await assertSchool(tenantId, userId, auth);

    const reviewId = generateId('hwr');
    const createdAt = new Date().toISOString();
    await database.runSql(
      `INSERT INTO homework_reviews (
        review_id, tenant_id, user_id, teacher_id, usage_id, subject, lesson,
        submission, score, feedback, teacher_approved, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        reviewId,
        tenantId,
        userId,
        input.teacher_id ? String(input.teacher_id).trim() : null,
        input.usage_id ? String(input.usage_id).trim() : null,
        input.subject ? String(input.subject).trim() : null,
        input.lesson ? String(input.lesson).trim() : null,
        input.submission ? String(input.submission) : null,
        score,
        feedback,
        createdAt
      ]
    );
    return publicReview(await database.getSql(
      'SELECT * FROM homework_reviews WHERE review_id = ?',
      [reviewId]
    ));
  }

  async read(reviewId, auth) {
    const row = await database.getSql(
      'SELECT * FROM homework_reviews WHERE review_id = ?',
      [reviewId]
    );
    if (!row) throw new HomeworkReviewError(404, 'Review not found.', 'REVIEW_NOT_FOUND');
    await assertSchool(row.tenant_id, row.user_id, auth);
    return publicReview(row);
  }
}

module.exports = new HomeworkReviewStore();
