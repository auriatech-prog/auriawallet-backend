import { Router, type Response } from 'express';
import { requireAuth, type AuthLocals } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../shared/errors/app-error.js';
import { findAliasByUserId, findBalancesByUserId } from './wallets.repository.js';

export const walletsRouter = Router();

walletsRouter.get('/balances', requireAuth, async (_req, res: Response<unknown, AuthLocals>) => {
  const balances = await findBalancesByUserId(res.locals.userId);
  res.status(200).json({ balances });
});

walletsRouter.get('/alias', requireAuth, async (_req, res: Response<unknown, AuthLocals>) => {
  const alias = await findAliasByUserId(res.locals.userId);
  if (!alias) {
    throw new AppError(404, 'WALLET_NOT_FOUND', 'Billetera no encontrada.');
  }

  res.status(200).json({ alias });
});
