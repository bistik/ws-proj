// Parses a JSON response body, or null when the body is not valid
// JSON. This keeps a throw from leaving the handler. The action
// names the failed operation in the log.
export async function parseJsonBody<T>(
  res: Response,
  action: string,
): Promise<T | null> {
  try {
    return (await res.json()) as T
  } catch (error) {
    console.error(`${action} failed: the response body was not JSON`, error)
    return null
  }
}
