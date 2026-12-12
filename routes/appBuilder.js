const express = require('express');
const router = express.Router();

const db = require('../database');
const smartbook = require('../services/smartbook');
const appBuilder = require('../services/appBuilder');

function sendError(res, error) {
  return res.status(error.status || 500).json({
    success: false,
    code: error.code || 'APP_BUILDER_ERROR',
    message: error.message || 'App Builder request failed.'
  });
}

/**
 * Supports:
 * 1. Verified SmartBook teacher sessions.
 * 2. Existing hardware device API keys.
 * 3. Existing admin API keys.
 *
 * Teacher identity is always taken from the verified session.
 */
async function authenticateCaller(req, res, next) {
  const apiKey = req.get('x-api-key');
  const authorization = req.get('authorization') || '';
  const bearerMatch = authorization.match(/^Bearer\s+(.+)$/i);
  const bearerToken = bearerMatch ? bearerMatch[1].trim() : null;

  try {
    if (bearerToken) {
      try {
        const session = await smartbook.verify(bearerToken);

        if (session.role !== 'teacher') {
          return res.status(403).json({
            success: false,
            code: 'TEACHER_REQUIRED',
            message: 'Only authenticated teachers can use App Builder.'
          });
        }

        req.builderSession = session;
        req.builderAuth = {
          admin: true,
          deviceId: null
        };

        return next();
      } catch (sessionError) {
        // Preserve compatibility with integrations that use a Bearer API key.
        // A valid SmartBook session is always handled above.
      }
    }

    const credential = apiKey || bearerToken;

    if (!credential) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'A verified teacher session or API key is required.'
      });
    }

    const device = await db.getHardwareDeviceByApiKey(credential);

    if (device) {
      req.builderSession = null;
      req.builderAuth = {
        admin: false,
        deviceId: device.device_id
      };
      return next();
    }

    const keyData = await db.validateApiKey(credential);

    if (!keyData) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired credentials.'
      });
    }

    req.builderSession = null;
    req.builderAuth = {
      admin: keyData.permissions === 'admin',
      deviceId: null
    };

    return next();
  } catch (error) {
    return sendError(res, error);
  }
}

function trustedInput(req) {
  const input = req.body && typeof req.body === 'object'
    ? { ...req.body }
    : {};

  if (req.builderSession) {
    input.tenant_id = req.builderSession.tenant_id;
    input.user_id = req.builderSession.user_id;
    input.role = req.builderSession.role;
  }

  return input;
}

// Create a new persisted lesson. Teacher identity is injected from the session.
router.post('/lessons', authenticateCaller, async (req, res) => {
  try {
    const data = await appBuilder.createLesson(
      trustedInput(req),
      req.builderAuth
    );

    return res.status(201).json({
      success: true,
      data
    });
  } catch (error) {
    return sendError(res, error);
  }
});

// Save or update an existing persisted lesson as a draft.
router.put('/lessons/:lessonId', authenticateCaller, async (req, res) => {
  try {
    const data = await appBuilder.saveLesson(
      req.params.lessonId,
      req.body?.lesson,
      req.builderAuth,
      req.builderSession
    );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return sendError(res, error);
  }
});

// Legacy save URL retained for existing integrations.
router.post('/lessons/:lessonId/save', authenticateCaller, async (req, res) => {
  try {
    const data = await appBuilder.saveLesson(
      req.params.lessonId,
      req.body?.lesson,
      req.builderAuth,
      req.builderSession
    );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return sendError(res, error);
  }
});

// Retrieve a persisted lesson.
router.get('/lessons/:lessonId', authenticateCaller, async (req, res) => {
  try {
    const data = await appBuilder.getLesson(
      req.params.lessonId,
      req.builderAuth,
      req.builderSession
    );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return sendError(res, error);
  }
});


// Submit a persisted lesson for admin review.
router.post('/lessons/:lessonId/submit-for-review', authenticateCaller, async (req, res) => {
  try {
    const data = await appBuilder.setStatus(
      req.params.lessonId,
      'PENDING_REVIEW',
      req.builderAuth,
      req.body?.lesson,
      req.builderSession
    );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return sendError(res, error);
  }
});
// Publish a persisted lesson.
router.post('/lessons/:lessonId/publish', authenticateCaller, async (req, res) => {
  try {
    const data = await appBuilder.setStatus(
      req.params.lessonId,
      'PUBLISHED',
      req.builderAuth,
      req.body?.lesson,
      req.builderSession
    );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return sendError(res, error);
  }
});

module.exports = router;
