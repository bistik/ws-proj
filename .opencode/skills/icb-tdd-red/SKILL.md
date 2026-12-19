---
name: icb-tdd-red
description: Analyze a GitHub issue, create a feature or bugfix branch, and write failing tests for it (TDD red phase). Use when the user gives an issue number and asks for tests or TDD.
---

# icb-tdd-red (red phase)

The user gives you an issue number with this skill. Analyze the issue, create a
branch, and write failing tests. Then stop.

Scope rules:

- Do not implement the feature.
- Do not fix the bug.
- Do not change files under `src/`, `drizzle/`, or `wrangler.jsonc`.
- Do not push or open a pull request. Local commits are allowed.

Account rules:

- The file `.opencode/skills/config.json` is optional local configuration.
  It is not part of the repository. Read `commitAccount` and
  `commentAccount` from it when the file exists.
- Author each commit as `commitAccount`. Without the key, the repository
  git identity is the commit author.
- Post issue comments as `commentAccount`. Without the key, use the
  active `gh` account.
- Do not add a `Co-authored-by:` line to a commit message.

## Workflow

Do the steps in order.

### 1. Get the issue number

1. Read the number from the user prompt. Examples: `12`, `#12`, `issue 12`.
2. If the prompt has no number, ask the user. Do not guess.

### 2. Read the issue

1. Run this command from the repository root:

   ```txt
   gh issue view <number> --comments
   ```

2. Record the title, the body, and the comments.
3. Decide the issue type:
   - Bug: the issue reports wrong behavior of code that exists.
   - Feature: all other issues.

### 3. Create the branch

1. Build a short title from the issue title. Use kebab-case. Use at most four
   words.
2. Build the branch name:
   - Bug: `bugfix/issue-<number>-<short-title>`
   - Feature: `feat/issue-<number>-<short-title>`

   Example: issue 12 "Add bearer token support" gives
   `feat/issue-12-bearer-token`.

3. If the current branch is the issue branch, continue on it.
4. Otherwise check `git status`. If the work tree is not clean, stop and ask
   the user.
5. Switch to `main`. Create the issue branch from it. Switch to the issue
   branch.

### 4. Study the code

1. Find the app that the issue affects. The monorepo contains `apps/api` and
   `apps/admin`.
2. Read the files that relate to the issue.
3. For `apps/api`, also read these files:
   - `test/index.test.ts` — the test patterns.
   - `src/index.ts` — the routes.
   - `src/db/schema.ts` — the tables. Read it when the issue needs stored
     data.
4. For `apps/admin`, also read the related spec file under
   `src/tests/e2e/`.

### 5. Plan the tests

1. Turn each acceptance criterion into one test case.
2. Keep the test set small. Each test must cover a behavior that no other
   test covers.
3. Reuse helpers from existing test files when they exist.
4. For a bug, write one test that reproduces the wrong behavior from the
   issue.
5. Keep the list for the final report.

### 6. Write the tests

1. Put the tests in the test file named by the issue. If the issue names no
   file:
   - For `apps/api`, create `test/<topic>.test.ts`. Choose a short topic name
     from the feature. Do not add tests to `test/index.test.ts`.
   - For `apps/admin`, add the tests to the matching spec file under
     `src/tests/e2e/`, or create a new spec file.
2. Do not change an existing test unless the issue requires it.
3. If the affected app has no test runner, stop. Agree with the user on the
   test approach first.
4. Follow the patterns in `apps/api/test/index.test.ts`:
   - Import `env` from `cloudflare:test`.
   - Call the app with `app.request(...)`.
   - Send the `Origin` header. Use `http://localhost:3000`.
   - Copy the `jsonRequest` and `cookieHeader` helpers when you need them.
5. Write clear test names. Start each name with a verb.
6. Give each test one clear purpose.

### 7. Verify the red phase

1. Do not run the full suite. CI runs the full suite. Never run `pnpm test`
   with no test filter in this skill.
2. Run only the new tests from the affected app directory with a 3 minute
   limit:
   - For `apps/api`:

     ```txt
     timeout 180s pnpm exec vitest run <test-file>
     ```

   - For `apps/admin`:

     ```txt
     timeout 180s pnpm exec playwright test <spec-file> -g "<test-name-regex>"
     ```

   Do not put `--` between the command and the arguments. In Playwright, `--`
   stops option parsing and runs every test file.
3. If the command hits the 3 minute limit:
   - Stop the command when it is still in the background.
   - Kill the Playwright process and the dev servers for the project.
   - Find the processes on ports `3000` and `8787` with `ss -ltnp`. Kill the
     full process tree. Include the parent `pnpm` process.
   - Run the same test command one time again with the same 3 minute limit.
   - If it hits the limit again, stop and report to the user. Include the
     command, the timeout, and the process state. Do not retry again.
4. A timeout is not a valid red failure. Continue only after the command
   finishes and returns a test result.
5. Check the results of the new tests:
   - Each new test must fail.
   - Each failure must show the missing feature. Examples: status 404, a
     wrong response body, `no such table`.
   - A failure from a test mistake is not valid. Examples: syntax error, bad
     import, wrong helper use. Fix the test. Run only that test again.
6. Do not run old tests. Do not check that an old test still passes. CI
   runs the full suite.
7. If the issue prescribes guard tests, run only those guard tests.
8. If the issue needs a new table, the error `no such table` is a valid red
   failure. `pnpm db:generate` belongs to the green phase.

### 8. Commit the red phase

1. Read the commit account from `.opencode/skills/config.json` when the
   file exists. The key is `commitAccount`.
2. Check the git identity before the first commit:

   ```txt
   git config user.name
   git config user.email
   ```

   The commit author must match the commit account. Without a config
   file, the git identity must be set. If the check fails, stop and ask
   the user.

3. Commit only the test file on the issue branch.
4. Follow the repository commit style:

   ```txt
   Add failing tests for <short title> (#<number>)
   ```

5. Do not add a `Co-authored-by:` line or any other trailer to the commit
   message.
6. Keep the summary short. Use at most ten words, without the issue
   reference.

### 9. Report and stop

1. Build a concise report. Include only this content:
   - The branch name and the commit hash.
   - The test file and each new test name.
   - The failure message of each failing test.
   - Passing guard tests, when the issue prescribes them.
   - The next step: the user runs the skill `icb-tdd-green` or writes the
     feature.
2. Write the report to a temporary Markdown file under `/tmp/opencode/`.
   Use a list or a table. Do not repeat the issue body. Do not write the
   report file into the repository.
3. Check the active account. It must match `commentAccount`:

   ```txt
   gh auth status
   ```

4. If the active account does not match `commentAccount`, stop and ask
   the user. Do not post the comment with the wrong account. When the
   user agrees to a switch, run:

   ```txt
   gh auth switch --hostname github.com --user <commentAccount>
   ```

   Then run step 3 again.

5. Post the report as a comment on the issue:

   ```txt
   gh issue comment <number> --body-file <report-file>
   ```

6. If the post fails, give the report to the user in chat instead.
7. Give the user the comment link. The red phase is complete. Wait for
   the user.
