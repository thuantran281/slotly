import bcrypt from 'bcryptjs';
import { Prisma, type PrismaClient, Role } from '@prisma/client';

import {
  DEMO_CLOSE_TIME,
  DEMO_OPEN_TIME,
  DEMO_SERVICES,
  DEMO_STYLISTS,
  DEMO_WEEKDAYS,
  generateOwnerPassword,
  validateProvisioningInput,
  type ProvisioningInput,
  type ValidatedProvisioningInput,
} from '@/lib/tenant-provisioning';

const BCRYPT_ROUNDS = 10;

export class ProvisioningInputError extends Error {
  status = 400;
}

export class ProvisioningConflictError extends Error {
  status = 409;
}

export type ProvisionedBusiness = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
};

export type ProvisionedOwner = {
  id: string;
  email: string;
  name: string;
};

export type DemoCatalogueSummary = {
  services: number;
  stylists: number;
  assignments: number;
  availabilityRules: number;
};

export type ProvisionTenantResult = {
  business: ProvisionedBusiness;
  owner: ProvisionedOwner;
  createdBusiness: boolean;
  createdOwner: boolean;
  passwordUpdated: boolean;
  /** Present only when a password was generated in this run. */
  generatedPassword: string | null;
  demoRequested: boolean;
  demoApplied: boolean;
  demo: DemoCatalogueSummary | null;
};

function pickBusiness(business: ProvisionedBusiness): ProvisionedBusiness {
  return {
    id: business.id,
    name: business.name,
    slug: business.slug,
    timezone: business.timezone,
  };
}

function pickOwner(owner: ProvisionedOwner): ProvisionedOwner {
  return { id: owner.id, email: owner.email, name: owner.name };
}

async function passwordHashFor(input: ValidatedProvisioningInput): Promise<{
  passwordHash: string;
  generatedPassword: string | null;
}> {
  const generatedPassword = input.ownerPassword
    ? null
    : generateOwnerPassword();
  const password = input.ownerPassword ?? generatedPassword!;
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  return { passwordHash, generatedPassword };
}

async function createDemoCatalogue(
  tx: Prisma.TransactionClient,
  businessId: string,
): Promise<DemoCatalogueSummary> {
  const services = [];
  for (const service of DEMO_SERVICES) {
    services.push(
      await tx.service.create({ data: { businessId, ...service } }),
    );
  }

  const stylists = [];
  for (const stylist of DEMO_STYLISTS) {
    stylists.push(
      await tx.stylist.create({ data: { businessId, ...stylist } }),
    );
  }

  let assignments = 0;
  let availabilityRules = 0;
  for (const stylist of stylists) {
    for (const service of services) {
      await tx.stylistService.create({
        data: { stylistId: stylist.id, serviceId: service.id },
      });
      assignments += 1;
    }
    for (const weekday of DEMO_WEEKDAYS) {
      await tx.availabilityRule.create({
        data: {
          stylistId: stylist.id,
          weekday,
          startTime: DEMO_OPEN_TIME,
          endTime: DEMO_CLOSE_TIME,
        },
      });
      availabilityRules += 1;
    }
  }

  return {
    services: services.length,
    stylists: stylists.length,
    assignments,
    availabilityRules,
  };
}

/**
 * Idempotently provisions a Business and its first OWNER.
 *
 * Re-running the same request returns the existing tenant without modifying
 * the owner's password. Conflicting metadata (same slug, different name or
 * timezone) or an email already attached to another account fails without
 * changes. `--reset-owner-password` is the only path that rotates the owner's
 * password and bumps `sessionVersion` to revoke existing sessions.
 *
 * The optional demo catalogue only creates sample services, stylists, service
 * assignments, and weekly availability rules for a brand-new tenant. It never
 * creates customers, bookings, outbox rows, or extra staff accounts.
 */
