import type { TransactionResponsePayload, TransactionType } from '../transactions/transactions.repository.js';

const operationLabels: Record<TransactionType, string> = {
  buy: 'Compra',
  sell: 'Venta',
  convert: 'Conversión',
  deposit: 'Depósito simulado',
  transfer: 'Transferencia interna',
};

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

export function createTransactionReceipt(transaction: TransactionResponsePayload) {
  const operation = operationLabels[transaction.type];
  const details = [
    ['Operación', operation],
    ['Fecha (UTC)', transaction.createdAt],
    ['Identificador', transaction.transactionId],
    ['Importe debitado', `${transaction.amountDebited} ${transaction.fromCurrency}`],
    ['Importe acreditado', `${transaction.amountCredited} ${transaction.toCurrency}`],
    ...(transaction.fromCurrency !== transaction.toCurrency
      ? [['Tasa de cambio', transaction.exchangeRate]]
      : []),
  ] as const;

  return {
    subject: `Auria Wallet | Comprobante de ${operation.toLowerCase()}`,
    text: ['Comprobante de Auria Wallet', ...details.map(([name, value]) => `${name}: ${value}`)].join('\n'),
    html: `<h1>Comprobante de Auria Wallet</h1><dl>${details
      .map(([name, value]) => `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd>`)
      .join('')}</dl>`,
  };
}
