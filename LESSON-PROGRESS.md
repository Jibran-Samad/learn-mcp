# Lesson progress

- **Step:** 04, sign-in (`step-04-auth/`). Steps 00 to 03 are finished and tagged.
- **Last piece finished:** instruction 7, part 1: the sign-in tables are in the real D1 database.
- **Comes next:** part 2, the learner makes the secret file `.dev.vars.deploy` (ignored by Git). Part 3, the first deploy with `--secrets-file`, then delete that file.
- **Why a file:** a new Worker can't be given a secret before its first deploy. Later changes use `npx cf workers secrets update BETTER_AUTH_SECRET`.
- **Ideas to check again:** none.
