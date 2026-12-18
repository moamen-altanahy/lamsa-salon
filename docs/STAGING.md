# Staging

Staging is a second deployment of this same code with its own database, so a stranger can try the
application without touching the data the demo uses.

- **Branch.** `staging`. Every push to it deploys the staging project.
- **Project.** `lamsa-salon-staging` on the same host account, created by `scripts/provision-staging.mjs`,
  with `productionBranch` set to `staging`.
- **Database.** Its own hosted Postgres, created for staging only, written into the staging project's
  `DATABASE_URL`. Production and staging never share a database.
- **Why not a preview deployment.** A preview URL on the free plan answers 302 to the host's
  authentication, so a visitor without an account cannot open it. A staging project deploys as a
  production deployment and is therefore public.

## Check it

```bash
curl -s https://lamsa-salon-staging.vercel.app/api/health   # 200 without a login
curl -s https://lamsa-salon-staging.vercel.app/api/ops/status | jq .live
```

The row counts on staging must differ from production: that is the proof the databases are separate.

## A change on this branch

This file is the first real change on the branch. An empty commit does not trigger a deployment on
some hosts; a one-line change does.
