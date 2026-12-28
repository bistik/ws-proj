/**
 * Shared HTTP error helper.
 *
 * Every error response uses the same JSON body: { "error": "<message>" }.
 * A client can parse every error body as JSON. This includes the 401 and
 * 404 responses of the worksheets API.
 */

import { HTTPException } from "hono/http-exception";

// Build an HTTPException with a JSON error body.
export function httpError(
  status: 400 | 401 | 403 | 404 | 409 | 502,
  message: string,
) {
  return new HTTPException(status, {
    res: Response.json({ error: message }, { status }),
  });
}
