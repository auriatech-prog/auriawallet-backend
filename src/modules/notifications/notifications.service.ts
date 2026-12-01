import { setTimeout as wait } from 'node:timers/promises';
import { pool } from '../../config/database.js';
import type { TransactionResponsePayload } from '../transactions/transactions.repository.js';
import { createSesReceiptSender } from './ses.client.js';

type SendReceipt = ReturnType<typeof createSesReceiptSender>;
const retryDelays = [1000, 2000, 4000];

export function createReceiptNotifier(sendReceipt: SendReceipt, pause = wait) {
  return {
    async sendTransactionReceipt({
      userId,
      transaction,
    }: {
      userId: string;
      transaction: TransactionResponsePayload;
    }): Promise<void> {
      const { rows: [recipient] } = await pool.query<{ email: string }>(
        `SELECT u.email
         FROM transactions AS t
         JOIN wallets AS w ON w.id = t.wallet_id
         JOIN users AS u ON u.id = w.user_id
         WHERE t.id = $1 AND u.id = $2 AND t.email_status = 'pending'`,
        [transaction.transactionId, userId],
      );

      if (!recipient) return;

      let status: 'sent' | 'failed' = 'failed';
      for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
        try {
          await sendReceipt(recipient.email, transaction);
          status = 'sent';
          break;
        } catch (error) {
          const delay = retryDelays[attempt];
          if (delay === undefined) {
            console.error('[Notifications] Se agotaron los intentos de envío', transaction.transactionId,
              error instanceof Error ? error.name : 'UnknownError');
            break;
          }
          await pause(delay);
        }
      }

      // Update separately so a database failure cannot cause another SES send.
      await pool.query(
        `UPDATE transactions SET email_status = $2
         WHERE id = $1 AND email_status = 'pending'`,
        [transaction.transactionId, status],
      );
    },
  };
}

let notifier: ReturnType<typeof createReceiptNotifier> | undefined;

export const transactionReceiptNotifier = {
  async sendTransactionReceipt(params: Parameters<ReturnType<typeof createReceiptNotifier>['sendTransactionReceipt']>[0]) {
    if (!process.env.AWS_REGION?.trim() || !process.env.SES_FROM_EMAIL?.trim()) return;

    notifier ??= createReceiptNotifier(createSesReceiptSender());
    await notifier.sendTransactionReceipt(params);
  },
};
