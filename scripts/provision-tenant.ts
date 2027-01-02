import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

import {
  PROVISION_USAGE,
  checkProvisioningTarget,
  parseProvisionArgs,
  validateProvisioningInput,
} from '../src/lib/tenant-provisioning';
import { siteOrigin } from '../src/lib/site-url';
import {
  provisionTenant,
  type ProvisionTenantResult,
} from '../src/server/provision-tenant';

function loadEnvIfPresent(): void {
  const envPath = join(process.cwd(), '.env');
  if (!existsSync(envPath)) return;
  try {
    if (typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
    }
  } catch (error) {
    console.error(
      `Warning: could not load .env (${error instanceof Error ? error.message : String(error)}).`,
    );
  }
}

function printResult(
  result: ProvisionTenantResult,
  generatedWithEnvPassword: boolean,
): void {
  const { business, owner } = result;

  if (result.createdBusiness) {
    console.log(
      `Created business "${business.name}" (${business.slug}) in ${business.timezone}.`,
    );
  } else if (result.createdOwner) {
    console.log(
      `Business "${business.name}" (${business.slug}) already existed; created its missing owner.`,
    );
  } else if (result.passwordUpdated) {
    console.log(
      `Business "${business.name}" (${business.slug}) already existed; rotated the owner password and revoked existing sessions.`,
    );
  } else {
    console.log(
      `Tenant "${business.name}" (${business.slug}) is already provisioned; no changes made.`,
    );
  }

  if (result.createdOwner) {
    console.log(`Created OWNER ${owner.name} <${owner.email}>.`);
  }
  if (result.passwordUpdated) {
    console.log(`Updated OWNER ${owner.name} <${owner.email}>.`);
  }

  if (result.generatedPassword) {
    console.log('');
    console.log('Generated owner password (shown once, not stored):');
    console.log(`  ${result.generatedPassword}`);
    console.log('Hand this to the owner over a secure channel.');
  } else if (
    generatedWithEnvPassword &&
    (result.createdOwner || result.passwordUpdated)
  ) {
    console.log('Owner password was set from PROVISION_OWNER_PASSWORD.');
  }

  if (result.demoApplied && result.demo) {
    console.log(
      `Applied demo starter catalogue: ${result.demo.services} services, ${result.demo.stylists} stylists, ${result.demo.availabilityRules} weekly availability rules. No customers, bookings, or extra staff accounts were created.`,
    );
  } else if (result.demoRequested && !result.demoApplied) {
    console.log(
      'Note: --demo was not applied because the tenant already existed; demo starter data is only created with a new tenant.',
    );
  }

  const base = siteOrigin().replace(/\/+$/, '');
  console.log('');
  console.log(`Staff sign-in: ${base}/login`);
  console.log(`Public booking page: ${base}/book/${business.slug}`);
}

async function main(): Promise<void> {
  loadEnvIfPresent();

  const parsed = parseProvisionArgs(process.argv.slice(2));
  if (parsed.kind === 'help') {
    console.log(PROVISION_USAGE);
    return;
  }
  if (parsed.kind === 'error') {
    console.error(parsed.errors.join('\n'));
    console.error('');
    console.error(PROVISION_USAGE);
    process.exitCode = 1;
    return;
  }

  const envPassword = process.env.PROVISION_OWNER_PASSWORD;
  const ownerPassword =
    envPassword && envPassword.trim().length > 0
      ? envPassword.trim()
      : undefined;
  const validation = validateProvisioningInput({
    name: parsed.args.name ?? '',
    slug: parsed.args.slug ?? '',
    timezone: parsed.args.timezone ?? '',
    ownerEmail: parsed.args.ownerEmail ?? '',
    ownerName: parsed.args.ownerName ?? '',
    ownerPassword,
    demo: parsed.args.demo,
    resetOwnerPassword: parsed.args.resetOwnerPassword,
  });
  if (!validation.ok) {
    console.error('Invalid provisioning input:');
    for (const error of validation.errors) console.error(`- ${error}`);
    console.error('');
    console.error(PROVISION_USAGE);
    process.exitCode = 1;
    return;
  }

  const guard = checkProvisioningTarget({
    databaseUrl: process.env.DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
    deployed: Boolean(process.env.VERCEL),
    demo: validation.value.demo,
    allowRemoteDemo: process.env.PROVISION_ALLOW_REMOTE_DEMO,
  });
  if (!guard.allowed) {
    console.error(guard.message);
    process.exitCode = 1;
    return;
  }
  console.log(guard.message);

  const prisma = new PrismaClient();
  try {
    const result = await provisionTenant(prisma, validation.value);
    printResult(result, Boolean(ownerPassword));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
