import { createHash } from 'node:crypto';
import type { TransactionResponsePayload, TransactionType } from '../transactions/transactions.repository.js';

const operationLabels: Record<TransactionType, string> = {
  buy: 'Compra',
  sell: 'Venta',
  convert: 'Conversión',
  deposit: 'Depósito',
  transfer: 'Transferencia interna',
};

const currencyNames: Record<string, string> = {
  ARS: 'pesos argentinos',
  USD: 'dólares',
  EUR: 'euros',
};

const receiptDateTime = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'America/Argentina/Buenos_Aires',
  hourCycle: 'h23',
});

const htmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => htmlEntities[character] ?? character);
}

function formatAmount(amount: string, currency: string): string {
  const [whole = '', decimal] = amount.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${currency} ${grouped},${(decimal ?? '').padEnd(2, '0')}`;
}

function shortReference(transactionId: string): string {
  const digest = createHash('sha256').update(transactionId).digest();
  return String(digest.readUInt32BE(0) % 100_000).padStart(5, '0');
}

export function createTransactionReceipt(transaction: TransactionResponsePayload) {
  const currencyName = currencyNames[transaction.toCurrency] ?? transaction.toCurrency;
  const operation = transaction.type === 'deposit'
    ? `Depósito de ${currencyName}`
    : operationLabels[transaction.type];
  const debit = ['Importe debitado de tu billetera', formatAmount(transaction.amountDebited, transaction.fromCurrency)] as const;
  const credit = ['Importe acreditado en tu billetera', formatAmount(transaction.amountCredited, transaction.toCurrency)] as const;
  const primary = transaction.type === 'transfer' ? debit : credit;
  const otherAmounts = transaction.type === 'transfer' || transaction.type === 'deposit' ? [] : [debit];
  const details = [
    ...otherAmounts,
    ...(transaction.fromCurrency !== transaction.toCurrency
      ? [['Tasa de cambio', transaction.exchangeRate] as const]
      : []),
    ['Fecha y hora (Argentina)', receiptDateTime.format(new Date(transaction.createdAt))] as const,
    ['ID de operación', shortReference(transaction.transactionId)] as const,
  ];

  return {
    subject: `Auria Wallet | Comprobante de ${operation.toLowerCase()}`,
    text: ['Comprobante de Auria Wallet', `Operación: ${operation}`,
      ...[primary, ...details].map(([label, value]) => `${label}: ${value}`),
    ].join('\n'),
    html: `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#ecefe9;color:#14221b;font-family:Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#ecefe9">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e2e7df;border-radius:16px">
      <tr><td style="background:#0e3828;color:#fff;padding:22px 24px;border-radius:15px 15px 0 0">
        <table role="presentation" cellspacing="0" cellpadding="0"><tr>
          <td aria-hidden="true" width="30" height="28" style="width:30px;height:28px;background:linear-gradient(101deg,transparent 14%,#c9f26b 14%,#c9f26b 36%,transparent 36%,transparent 47%,#c9f26b 47%,#c9f26b 69%,transparent 69%)">&nbsp;</td>
          <td style="padding-left:10px;font-size:20px;font-weight:bold;color:#fff">Auria Wallet</td>
        </tr></table>
      </td></tr>
      <tr><td style="padding:26px 24px">
        <p style="margin:0 0 8px;color:#5a6860;font-size:14px">Comprobante de operación</p>
        <h1 style="margin:0 0 20px;font-size:26px;line-height:1.2;color:#14221b">${escapeHtml(operation)}</h1>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr><td style="padding:16px;background:#e6f7b8;border-radius:10px;color:#0e3828">
            <p style="margin:0 0 6px;font-size:14px">${escapeHtml(primary[0])}</p>
            <p style="margin:0;font-size:27px;font-weight:bold">${escapeHtml(primary[1])}</p>
          </td></tr>
        </table>
        <dl style="margin:20px 0 0">${details.map(([label, value]) => `
          <dt style="border-top:1px solid #e2e7df;padding-top:12px;font-size:13px;color:#5a6860">${escapeHtml(label)}</dt>
          <dd style="margin:4px 0 12px;font-size:15px;color:#14221b;overflow-wrap:anywhere">${escapeHtml(value)}</dd>`).join('')}
        </dl>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`,
  };
}
