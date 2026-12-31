---
name: icb-tdd-green
description: Implement the code that makes the failing red-phase tests pass, then commit, push, and open a pull request (TDD green phase). Use after the icb-tdd-red skill, when the user asks to "make it green" or to implement an issue.
---

# icb-tdd-green (green phase)

The red phase (skill `icb-tdd-red`) created failing tests for an issue. You now
write the code until each test passes. Then you commit, push, and open a pull
request.

Scope rules:

- Write the minimum code that makes the tests pass.
- Do not change, delete, or weaken a test.
- If a test seems wrong, stop and ask the user.

Account rules:

- The file `.opencode/skills/config.json` is optional local configuration.
  It is not part of the repository. Read `commitAccount`,
  `pullRequestAccount`, and `commentAccount` from it when the file exists.
- Author each commit as `commitAccount`. Without the key, the repository
  git identity is the commit author.
- Do not add a `Co-authored-by:` line to a commit message.
- Create the pull request and edit its body with the GitHub account
  `pullRequestAccount`. Without the key, use the active `gh` account.
- Post the pull request comments with the GitHub account
  `commentAccount`. Without the key, use the pull request account.
- The squash merge writes the pull request author as the commit author
  on `main`. Never use an agent account for the pull request create.

## Workflow

Do the steps in order.

### 1. Find the work

1. Read the issue number from the user prompt.
2. If the prompt has no number, read the branch name. Formats:
   `feat/issue-<number>-<short-title>` and
   `bugfix/issue-<number>-<short-title>`.
3. If both fail, ask the user. Do not guess.

### 2. Accept the red phase

This step saves time. Run only the changed tests. The full suite is too
slow, especially the end-to-end tests. Step 5 runs the full suite once.

1. List the test files that the red phase added or modified. Run this
   command from the repository root:

   ```txt
   git diff --name-only main...HEAD -- 'apps/api/test' 'apps/admin/src/tests'
   ```

2. Run only those test files from the affected app directory:

   ```txt
   pnpm test <test-files>
   ```

3. Record the tests that fail. The solution work must make each failing
   test pass.
4. A test may pass. The red phase may rewrite a test to remove
   duplication or change test data. Do not stop for a passing test.

### 3. Read the issue

1. Run this command from the repository root:

   ```txt
   gh issue view <number> --comments
   ```

2. Read the test file from the red phase. The tests tell you what to build.

### 4. Implement

1. Write the minimum code that makes one failing test pass.
2. Run the tests from step 2 after each change. Do not run the full
   suite in this step.
3. For `apps/api`, follow the project structure:
   - Add routes in `src/index.ts`.
   - Add tables in `src/db/schema.ts` when a test fails with `no such table`.
   - Run `pnpm db:generate` after a schema change. The test setup applies the
     new migration automatically.

### 5. Verify the green phase

1. Run the full suite from the affected app directory:

   ```txt
   pnpm test
   ```

2. Each test must pass. Old and new.
3. If a test still fails, continue with step 4.
4. You may refactor the new code. Run the suite after each refactor.

### 6. Commit

1. Read the commit account from `.opencode/skills/config.json` when the
   file exists. The key is `commitAccount`.
2. Check the git identity before the commit:

   ```txt
   git config user.name
   git config user.email
   ```

   The commit author must match the commit account. Without a config
   file, the git identity must be set. If the check fails, stop and ask
   the user.

3. Commit all changes on the issue branch.
4. Follow the repository commit style:
   - Feature: `Add <short title> (#<number>)`
   - Bug fix: `Fix <short title> (#<number>)`
5. Do not add a `Co-authored-by:` line or any other trailer to the commit
   message.
6. Keep the summary short. Use at most ten words, without the issue
   reference.

### 7. Push and open the pull request

1. Push the branch to `origin`.
2. Read the pull request account from `.opencode/skills/config.json`
   when the file exists. The key is `pullRequestAccount`.
3. Make sure `gh` uses the pull request account:

   ```txt
   gh auth status
   ```

   Without a config file, use the active `gh` account. If the active
   account is not the pull request account, switch to it:

   ```txt
   gh auth switch --hostname github.com --user <pullRequestAccount>
   ```

4. Open the pull request:

   ```txt
   gh pr create --base main --title "<title>" --body "<body>"
   ```

5. The title repeats the commit summary without `(#<number>)`.
6. The body contains a short change summary, the test names, and
   `Closes #<number>`.
7. Post each pull request comment with the comment account. Read
   `commentAccount` from `.opencode/skills/config.json` when the file
   exists. Without the key, use the pull request account. Switch to it
   before you post:

   ```txt
   gh auth switch --hostname github.com --user <commentAccount>
   ```

### 8. Attach a screenshot for UI changes

Skip this step when the change has no visible UI. Switch `gh` back to
the pull request account first. The upload and the body edit are pull
request work.

1. Detect a UI change: the change affects `apps/admin`, or it changes any
   visible page, dialog, or component.
2. Start the dev server of the affected app. `apps/admin` runs with
   `pnpm dev` on port 3000. Start the API too (`apps/api`, `pnpm dev`, port
   8787) when the page needs it. To use a test account, start the isolated
   E2E servers instead: `pnpm --filter api e2e:prepare`, then
   `pnpm --filter api dev:e2e` on port 8788, and `pnpm --filter admin dev:e2e`
   on port 3100. Do not create test accounts in the development database.
3. Install a headless browser:

   ```txt
   pnpm dlx playwright install chromium
   ```

4. Take a screenshot of the page that shows the change. Save it under
   `/tmp/opencode`:

   ```txt
   pnpm dlx playwright screenshot --viewport-size=1280,800 \
     --wait-for-timeout=2000 "<url>" /tmp/opencode/screenshot-<number>.png
   ```

5. If sign-in blocks the page, create a test account through the isolated E2E
   sign-up API at `http://localhost:8788` and load the session with Playwright
   storage state. Take the screenshot from `http://localhost:3100`. If this
   fails, stop and ask the user.
6. Upload the screenshot to GitHub. The endpoint needs the repository id
   as a query parameter. A plain POST to `github.com/user-attachments/assets`
   fails with an error page or 422. Use `uploads.github.com`:

   ```txt
   REPOSITORY_ID=$(gh api repos/{owner}/{repo} --jq .id)
   curl -sS \
     "https://uploads.github.com/user-attachments/assets?name=screenshot-<number>.png&content_type=image/png&repository_id=$REPOSITORY_ID" \
     -X POST \
     -H "Authorization: Bearer $(gh auth token)" \
     -H "Accept: application/json" \
     --data-binary @/tmp/opencode/screenshot-<number>.png
   ```

   The response JSON contains `url`.

7. Add the image to the pull request body:

   ```txt
   ![issue <number>](<url>)
   ```

   Update the body with the REST API. Do not use `gh pr edit`:

   ```txt
   gh api repos/{owner}/{repo}/pulls/<pr-number> -X PATCH -f body="<new body>"
   ```

   The `gh` tool fills `{owner}` and `{repo}` from the git remote.

8. Verify the image. The command must print 200:

   ```txt
   curl -sS -o /dev/null -w "%{http_code}" -L \
     -H "Authorization: Bearer $(gh auth token)" "<url>"
   ```

9. If the status is not 200, upload again. If it fails again, remove the image
   link from the body and tell the user.

### 9. Report and stop

Give the user this report:

1. The issue number and title.
2. The commit hash.
3. The pull request URL.
4. The test result: all tests pass.
5. The screenshot URL. State when the change has no visible UI.

The green phase is complete. Wait for the user.