export async function provisionTenant(
  prisma: PrismaClient,
  rawInput: ProvisioningInput,
): Promise<ProvisionTenantResult> {
  const validation = validateProvisioningInput(rawInput);
  if (!validation.ok) {
    throw new ProvisioningInputError(validation.errors.join(' '));
  }
  const input = validation.value;

  try {
    return await prisma.$transaction(
      async (tx) => {
        const existingBusiness = await tx.business.findUnique({
          where: { slug: input.slug },
        });
        const userByEmail = await tx.user.findUnique({
          where: { email: input.ownerEmail },
        });

        if (existingBusiness) {
          const business = pickBusiness(existingBusiness);

          if (
            existingBusiness.name !== input.name ||
            existingBusiness.timezone !== input.timezone
          ) {
            throw new ProvisioningConflictError(
              `Business slug "${input.slug}" already exists as "${existingBusiness.name}" (${existingBusiness.timezone}); refusing to change it to "${input.name}" (${input.timezone}).`,
            );
          }

          const owners = await tx.user.findMany({
            where: { businessId: existingBusiness.id, role: Role.OWNER },
            orderBy: { id: 'asc' },
          });
          const matchingOwner = owners.find(
            (owner) => owner.email === input.ownerEmail,
          );

          if (matchingOwner) {
            if (!input.resetOwnerPassword) {
              return {
                business,
                owner: pickOwner(matchingOwner),
                createdBusiness: false,
                createdOwner: false,
                passwordUpdated: false,
                generatedPassword: null,
                demoRequested: input.demo,
                demoApplied: false,
                demo: null,
              };
            }

            const { passwordHash, generatedPassword } =
              await passwordHashFor(input);
            const updatedOwner = await tx.user.update({
              where: { id: matchingOwner.id },
              data: {
                passwordHash,
                sessionVersion: { increment: 1 },
              },
            });
            return {
              business,
              owner: pickOwner(updatedOwner),
              createdBusiness: false,
              createdOwner: false,
              passwordUpdated: true,
              generatedPassword,
              demoRequested: input.demo,
              demoApplied: false,
              demo: null,
            };
          }

          if (input.resetOwnerPassword) {
            throw new ProvisioningConflictError(
              `Cannot reset owner password: no OWNER with email ${input.ownerEmail} exists for business "${input.slug}".`,
            );
          }
          if (userByEmail) {
            throw new ProvisioningConflictError(
              `Email ${input.ownerEmail} already belongs to another account; refusing to assign it to "${input.slug}".`,
            );
          }
          if (owners.length > 0) {
            throw new ProvisioningConflictError(
              `Business "${input.slug}" already has an OWNER (${owners[0].email}); refusing to add a different owner.`,
            );
          }

          const { passwordHash, generatedPassword } =
            await passwordHashFor(input);
          const owner = await tx.user.create({
            data: {
              businessId: existingBusiness.id,
              email: input.ownerEmail,
              passwordHash,
              name: input.ownerName,
              role: Role.OWNER,
            },
          });
          return {
            business,
            owner: pickOwner(owner),
            createdBusiness: false,
            createdOwner: true,
            passwordUpdated: false,
            generatedPassword,
            demoRequested: input.demo,
            demoApplied: false,
            demo: null,
          };
        }

        if (input.resetOwnerPassword) {
          throw new ProvisioningConflictError(
            `Cannot reset owner password: no business with slug "${input.slug}" exists.`,
          );
        }
        if (userByEmail) {
          throw new ProvisioningConflictError(
            `Email ${input.ownerEmail} already belongs to another account; choose a different owner email.`,
          );
        }

        const { passwordHash, generatedPassword } =
          await passwordHashFor(input);
        const businessRecord = await tx.business.create({
          data: {
            name: input.name,
            slug: input.slug,
            timezone: input.timezone,
          },
        });
        const owner = await tx.user.create({
          data: {
            businessId: businessRecord.id,
            email: input.ownerEmail,
            passwordHash,
            name: input.ownerName,
            role: Role.OWNER,
          },
        });

        const demo = input.demo
          ? await createDemoCatalogue(tx, businessRecord.id)
          : null;

        return {
          business: pickBusiness(businessRecord),
          owner: pickOwner(owner),
          createdBusiness: true,
          createdOwner: true,
          passwordUpdated: false,
          generatedPassword,
          demoRequested: input.demo,
          demoApplied: Boolean(demo),
          demo,
        };
      },
      { timeout: 15_000 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const target = Array.isArray(error.meta?.target)
        ? error.meta.target.join(', ')
        : 'unique field';
      throw new ProvisioningConflictError(
        `Provisioning conflict: a ${target} already exists. Re-run with the same values to check the existing tenant.`,
      );
    }
    throw error;
  }
}
