# Spice Jam

1. Fix obvious bugs without asking. Check for related problems and report any defaults you chose.
2. Ask before adding gameplay rules or restrictions the user didn’t request.
3. Work on a separate branch from the API revision reported by `X-Spice-Revision` at `https://api.bananatriangles.com/seed.js`. Recheck before deploying and integrate any newer work.
4. Deploy routine game changes to `api.bananatriangles.com` and verify them live. Follow the active API revision’s `deploy/README.md`. Get explicit approval for each release to `spice.bananatriangles.com`.
5. Keep new code modular. Put browser features in focused `client/` modules.
