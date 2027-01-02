import { Prisma, PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Deliberately not exported: app code must use `withTenant` or `withAdmin` so
// every transaction enters the RLS-restricted role and sets its context.
// Scripts, migrations, seeds, and integration fixtures can construct their own
// admin PrismaClient when they intentionally bypass the app helpers.
const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/**
 * NOLOGIN role created by the row-level-security migration. Tenant and admin
 * transactions both switch to it so the owner/BYPASSRLS connection cannot
 * accidentally read across tenants. RLS is bypassed only by the explicit
 * transaction-local `app.bypass_rls` setting used by `withAdmin`.
 */
export const RLS_APP_ROLE = 'slotly_app';
export const RLS_TENANT_SETTING = 'app.business_id';
export const RLS_BYPASS_SETTING = 'app.bypass_rls';

export type TransactionOptions = {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

async function configureContext(
  tx: Prisma.TransactionClient,
  businessId: string | null,
): Promise<void> {
  // `SET LOCAL` and the third argument to `set_config` scope both settings to
  // this transaction, so pooled connections (including Neon's transaction-mode
  // pooler) cannot leak a tenant context to the next request.
  await tx.$executeRawUnsafe(`SET LOCAL ROLE ${RLS_APP_ROLE}`);
  if (businessId === null) {
    await tx.$queryRaw`
      SELECT set_config(${RLS_TENANT_SETTING}, '', true),
             set_config(${RLS_BYPASS_SETTING}, 'on', true)
    `;
    return;
  }
  await tx.$queryRaw`
    SELECT set_config(${RLS_TENANT_SETTING}, ${businessId}, true),
           set_config(${RLS_BYPASS_SETTING}, 'off', true)
  `;
}

async function runInContext<T>(
  client: PrismaClient,
  businessId: string | null,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  return client.$transaction(async (tx) => {
    await configureContext(tx, businessId);
    return run(tx);
  }, options);
}

/**
 * Runs a tenant-scoped unit of work. All queries on `tx` see only rows whose
 * business matches `businessId` (enforced by Postgres RLS, even if a query
 * omits an explicit `businessId` filter), and inserts/updates must belong to
 * the same tenant.
 */
export async function withTenant<T>(
  businessId: string,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  if (!businessId) throw new Error('withTenant requires a businessId');
  return runInContext(prisma, businessId, run, options);
}

/**
 * Runs an intentional cross-tenant/admin unit of work: login by email, public
 * slug/token lookup, provisioning, cron outbox draining, and rate-limit
 * cleanup. Never use this for ordinary tenant data access.
 */
export async function withAdmin<T>(
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  return runInContext(prisma, null, run, options);
}

/** Test/CLI variant of `withTenant` using a caller-supplied PrismaClient. */
export async function withTenantOn<T>(
  client: PrismaClient,
  businessId: string,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  if (!businessId) throw new Error('withTenantOn requires a businessId');
  return runInContext(client, businessId, run, options);
}

/** Test/CLI variant of `withAdmin` using a caller-supplied PrismaClient. */
export async function withAdminOn<T>(
  client: PrismaClient,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  return runInContext(client, null, run, options);
}
