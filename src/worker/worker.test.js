import { describe, expect, it, vi } from 'vitest';
import { runHeartbeat } from './jobs/heartbeat.js';
import { QUEUE_PREFIX, redisConnection } from './queues.js';

describe('heartbeat', () => {
  it('interroge la base et renvoie l’heure du contrôle', async () => {
    const database = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const result = await runHeartbeat(database);
    expect(database.$queryRaw).toHaveBeenCalledOnce();
    expect(result.database).toBe('ok');
    expect(Number.isNaN(Date.parse(result.checkedAt))).toBe(false);
  });

  it('échoue si la base ne répond pas', async () => {
    const database = { $queryRaw: vi.fn().mockRejectedValue(new Error('connection refused')) };
    await expect(runHeartbeat(database)).rejects.toThrow('connection refused');
  });
});

describe('files d’attente', () => {
  it('se connecte à Redis avec l’URL fournie', () => {
    expect(redisConnection('redis://localhost:6379')).toEqual({ url: 'redis://localhost:6379' });
  });

  it('préfixe les clés Redis', () => {
    expect(QUEUE_PREFIX).toBe('ilot');
  });
});
