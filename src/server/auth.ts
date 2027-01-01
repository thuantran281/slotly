import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';

import type { SessionUser } from '@/lib/auth';

/**
 * A valid bcrypt hash used to spend the same compare work for unknown emails,
 * so login timing does not reveal whether an account exists.
 */
const DUMMY_PASSWORD_HASH =
  '$2b$10$.1N5Age5VkWfW6wG0OPV6uwJLQOjURPQhOtdhKSzPJcUzAj46NEDS';

export async function authenticateStaff(
  email: string,
  password: string,
): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      businessId: true,
      stylistId: true,
      sessionVersion: true,
      passwordHash: true,
    },
  });
  const ok = await bcrypt.compare(
    password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );
  if (!user || !ok) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    businessId: user.businessId,
    stylistId: user.stylistId ?? null,
    sessionVersion: user.sessionVersion,
  };
}
