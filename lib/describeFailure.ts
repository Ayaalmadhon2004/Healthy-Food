// A database error code (Prisma "P2010", Postgres "42P01"): letters and digits only, so no request text can leak in.
// https://regex101.com/?regex=%5E%5BA-Z0-9%5D%7B3%2C6%7D%24
const ERROR_CODE = /^[A-Z0-9]{3,6}$/;
// A driver adapter error kind ("TableDoesNotExist", "DatabaseNotReachable"): letters only.
// https://regex101.com/?regex=%5E%5BA-Za-z%5D%7B1%2C40%7D%24
const ERROR_KIND = /^[A-Za-z]{1,40}$/;

/** The parts of a Prisma error that are read here. With a driver adapter the database's code is under driverAdapterError. */
interface DatabaseErrorFields {
  code?: unknown;
  meta?: { code?: unknown; driverAdapterError?: { cause?: { originalCode?: unknown; kind?: unknown } } };
}

/** What went wrong, safe for the server log: error names, kinds and database codes, never messages or request values. */
export function describeFailure(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current instanceof Error; depth++) {
    const { code, meta } = current as DatabaseErrorFields;
    const adapter = meta?.driverAdapterError?.cause;
    const codes = [code, meta?.code, adapter?.originalCode].filter((c): c is string => typeof c === "string" && ERROR_CODE.test(c));
    // The kind tells apart failures that have no database code, such as an unreachable server.
    const kind = typeof adapter?.kind === "string" && ERROR_KIND.test(adapter.kind) ? [adapter.kind] : [];
    parts.push([current.name, ...codes, ...kind].join(" "));
    current = current.cause;
  }
  return parts.length ? parts.join(" <- ") : typeof error;
}
