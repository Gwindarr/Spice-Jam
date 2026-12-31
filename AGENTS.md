# Spice Jam

1. Fix obvious bugs without asking. Check for related problems and report any defaults you chose.
2. Ask before adding gameplay rules or restrictions the user didn’t request.
3. Start each game task with `git spice start <task>`. Work in the separate branch and worktree it creates from the running API revision.
4. Commit the task and run `git spice deploy` there. The queue integrates concurrent work, tests and verifies API. Get explicit approval for every release to `spice.bananatriangles.com`.
5. Keep new code modular. Put browser features in focused `client/` modules.
