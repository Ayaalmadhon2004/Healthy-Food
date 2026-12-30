// `npx prisma db seed` wipes content before writing the sample data, and the same DATABASE_URL may
// point at the live site. Returns why it must not run, or null when it may.
export function seedRefusal({ users, appointments }, { argv = [], env = {} } = {}) {
  if (argv.includes("--force") || env.SEED_FORCE === "1") return null;
  if (users === 0 && appointments === 0) return null;
  return (
    `Refusing to seed: this database has ${users} user(s) and ${appointments} appointment(s), so it looks real. ` +
    "The full seed deletes kitchens, reservations, appointments, doctors, recipes, tips and favourites. " +
    "To update only recipes or doctors use --recipes-only or --doctors-only. " +
    "To wipe it anyway: SEED_FORCE=1 npx prisma db seed"
  );
}
