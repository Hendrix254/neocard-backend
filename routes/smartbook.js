
const express = require('express');
const database = require('../database');
const smartbook = require('../services/smartbook');
const ultraAi = require('../services/ultraAi');
const licenseServer = require('../services/licenseServer');

const router = express.Router();

function sendError(res, error) {
  const status = error.status || 500;
  return res.status(status).json({
    success: false,
    code: error.code || 'SMARTBOOK_ERROR',
    message: status >= 500 && !error.code
      ? 'SmartBook operation failed.'
      : error.message
  });
}

async function requireAdmin(req, res, next) {
  const apiKey = req.get('x-api-key');

  if (!apiKey) {
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'API key required.'
    });
  }

  try {
    const key = await database.validateApiKey(apiKey);

    if (!key || key.permissions !== 'admin') {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_REQUIRED',
        message: 'Admin access required.'
      });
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
    return res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      message: 'Student or teacher session required.'
    });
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

/**
 * Full-Auto AI lesson generation.
 *
 * Identity is taken exclusively from the verified SmartBook session.
 * The browser cannot choose a tenant, user, role, or API key.
 */
router.post('/ai/complete', requireSession, async (req, res) => {
  try {
    const session = req.smartbookSession;

    if (session.role !== 'teacher') {
      return res.status(403).json({
        success: false,
        code: 'TEACHER_REQUIRED',
        message: 'Only authenticated teachers can generate lessons.'
      });
    }

    const prompt = typeof req.body?.prompt === 'string'
      ? req.body.prompt.trim()
      : '';

    if (!prompt || prompt.length > 50000) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PROMPT',
        message: 'A prompt between 1 and 50000 characters is required.'
      });
    }

    if (String(process.env.AI_MODE || 'mock').toLowerCase() !== 'live') {
      return res.status(503).json({
        success: false,
        code: 'AI_NOT_LIVE',
        message: 'Live AI generation is not enabled on the backend.'
      });
    }

    const tenantId = session.tenant_id;
    const userId = session.user_id;

    // Internal authorization is granted only after verifying the
    // teacher's SmartBook session. It is never supplied by the browser.
    const internalAuth = {
      admin: true,
      deviceId: null
    };

    // Check that this school has an App Builder entitlement.
    await licenseServer.validate({
      tenant_id: tenantId,
      user_id: userId,
      product: 'APP_BUILDER',
      action: 'check'
    }, internalAuth);

    // Ultra AI Core performs its own active-license validation.
    const data = await ultraAi.complete({
      tenant_id: tenantId,
      user_id: userId,
      role: session.role,
      module: 'app_builder',
      prompt
    }, internalAuth);

    // Never return mock output as a successful real AI generation.
    if (data.source !== 'gemini') {
      return res.status(503).json({
        success: false,
        code: 'AI_PROVIDER_NOT_LIVE',
        message: 'The AI provider did not return live Gemini output.'
      });
    }

    return res.status(200).json({
      success: true,
      data
    });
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
    const data = await smartbook.readLesson(
      req.smartbookSession,
      req.params.lessonId
    );

    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/sync', requireSession, async (req, res) => {
  try {
    const data = await smartbook.sync(
      req.smartbookSession,
      req.body?.events
    );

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
