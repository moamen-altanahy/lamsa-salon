- URL: pending the first deploy
- Vercel project id: `prj_uLsylt7u26aI7CqN15RnRS2VAFKW`
- Production branch: `staging`
- Database: its own Neon project, `lamsa-salon-staging`

A push to `staging` deploys it. The deployment protection is cleared on this project on
purpose: a staging environment that answers 302 to Vercel Authentication is not something a
stranger can try, which is the point of having one.
