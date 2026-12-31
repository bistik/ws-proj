---
name: icb-rev-amber
description: Review a pull request, check AGENTS.md rules, post concise comments, and approve the pull request when ready. Use when the user gives a pull request number and asks for a review.
---

# icb-rev-amber (code review)

The user gives you a pull request number. Review the pull request. Post one
concise review as `commentAccount`. Approve the pull request when it is ready.
Then stop.

Account rules:

- The file `.opencode/skills/config.json` is optional local configuration.
  It is not part of the repository. Read `commentAccount` from it when the
  file exists.
- Post review comments and approvals as `commentAccount`. Without the key,
  use the active `gh` account.
- Do not approve the pull request while a blocking issue remains.

Review rules:

- Always check the changes against `AGENTS.md` at the repository root and any
  `AGENTS.md` in a changed directory. Flag each violation.
- Require a screenshot for a visible UI change. A change is a UI change when it
  changes rendered markup, styles, text, layout, or client-side interaction.
  Count these paths as UI:
  - `apps/admin/src/routes/**`
  - `apps/admin/src/components/**`
  - `apps/admin/src/**/*.css`
  - `apps/xp/app/**`
  - `apps/xp/components/**`
  - `apps/xp/src/**` except tests and config
  Do not require a screenshot when the change only touches:
  - tests or test fixtures
  - Playwright configuration
  - `package.json` or lockfiles
  - workflows or documentation
  - server-only handlers, unless the diff changes visible output
  - `.opencode/skills/**`
  Check the pull request body and comments for an image when a screenshot is
  needed. If there is no image, post a blocking comment that asks for one.
  If the pull request has no visible UI change, state that no screenshot is
  needed.
- Screenshots must NEVER be committed to the repository. Attach the screenshot
  to the pull request body or a comment. If the diff commits a screenshot, post
  a blocking comment that asks for its removal.
- Keep every comment concise. State the problem, the condition, and the fix.
  Remove filler and praise.

## Review checklist

- Bugs: logic errors, wrong guards, missing edge cases, security problems,
  and broken error handling.
- Structure: codebase patterns, existing abstractions, and excessive nesting.
- Performance: only clear problems, such as N+1 queries or O(n²) on
  unbounded data.
- Behavior: flag each behavior change, especially an unexpected one.

Be certain before you flag an issue. Review only changed code. Read the full
changed files for context. Do not invent a hypothetical problem. Do not flag
style that the codebase accepts.

## Workflow

Do the steps in order.

### 1. Get the pull request number

1. Read the number from the user prompt. Examples: `12`, `#12`, `PR 12`.
2. If the prompt has no number, ask the user. Do not guess.

### 2. Read the pull request

1. Run these commands from the repository root:

   ```txt
   gh pr view <number> --json number,title,body,headRefName,headRefOid,author,comments,reviews
   gh pr diff <number>
   ```

2. Record the head commit SHA from `headRefOid`.
3. Find the screenshot in the body and comments, if one exists.

### 3. Gather context

1. List the changed files from the diff.
2. Read each changed file in full at the head commit. Use `git show
   <headRefOid>:<path>` when the current branch is not the pull request
   branch.
3. Read `AGENTS.md` at the repository root and any `AGENTS.md` in a changed
   directory. Read them at the head commit.
4. Check other conventions files when the repository has them, such as
   `CONVENTIONS.md` or `.editorconfig`.

### 4. Review the changes

1. Apply the review rules and the review checklist.
2. Build the inline comments. Give each comment a path, a line number on the
   RIGHT side, and a short body. State the severity when it is not clear.
3. Decide the review event:
   - Use `COMMENT` when a blocking issue exists, or when a UI change has no
     screenshot.
   - Use `APPROVE` when no blocking issue exists and the screenshot rule is
     satisfied. Minor comments are allowed with an approval.
4. Write a short review body. Summarize the result and the main issues.

### 5. Post the review

1. Write the review payload to `/tmp/opencode/pr-<number>-review.json`. Do not
   write it into the repository. Use this shape:

   ```json
   {
     "commit_id": "<headRefOid>",
     "event": "COMMENT",
     "body": "<short review summary>",
     "comments": [
       {
         "path": "<file-path>",
         "line": 12,
         "side": "RIGHT",
         "body": "<short comment>"
       }
     ]
   }
   ```

2. Read `commentAccount` from `.opencode/skills/config.json` when the file
   exists. Without the key, use the active `gh` account.
3. Check the active account:

   ```txt
   gh auth status
   ```

4. If the active account does not match `commentAccount`, stop and ask the
   user. When the user agrees to a switch, run:

   ```txt
   gh auth switch --hostname github.com --user <commentAccount>
   ```

   Then run step 3 again.

5. Post the review:

   ```txt
   gh api repos/{owner}/{repo}/pulls/<number>/reviews -X POST \
     --input /tmp/opencode/pr-<number>-review.json
   ```

   The `gh` tool fills `{owner}` and `{repo}` from the git remote.
6. If the POST fails, show the review text to the user in chat instead. Do not
   retry with another account.

### 6. Report and stop

1. Tell the user the pull request number.
2. State the result: approved, or commented without approval.
3. List each issue with its file and line. Keep the list short.
4. State when the screenshot rule blocked the approval.
5. Give the review URL from the response. If the POST failed, give the review
   text in chat.

Wait for the user.
