/** Minimal shape of a PostgREST / Postgres error. */
export type DbError = { code?: string | null; message?: string | null; details?: string | null } | null | undefined;

export function isUniqueViolation(error: DbError, constraint?: string) {
  if (error?.code !== "23505") return false;
  return constraint ? `${error.message ?? ""} ${error.details ?? ""}`.includes(constraint) : true;
}

/** True when a custom exception raised in our SQL functions/triggers matches `name`. */
export function isAppError(error: DbError, name: string) {
  return Boolean(error?.message && error.message.includes(name));
}
