import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient, Role } from '@prisma/client';

import {
  ProvisioningConflictError,
  ProvisioningInputError,
  provisionTenant,
} from '../../src/server/provision-tenant';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;

function makePrisma() {
  return new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
}

async function resetDb(prisma: PrismaClient) {
  await prisma.rateLimitBucket.deleteMany();
  await prisma.emailOutbox.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.timeOff.deleteMany();
  await prisma.availabilityRule.deleteMany();
  await prisma.stylistService.deleteMany();
  await prisma.service.deleteMany();
  await prisma.stylist.deleteMany();
  await prisma.user.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.business.deleteMany();
}

const baseInput = {
  name: 'Studio North',
  slug: 'studio-north',
  timezone: 'America/Toronto',
  ownerEmail: 'Owner@StudioNorth.Test',
  ownerName: 'Morgan Lee',
};

describeIntegration('tenant provisioning (integration)', () => {
  const prisma = makePrisma();

  beforeEach(async () => {
    await resetDb(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates a clean tenant and owner, and reruns idempotently', async () => {
    const first = await provisionTenant(prisma, baseInput);
    expect(first.createdBusiness).toBe(true);
    expect(first.createdOwner).toBe(true);
    expect(first.passwordUpdated).toBe(false);
    expect(first.demoApplied).toBe(false);
    expect(first.business).toMatchObject({
      name: 'Studio North',
      slug: 'studio-north',
      timezone: 'America/Toronto',
    });
    expect(first.owner).toMatchObject({
      email: 'owner@studionorth.test',
      name: 'Morgan Lee',
    });
    expect(first.generatedPassword).toHaveLength(24);

    const business = await prisma.business.findUniqueOrThrow({
      where: { slug: 'studio-north' },
      include: {
        users: true,
        services: true,
        stylists: true,
        customers: true,
        bookings: true,
      },
    });
    expect(business.users).toHaveLength(1);
    expect(business.users[0]).toMatchObject({
      role: Role.OWNER,
      stylistId: null,
      sessionVersion: 0,
    });
    expect(business.services).toHaveLength(0);
    expect(business.stylists).toHaveLength(0);
    expect(business.customers).toHaveLength(0);
    expect(business.bookings).toHaveLength(0);
    expect(
      await bcrypt.compare(
        first.generatedPassword!,
        business.users[0].passwordHash,
      ),
    ).toBe(true);

    const passwordHashBefore = business.users[0].passwordHash;
    const second = await provisionTenant(prisma, baseInput);
    expect(second.createdBusiness).toBe(false);
    expect(second.createdOwner).toBe(false);
    expect(second.passwordUpdated).toBe(false);
    expect(second.generatedPassword).toBeNull();
    expect(second.business.id).toBe(first.business.id);
    expect(second.owner.id).toBe(first.owner.id);

    const afterRerun = await prisma.user.findUniqueOrThrow({
      where: { id: first.owner.id },
    });
    expect(afterRerun.passwordHash).toBe(passwordHashBefore);
    expect(await prisma.business.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
  });

  it('adds a demo starter catalogue with no customers, bookings, or staff accounts', async () => {
    const result = await provisionTenant(prisma, { ...baseInput, demo: true });
    expect(result.demoRequested).toBe(true);
    expect(result.demoApplied).toBe(true);
    expect(result.demo).toEqual({
      services: 5,
      stylists: 3,
      assignments: 15,
      availabilityRules: 15,
    });

    expect(await prisma.business.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.service.count()).toBe(5);
    expect(await prisma.stylist.count()).toBe(3);
    expect(await prisma.stylistService.count()).toBe(15);
    expect(await prisma.availabilityRule.count()).toBe(15);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.booking.count()).toBe(0);
    expect(await prisma.timeOff.count()).toBe(0);
    expect(await prisma.emailOutbox.count()).toBe(0);

    const rules = await prisma.availabilityRule.findMany();
    expect(new Set(rules.map((rule) => rule.weekday))).toEqual(
      new Set([1, 2, 3, 4, 5]),
    );
    expect(
      rules.every(
        (rule) => rule.startTime === '09:00' && rule.endTime === '16:00',
      ),
    ).toBe(true);

    const rerun = await provisionTenant(prisma, {
      ...baseInput,
      demo: true,
    });
    expect(rerun.demoApplied).toBe(false);
    expect(await prisma.service.count()).toBe(5);
    expect(await prisma.stylist.count()).toBe(3);
    expect(await prisma.stylistService.count()).toBe(15);
    expect(await prisma.availabilityRule.count()).toBe(15);
    expect(await prisma.booking.count()).toBe(0);
  });

  it('supports an operator password and explicit owner password rotation', async () => {
    const initialPassword = 'correct-horse-battery';
    const created = await provisionTenant(prisma, {
      ...baseInput,
      ownerPassword: initialPassword,
    });
    expect(created.generatedPassword).toBeNull();
    const createdUser = await prisma.user.findUniqueOrThrow({
      where: { id: created.owner.id },
    });
    expect(
      await bcrypt.compare(initialPassword, createdUser.passwordHash),
    ).toBe(true);
    expect(createdUser.sessionVersion).toBe(0);

    const rotated = await provisionTenant(prisma, {
      ...baseInput,
      resetOwnerPassword: true,
    });
    expect(rotated.passwordUpdated).toBe(true);
    expect(rotated.generatedPassword).toHaveLength(24);

    const rotatedUser = await prisma.user.findUniqueOrThrow({
      where: { id: created.owner.id },
    });
    expect(rotatedUser.sessionVersion).toBe(1);
    expect(
      await bcrypt.compare(initialPassword, rotatedUser.passwordHash),
    ).toBe(false);
    expect(
      await bcrypt.compare(
        rotated.generatedPassword!,
        rotatedUser.passwordHash,
      ),
    ).toBe(true);
  });

  it('creates a missing owner for an existing business without applying demo data', async () => {
    const business = await prisma.business.create({
      data: {
        name: baseInput.name,
        slug: baseInput.slug,
        timezone: baseInput.timezone,
      },
    });

    const result = await provisionTenant(prisma, {
      ...baseInput,
      demo: true,
    });
    expect(result.createdBusiness).toBe(false);
    expect(result.createdOwner).toBe(true);
    expect(result.passwordUpdated).toBe(false);
    expect(result.demoRequested).toBe(true);
    expect(result.demoApplied).toBe(false);
    expect(result.demo).toBeNull();
    expect(result.generatedPassword).toHaveLength(24);
    expect(result.business.id).toBe(business.id);
    expect(result.owner).toMatchObject({
      email: 'owner@studionorth.test',
      name: 'Morgan Lee',
    });

    const owner = await prisma.user.findUniqueOrThrow({
      where: { id: result.owner.id },
    });
    expect(owner.businessId).toBe(business.id);
    expect(owner.role).toBe(Role.OWNER);
    expect(
      await bcrypt.compare(result.generatedPassword!, owner.passwordHash),
    ).toBe(true);

    expect(await prisma.business.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.service.count()).toBe(0);
    expect(await prisma.stylist.count()).toBe(0);
    expect(await prisma.booking.count()).toBe(0);
  });

  it('refuses conflicting metadata, reused emails, and invalid input without side effects', async () => {
    const created = await provisionTenant(prisma, baseInput);
    const userBefore = await prisma.user.findUniqueOrThrow({
      where: { id: created.owner.id },
    });

    await expect(
      provisionTenant(prisma, {
        ...baseInput,
        timezone: 'America/New_York',
      }),
    ).rejects.toBeInstanceOf(ProvisioningConflictError);

    await expect(
      provisionTenant(prisma, {
        ...baseInput,
        slug: 'another-slug',
        name: 'Another Salon',
      }),
    ).rejects.toBeInstanceOf(ProvisioningConflictError);

    await expect(
      provisionTenant(prisma, {
        ...baseInput,
        ownerEmail: 'other@studionorth.test',
      }),
    ).rejects.toBeInstanceOf(ProvisioningConflictError);

    await expect(
      provisionTenant(prisma, {
        ...baseInput,
        resetOwnerPassword: true,
        ownerEmail: 'other@studionorth.test',
      }),
    ).rejects.toBeInstanceOf(ProvisioningConflictError);

    await expect(
      provisionTenant(prisma, {
        ...baseInput,
        slug: 'bad slug',
      }),
    ).rejects.toBeInstanceOf(ProvisioningInputError);

    const userAfter = await prisma.user.findUniqueOrThrow({
      where: { id: created.owner.id },
    });
    expect(userAfter.passwordHash).toBe(userBefore.passwordHash);
    expect(userAfter.sessionVersion).toBe(0);
    expect(await prisma.business.count()).toBe(1);
    expect(await prisma.user.count()).toBe(1);
  });
});
