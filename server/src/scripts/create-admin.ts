import { connectDatabase, disconnectDatabase } from '../config/db';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { User } from '../models/User';
import { email as emailSchema, password as passwordSchema, phone as phoneSchema } from '../validators/common';

/**
 * Bootstraps (or promotes) a platform administrator.
 *
 * The demo seed is not safe to run against production, which would otherwise
 * leave a fresh deployment with no account able to open /admin. This is the
 * supported way to create the first super admin:
 *
 *   ADMIN_EMAIL=ops@example.in ADMIN_PHONE=9876543210 \
 *   ADMIN_PASSWORD='...' npm run create-admin
 *
 * or, in a container:
 *
 *   node dist/scripts/create-admin.js --email ... --phone ... --password ...
 *
 * Prefer the environment variables: a password passed as an argument is
 * recorded in shell history and process listings. Re-running with the same
 * email promotes that account and resets its password, so a lost bootstrap
 * credential is recoverable without editing the database by hand.
 */

const DOCUMENTED_DEFAULT = 'Admin@1234';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : undefined;
}

async function main() {
  const role = (arg('role') ?? 'super_admin') as 'admin' | 'super_admin';
  if (role !== 'admin' && role !== 'super_admin') {
    throw new Error('--role must be "admin" or "super_admin"');
  }

  const password = arg('password') ?? process.env.ADMIN_PASSWORD ?? '';
  if (password === DOCUMENTED_DEFAULT) {
    throw new Error('Refusing to use the documented default password. Choose a strong ADMIN_PASSWORD.');
  }

  const parsed = {
    email: emailSchema.parse(arg('email') ?? process.env.ADMIN_EMAIL ?? ''),
    phone: phoneSchema.parse(arg('phone') ?? process.env.ADMIN_PHONE ?? ''),
    password: passwordSchema.parse(password),
  };
  const firstName = arg('first-name') ?? process.env.ADMIN_FIRST_NAME ?? 'Platform';

  if (!env.MONGODB_URI) throw new Error('MONGODB_URI is required');

  await connectDatabase();

  const byEmail = await User.findOne({ email: parsed.email }).select('+passwordHash');
  if (byEmail) {
    // Promote in place; never touch the phone number (it is unique and may
    // already be verified on this account).
    byEmail.role = role;
    byEmail.passwordHash = parsed.password; // hashed by the pre-save hook
    byEmail.isActive = true;
    byEmail.isVerified = true;
    byEmail.isPhoneVerified = true;
    byEmail.deletedAt = undefined;
    await byEmail.save();
    console.log(`Updated existing account ${parsed.email} to role ${role}`);
    return;
  }

  const phoneTaken = await User.exists({ phone: parsed.phone });
  if (phoneTaken) {
    throw new Error(`Phone ${parsed.phone} already belongs to another account; pass a different --phone`);
  }

  await User.create({
    email: parsed.email,
    phone: parsed.phone,
    passwordHash: parsed.password,
    role,
    profile: { firstName },
    isVerified: true,
    isPhoneVerified: true,
  });

  console.log(`Created ${role} ${parsed.email}`);
}

main()
  .catch((err) => {
    logger.error('Admin bootstrap failed', { err: (err as Error).message });
    console.error(`\n${(err as Error).message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase().catch(() => undefined);
  });
