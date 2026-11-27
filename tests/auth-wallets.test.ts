import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { connect, query } = vi.hoisted(() => ({ connect: vi.fn(), query: vi.fn() }));

vi.mock('../src/config/database.js', () => ({ pool: { connect, query } }));
vi.mock('../src/config/env.js', () => ({
  env: { jwtSecret: '1'.repeat(64), corsOrigins: ['http://localhost:5173'] },
}));

import { app } from '../src/app.js';
import { signAccessToken } from '../src/modules/auth/jwt.js';
import { hashPassword } from '../src/modules/auth/password.js';

const ana = { id: 'da67e918-123b-4c90-9581-3e004522abc1', name: 'Ana', email: 'ana@example.test' };
const luisId = 'e4bd077f-81b9-46bd-89a4-b8b27dc5767e';
const password = 'Clave de prueba';
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No se encontró el puerto de pruebas');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

beforeEach(() => {
  connect.mockReset();
  query.mockReset();
});

function post(path: string, body: unknown): Promise<Response> {
  return fetch(baseUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('Autenticación y aislamiento de billeteras', () => {
  it('registra una cuenta y crea su billetera con los saldos ficticios', async () => {
    const createdAt = new Date('2026-11-25T12:00:00Z');
    const transactionQuery = vi.fn()
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ ...ana, createdAt }] })
      .mockResolvedValueOnce({ rows: [{ id: 'wallet-id' }] })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({});
    connect.mockResolvedValue({ query: transactionQuery, release: vi.fn() });

    const response = await post('/api/auth/register', { name: ana.name, email: ana.email, password });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ user: { ...ana, createdAt: createdAt.toISOString() } });
    expect(transactionQuery).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(transactionQuery).toHaveBeenNthCalledWith(2, expect.stringContaining('password_hash'), [
      ana.name, ana.email, expect.stringMatching(/^scrypt\$/),
    ]);
    expect(transactionQuery).toHaveBeenNthCalledWith(4, expect.stringContaining('INSERT INTO wallet_balances'), [
      'wallet-id', ['USD', 'EUR', 'ARS'], ['100.00', '100.00', '1000000.00'],
    ]);
    expect(transactionQuery).toHaveBeenNthCalledWith(5, 'COMMIT');
  });

  it('emite un JWT para credenciales válidas y rechaza una contraseña incorrecta', async () => {
    const passwordHash = await hashPassword(password);
    query.mockResolvedValue({ rows: [{ ...ana, passwordHash }] });

    const invalid = await post('/api/auth/login', { email: ana.email, password: 'incorrecta' });
    expect(invalid.status).toBe(401);

    const response = await post('/api/auth/login', { email: ana.email, password });
    expect(response.status).toBe(200);
    const { accessToken, tokenType, user } = await response.json();
    expect(tokenType).toBe('Bearer');
    expect(user).toEqual(ana);

    query.mockResolvedValue({ rows: [ana] });
    const profile = await fetch(baseUrl + '/api/auth/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(profile.status).toBe(200);
    expect(await profile.json()).toEqual(ana);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('WHERE id = $1'), [ana.id]);
  });

  it('rechaza saldos sin JWT y con JWT inválido antes de consultar la base', async () => {
    const url = baseUrl + '/api/wallet/balances';
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: { Authorization: 'Bearer invalido' } })).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it('consulta los saldos con el ID del JWT aunque la URL indique otro usuario', async () => {
    const anaBalance = [{ currency: 'ARS', amount: '1000000.00' }];
    const luisBalance = [{ currency: 'ARS', amount: '250.00' }];
    query.mockImplementation(async (_sql: string, [id]: [string]) => ({
      rows: id === ana.id ? anaBalance : luisBalance,
    }));

    for (const [id, otherId, balances] of [
      [ana.id, luisId, anaBalance],
      [luisId, ana.id, luisBalance],
    ] as const) {
      const accessToken = await signAccessToken(id);
      const response = await fetch(`${baseUrl}/api/wallet/balances?userId=${otherId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ balances });
      expect(query).toHaveBeenLastCalledWith(expect.stringContaining('WHERE w.user_id = $1'), [id]);
    }
  });
});
