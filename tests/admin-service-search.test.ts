import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    auditLog: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    activityLog: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
  writeActivityLog: vi.fn(),
  writeAuditLog: vi.fn(),
  cacheDel: vi.fn(),
  hashPassword: vi.fn(),
}));

vi.mock('../src/services/prisma.service', () => ({ prisma: mocks.prisma }));
vi.mock('../src/services/audit.service', () => ({
  writeActivityLog: mocks.writeActivityLog,
  writeAuditLog: mocks.writeAuditLog,
}));
vi.mock('../src/services/redis.service', () => ({ cacheDel: mocks.cacheDel }));
vi.mock('../src/utils/crypto', () => ({ hashPassword: mocks.hashPassword }));

import { listActivityLogs, listAuditLogs, updateSubAdmin } from '../src/modules/admin/admin.service';
import { updateSubAdminSchema } from '../src/modules/admin/admin.schema';

describe('admin service search and sub-admin updates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.auditLog.findMany.mockResolvedValue([]);
    mocks.prisma.auditLog.count.mockResolvedValue(0);
    mocks.prisma.activityLog.findMany.mockResolvedValue([]);
    mocks.prisma.activityLog.count.mockResolvedValue(0);
    mocks.prisma.user.findFirst.mockResolvedValue({ id: 'user-1' });
    mocks.prisma.user.update.mockResolvedValue({ id: 'user-1', role: 'SUB_ADMIN' });
    mocks.hashPassword.mockResolvedValue('hashed-password');
  });

  it('applies audit log search to descriptions, entities, ids, and actor identity', async () => {
    await listAuditLogs({ search: '  support  ', skip: 0, take: 20 });

    const where = mocks.prisma.auditLog.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { description: { contains: 'support', mode: 'insensitive' } },
      { entity: { contains: 'support', mode: 'insensitive' } },
      { entityId: { contains: 'support', mode: 'insensitive' } },
      {
        actor: {
          is: {
            OR: [
              { name: { contains: 'support', mode: 'insensitive' } },
              { email: { contains: 'support', mode: 'insensitive' } },
            ],
          },
        },
      },
    ]);
    expect(mocks.prisma.auditLog.count).toHaveBeenCalledWith({ where });
  });

  it('applies activity log search to actions, entities, ids, and user identity', async () => {
    await listActivityLogs({ search: '  export  ', skip: 0, take: 20 });

    const where = mocks.prisma.activityLog.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { action: { contains: 'export', mode: 'insensitive' } },
      { entity: { contains: 'export', mode: 'insensitive' } },
      { entityId: { contains: 'export', mode: 'insensitive' } },
      {
        user: {
          is: {
            OR: [
              { name: { contains: 'export', mode: 'insensitive' } },
              { email: { contains: 'export', mode: 'insensitive' } },
            ],
          },
        },
      },
    ]);
    expect(mocks.prisma.activityLog.count).toHaveBeenCalledWith({ where });
  });

  it('accepts an optional password in a strict sub-admin update payload', () => {
    expect(updateSubAdminSchema.parse({ password: 'new-pass-123' })).toEqual({
      password: 'new-pass-123',
    });
    expect(() => updateSubAdminSchema.parse({ password: 'short' })).toThrow();
    expect(() => updateSubAdminSchema.parse({ password: 'new-pass-123', stray: true })).toThrow();
  });

  it('hashes a supplied password and never writes the raw value to the user record or log', async () => {
    await updateSubAdmin('user-1', { name: 'Updated Admin', password: 'new-pass-123' }, 'actor-1');

    expect(mocks.hashPassword).toHaveBeenCalledWith('new-pass-123');
    expect(mocks.prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { name: 'Updated Admin', passwordHash: 'hashed-password' },
    });
    expect(mocks.writeActivityLog).toHaveBeenCalledWith(
      expect.objectContaining({ meta: { role: 'SUB_ADMIN' } }),
    );
    expect(JSON.stringify(mocks.writeActivityLog.mock.calls)).not.toContain('new-pass-123');
  });
});
