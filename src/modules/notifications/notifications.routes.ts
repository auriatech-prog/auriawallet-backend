import { Router, type Response } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { requireAuth, type AuthLocals } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../shared/errors/app-error.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

const preferencesSchema = z.object({ enabled: z.boolean() });
const notificationIdSchema = z.string().uuid();

notificationsRouter.get('/', async (_req, res: Response<unknown, AuthLocals>) => {
  const { rows } = await pool.query(
    `SELECT id, title, message, category, created_at AS "createdAt", read_at IS NOT NULL AS read
     FROM notifications WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [res.locals.userId],
  );
  res.json(rows);
});

notificationsRouter.get('/preferences', async (_req, res: Response<unknown, AuthLocals>) => {
  const { rows: [preferences] } = await pool.query<{ enabled: boolean }>(
    'SELECT in_app_notifications_enabled AS enabled FROM users WHERE id = $1',
    [res.locals.userId],
  );
  if (!preferences) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Usuario no encontrado.');
  }
  res.json(preferences);
});

notificationsRouter.patch('/preferences', async (req, res: Response<unknown, AuthLocals>) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_NOTIFICATION_PREFERENCES', 'El campo enabled debe ser booleano.');
  }

  const { rows: [preferences] } = await pool.query<{ enabled: boolean }>(
    `UPDATE users SET in_app_notifications_enabled = $2 WHERE id = $1
     RETURNING in_app_notifications_enabled AS enabled`,
    [res.locals.userId, parsed.data.enabled],
  );
  if (!preferences) {
    throw new AppError(404, 'USER_NOT_FOUND', 'Usuario no encontrado.');
  }
  res.json(preferences);
});

notificationsRouter.patch('/read-all', async (_req, res: Response<unknown, AuthLocals>) => {
  await pool.query(
    'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
    [res.locals.userId],
  );
  res.sendStatus(204);
});

notificationsRouter.patch('/:id/read', async (req, res: Response<unknown, AuthLocals>) => {
  const parsed = notificationIdSchema.safeParse(req.params.id);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_NOTIFICATION_ID', 'El ID de la notificación no es válido.');
  }

  const result = await pool.query(
    'UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = $1 AND user_id = $2',
    [parsed.data, res.locals.userId],
  );
  if (!result.rowCount) {
    throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notificación no encontrada.');
  }
  res.sendStatus(204);
});
