import { respond } from "@solidjs/web";

/**
 * A mutation failure: the documented `{ ok: false, error }` result with an
 * explicitly empty revalidation declaration, so a rejected write never
 * invalidates every query on the page. The failure shape is assignable to
 * each mutation's result union while the success branch stays unreachable.
 */
export function fail(error: string): { ok: false; error: string } {
  return respond<{ ok: false; error: string }>(
    { ok: false, error },
    { revalidate: [] },
  );
}
