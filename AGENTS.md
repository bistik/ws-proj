# Agent Rules

These rules apply to all agent work in this repository. They come from
the review of PR #13.

## SQL migration files

The files in `apps/api/drizzle/` are migration files. Wrangler and the
vitest plugin split the SQL by semicolons. The `--> statement-breakpoint`
marker is only a comment for both runners.

- Never rename a migration file after it applies to a database.
  Wrangler tracks D1 migrations by file name. A rename makes Wrangler
  apply the same migration again.
- Do not keep a standalone `--> statement-breakpoint` line in a
  migration file. Put the marker at the end of the statement line, or
  remove it.
- Keep an empty line between statements for readability.

## Code comments

- Keep a function-level or top-level comment to at most 3 lines.
- Write a shorter comment when the code is clear without it.
