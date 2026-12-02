---
name: icb-tdd-green
description: Implement the code that makes the failing red-phase tests pass (TDD green phase). Use after the icb-tdd-red skill, when the user asks to "make it green" or to implement an issue.
---

# icb-tdd-green (green phase)

The red phase (skill `icb-tdd-red`) created failing tests for an issue. You now
write the code until each test passes.

Scope rules:

- Write the minimum code that makes the tests pass.
- Do not change, delete, or weaken a test.
- If a test seems wrong, stop and ask the user.
- Do not commit, push, or open a pull request.

## Workflow

Do the steps in order.

### 1. Find the work

1. Read the issue number from the user prompt.
2. If the prompt has no number, read the branch name. Formats:
   `feat/issue-<number>-<short-title>` and
   `bugfix/issue-<number>-<short-title>`.
3. If both fail, ask the user. Do not guess.

### 2. Confirm the red phase

1. Run the suite from the affected app directory:

   ```txt
   pnpm test
   ```

2. Record each failing test.
3. If each test passes, stop and report. The green phase has no work.

### 3. Read the issue

1. Run this command from the repository root:

   ```txt
   gh issue view <number> --comments
   ```

2. Read the test file from the red phase. The tests tell you what to build.

### 4. Implement

1. Write the minimum code that makes one test pass.
2. Run the suite after each change.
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

### 6. Report and stop

Give the user this report:

1. The issue number and title.
2. Each file you changed. State the purpose in a few words.
3. The test result: all tests pass.
4. The next step: the user reviews the code, then commits and opens a pull
   request.

The green phase is complete. Wait for the user.
