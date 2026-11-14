const express = require('express');
const database = require('../database');
const smartbook = require('../services/smartbook');

const router = express.Router();

function sendError(res, error) {
  const status = error.status || 500;
  return res.status(status).json({
    success: false,
    code: error.code || 'SMARTBOOK_ERROR',
    message: status >= 500 && !error.code ? 'SmartBook operation failed.' : error.message
  });
}

async function requireAdmin(req, res, next) {
  const apiKey = req.get('x-api-key');
  if (!apiKey) {
    return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'API key required.' });
  }
  try {
    const key = await database.validateApiKey(apiKey);
    if (!key || key.permissions !== 'admin') {
      return res.status(403).json({ success: false, code: 'ADMIN_REQUIRED', message: 'Admin access required.' });
    }
    return next();
  } catch (error) {
    return sendError(res, error);
  }
}

async function requireSession(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token || token === header) {
    return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Student or teacher session required.' });
  }
  try {
    req.smartbookSession = await smartbook.verify(token);
    return next();
  } catch (error) {
    return sendError(res, error);
  }
}

router.post('/admin/enroll', requireAdmin, async (req, res) => {
  try {
    const data = await smartbook.enroll(req.body || {}, true);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/login', async (req, res) => {
  try {
    const data = await smartbook.login(req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/lessons', requireSession, async (req, res) => {
  try {
    const data = await smartbook.listLessons(req.smartbookSession);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/lessons/:lessonId', requireSession, async (req, res) => {
  try {
    const data = await smartbook.readLesson(req.smartbookSession, req.params.lessonId);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/sync', requireSession, async (req, res) => {
  try {
    const data = await smartbook.sync(req.smartbookSession, req.body?.events);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/progress', requireSession, async (req, res) => {
  try {
    const data = await smartbook.progress(req.smartbookSession);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/teacher/results', requireSession, async (req, res) => {
  try {
    const data = await smartbook.teacherResults(req.smartbookSession);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

module.exports = router;
