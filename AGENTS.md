# Project instructions

## Commit timestamps

- Apply this policy whenever creating, amending, rebasing, or pushing commits in this repository.
- On weekdays (Monday to Friday), both Git author and committer timestamps must be outside 09:00 (inclusive) to 17:00 (exclusive) EST. Saturdays and Sundays have no prohibited window; any time is allowed. EST means fixed UTC−05:00 year-round, including during daylight saving time, and the day of the week is the EST date of the instant.
- Choose timestamps that look natural across the commit sequence. Retain the original spacing where practical; avoid giving every commit the same time, clustering them at a fixed boundary, or applying a mandatory fixed shift.
- Keep timestamps in chronological order: each adjusted commit's author and committer dates must be later than the corresponding dates of its parents, including parents that are already published. Keep the committer date at or after the author date. Consider the surrounding history when choosing dates.
- Future timestamps are allowed, including dates after 17:00 EST on the current weekday or on a later day (any time on a weekend day). Use them when needed to satisfy the allowed hours and chronological order; do not wait to push solely because a commit is future-dated.
- A request to commit and push authorizes correcting timestamps on this task's unpushed commits before pushing; do not ask for this permission again.
- Before pushing, inspect both dates on every outgoing commit, converting the actual instants to UTC−05:00 instead of relying on the stored offset. Verify allowed hours and chronological order across the sequence and its parent boundary. Adjust this task's unpushed commits as a group when needed; keep existing dates where they satisfy all guardrails. Recheck after the final rewrite, since rebase and amend operations can reset committer dates.
- Explicitly control both author and committer dates when creating or rewriting commits. Capture original dates before rewriting to retain useful spacing. `git commit --date` alone does not set the committer timestamp; set `GIT_COMMITTER_DATE` as well.
- Timestamp-only amendments must preserve file contents, staged changes, commit messages, author identities, commit order, and merge structure. Do not accidentally include staged changes in an amendment.
- Do not rewrite published commits or other contributors' commits, or force-push, solely to enforce this policy. If any such outgoing commit violates the policy, explain the conflict before pushing.
- Report timestamp adjustments when completing a commit/push request. This policy changes Git metadata; it does not change the actual time work or a push occurs.

## Branches and pushing

- Committing and pushing directly to `main` is fine for this project. Don't create a feature branch or pull request unless the user asks for one.
- A push to `main` deploys to production (`.github/workflows/firebase-hosting-merge.yml`). That workflow runs the tests first and stops the deploy if any fail, but run `npm test` before pushing anyway, plus `npm run test:rules` when `firestore.rules` or `storage.rules` change.
- That push deploys hosting only. Deploy Cloud Functions with `firebase deploy --only functions`, rules with `firebase deploy --only firestore:rules,storage`, and infrastructure with `terraform apply` in `infra/` (see `infra/README.md`). None of these happens on its own, so a server-side fix protects nothing until it is deployed.

## Security

Anyone with a Google account can sign in, so treat everything a signed-in learner can reach as public. The likely attacker is someone scripting the app to run up costs, not someone stealing data. Check every change that adds or alters a callable, trigger, task, upload path, rule or response header against these rules before pushing it.

- Paid work started by learners: any code a non-admin's request or write can start that calls OpenAI, DeepL, Text-to-Speech or Whisper needs all of the following:
  - a per-user daily allowance (`readDailyAllowance` and `reserveAiAssessment` in `functions/src/shared/rateLimits.ts`);
  - a kill-switch check (`assertNotKilled` or `isKilled`);
  - size limits on the input;
  - an admin bypass.

  `firestore.rules` doesn't limit what learners write to their own documents, so triggers on `users/{uid}/...` must enforce these themselves.
- Client-chosen ids and paths: validate them (`isValidItemId` in `functions/src/shared/pendingUpload.ts`), and reject ids containing `/` in callables. For documents only the server writes, use `create()` or an existence check in a transaction rather than `set()`, so one request can't replace another's record or orphan its files.
- Shared data: a learner's request may write to shared documents (built-in content, `config/...`) only when the result is validated and can't be steered by the learner's input. See the translation cache in `functions/src/callables/translate.ts`. Otherwise keep shared writes admin-only.
- Uploaded files are hostile input. Parse them with scripting off (PDF.js `isEvalSupported: false`) and keep the parsers (`pdfjs-dist`, `music-metadata`, `ffmpeg-static`) patched. Run ffmpeg only through `toPlayableMp3` (`functions/src/shared/reencodeAudio.ts`), which limits it to local files and the demuxers of the accepted upload formats. Never base a limit that saves money on metadata the file states about itself.
- Admin checks: use `request.auth.token.admin` in callables, or `isAdmin()` in triggers and tasks. Never use a Firestore field a user can write. The client's `isAdmin` only decides what the UI shows.
- Rules: every new collection or Storage path needs its own `match` in `firestore.rules` or `storage.rules` and a test in `tests/rules/`. There is no catch-all, so anything unmatched stays denied; keep it that way.
- Learner data requests: learners email the admin to download or delete their data, and the admin runs `exportAccountData` / `deleteAccount` from Settings. Those tools find user data through `functions/src/shared/accountData.ts`. `functions/tests/accountCoverage.test.ts` fails when a rule stores learner data (`{userId}`) somewhere that file doesn't cover, so extend it instead of exempting the path. A new outside service that keeps learner data also needs a line in the privacy policy (`src/pages/legal/PrivacyPolicyPage.tsx`).
- Content-Security-Policy (`firebase.json`): add an external host only when a feature needs it, and to the narrowest directive. Never add `'unsafe-eval'` or an `'unsafe-inline'` script source.
- App Check enforcement for callables is set once, in `setGlobalOptions` in `functions/src/shared/firebase.ts`; don't override `enforceAppCheck` on individual functions.
- Dependencies:
  - Dependabot opens grouped update PRs every Saturday (`.github/dependabot.yml`), and CI runs the tests on them. Before merging, make sure CI passed; for a major version, read the changelog and try the affected feature.
  - When changing dependencies, run `npm audit --omit=dev` in the root and in `functions/`. Fix advisories in code that handles user input (uploads, parsers, rendering) first.
  - Merging a PR on GitHub creates commits dated at the merge, so follow the commit-timestamp policy when merging.

## Testing signed in

- Whenever you open the app in a browser (the built-in browser pane or Chrome), add `?devMute` to the first URL (e.g. `http://localhost:5173/dashboard?devSignIn&devMute`). App audio is disturbing for the user to hear while you test. It mutes every sound in that browser until `?devMute=off`, while playback still runs, so audio features stay testable (`src/lib/devMute.ts`, dev server only).
- To check a signed-in flow in the app, run `npm start` and open the local URL with `?devSignIn` (e.g. `http://localhost:5173/dashboard?devSignIn`). The app signs in as the shared test user `dev-test-user` ("Dev Tester"), with no password or Google account involved.
- The token comes from a dev-server-only endpoint (`scripts/lib/devSignInPlugin.ts`) that answers only local requests and needs `service-account.json` in the project root. It is not part of production builds or the phone preview.
- The test user reads and writes the production Firebase project, but only its own data under `users/dev-test-user`. Create, edit and delete custom items freely there, and clean up anything that would confuse later tests.
- The test user is deliberately not an admin. Never give it an admin claim, and don't use it for admin-only flows (built-in content edits, audio regeneration); those change shared production data.
- Signing in this way replaces any other account in that browser and clears its offline data, as a normal sign-out does.
