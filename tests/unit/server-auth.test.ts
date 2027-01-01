import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { authenticateStaff } from '../../src/server/auth';

vi.mock('@/lib/db', () => ({
  prisma: { user: { findUnique: vi.fn() } },
}));

vi.mock('bcryptjs', () => ({
  default: { compare: vi.fn() },
}));

const findUnique = vi.mocked(prisma.user.findUnique);
const compare = vi.mocked(bcrypt.compare);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('authenticateStaff', () => {
  it('spends a bcrypt compare against a dummy hash for unknown emails', async () => {
    findUnique.mockResolvedValue(null);
    compare.mockResolvedValue(false as never);

    await expect(
      authenticateStaff('missing@example.com', 'password123'),
    ).resolves.toBeNull();

    expect(compare).toHaveBeenCalledTimes(1);
    expect(compare).toHaveBeenCalledWith(
      'password123',
      expect.stringMatching(/^\$2[aby]\$10\$/),
    );
  });

  it('compares against the stored hash for known emails', async () => {
    findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'OWNER',
      businessId: 'business-1',
      stylistId: null,
      sessionVersion: 3,
      passwordHash: '$2b$10$storedhash',
    } as never);
    compare.mockResolvedValue(true as never);

    const user = await authenticateStaff(' Owner@Example.com ', 'secret');

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: 'owner@example.com' },
      }),
    );
    expect(compare).toHaveBeenCalledWith('secret', '$2b$10$storedhash');
    expect(user).toEqual({
      id: 'user-1',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'OWNER',
      businessId: 'business-1',
      stylistId: null,
      sessionVersion: 3,
    });
    expect(user).not.toHaveProperty('passwordHash');
  });

  it('returns null when the stored password does not match', async () => {
    findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'OWNER',
      businessId: 'business-1',
      stylistId: null,
      sessionVersion: 0,
      passwordHash: '$2b$10$storedhash',
    } as never);
    compare.mockResolvedValue(false as never);

    await expect(
      authenticateStaff('owner@example.com', 'wrong'),
    ).resolves.toBeNull();
  });
});
