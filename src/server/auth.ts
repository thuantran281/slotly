import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';

import type { SessionUser } from '@/lib/auth';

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
      passwordHash: true,
    },
  });
  if (!user) return null;
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    businessId: user.businessId,
    stylistId: user.stylistId ?? null,
  };
}
