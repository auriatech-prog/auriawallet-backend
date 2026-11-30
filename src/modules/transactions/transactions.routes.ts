import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import {
  getTransactions,
  postBuyTransaction,
  postConvertTransaction,
  postDepositTransaction,
  postTransferTransaction,
  postSellTransaction,
} from "./transactions.controller.js";

const transactionsRouter = Router();

transactionsRouter.use(requireAuth);

transactionsRouter.post("/buy", postBuyTransaction);
transactionsRouter.post("/sell", postSellTransaction);
transactionsRouter.post("/convert", postConvertTransaction);
transactionsRouter.post("/deposit", postDepositTransaction);
transactionsRouter.post("/transfer", postTransferTransaction);
transactionsRouter.get("/", getTransactions);

export { transactionsRouter };