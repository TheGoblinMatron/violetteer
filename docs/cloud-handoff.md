# Violetteer cloud handoff

**Staging is live. Production is off.** This snapshot was checked on 2027-01-02 UTC after [PR #57](https://github.com/violetteer/violetteer/pull/57) landed. [That release](https://github.com/violetteer/violetteer/actions/runs/53274910510) served `4ace1c0` and the signed-in catalog loaded after a normal reload. Always check the current release before making changes.

| Task                                     | Start here                                                                                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use the preview                          | [Staging](https://staging.violetteer.com/) redirects to [Azure](https://violet-g73apjkiojhdc.azurewebsites.net/). The Free plan can sleep.                             |
| Ship an application change               | [Verify Violetteer](https://github.com/violetteer/violetteer/actions/workflows/preview.yml) deploys successful pushes to `main` automatically.                         |
| Check a release or investigate a failure | [Staging health](https://github.com/violetteer/violetteer/actions/workflows/staging-health.yml) and the [incident checklist](staging-operations.md#incident-checklist) |
| Change infrastructure                    | [Deployment guide](deployment.md) and [subscription template](../deploy/azure/stack.bicep). Review a what-if first.                                                    |
| Prepare a launch                         | [Production checklist](#production-checklist). Leave production disabled until approved.                                                                               |

## What runs today

Both resource groups are in **West US 2**. Only the image registry is shared with a future production environment. Production has no resource group, GitHub environment or enabled release flag yet.

```mermaid
flowchart TD
  visitor[Invited tester] --> shortcut[staging.violetteer.com]
  shortcut -->|302| gate[App Service Entra sign-in]
  gate --> web[Express and React on Linux F1]
  web -->|Entra and TLS| db[(PostgreSQL 16)]
  web --> media[Private Blob media]
  web --> vault[Key Vault]
  web --> mail[Azure Communication Services email]
  main[GitHub Actions on main] -->|publish| registry[Azure Container Registry]
  registry -->|same image| runner[Temporary migration run on F1]
  runner -->|schema changes| db
  runner --> results[Private migration results]
  results -->|success required| release[Switch web image]
  registry --> release
  release --> web
```

- **Application** — `rg-violetteer-staging` contains the web app and a migration app on the same F1 plan. The app uses the restricted `violet_runtime` role. The runner uses `violet_migrator` and normally stays stopped with public ingress disabled. No separate migration hosting plan is needed.
- **Data** — PostgreSQL Flexible Server B1ms has 32 GiB and seven days of backups. Its public endpoint uses individual App Service outbound IP rules, Entra authentication and verified TLS. Password authentication is disabled. Media lives in a private Blob container. No live AVSA import. The staging demo has 100 synthetic plants and 35 AI photos. [Demo procedure](staging-operations.md#synthetic-demo-catalog)
- **Automation** — The GitHub `staging` environment accepts only the `main` branch. The release and monitoring jobs use distinct federated identities. The repository variable `STAGING_ENABLED=true` enables both. The [environment variables](deployment.md#one-time-setup-after-explicit-approval) include the site, registry, subscription, tenant and release client ID. The monitor also needs `MONITOR_CLIENT_ID`. The monitoring identity, deployed separately by [monitor.bicep](../deploy/azure/monitor.bicep), can read metrics on the app and database. The monitor runs every four hours. Confirm each operator receives GitHub failure notifications. The separate [media alerts](storage-and-rate-limits.md#rollout-and-incident-response) are defined in Bicep but were absent from the live group at handoff.
- **Cost** — `rg-violetteer-images` currently uses **Standard** registry capacity. The template and [base estimates](deployment.md#prelaunch-costs) assume Basic. Verify real usage and benefit expiry in Cost Management before changing tiers. The monthly subscription budget is $50 including the registry. The $50 staging budget overlaps it. Both send alerts and neither limits spending.

## Ship and verify staging

1. Open a PR against `main`. Require quality, tests, build and container checks. Review migration SQL for compatibility with the running app. Even a docs-only merge triggers a release.
2. Merge, then watch the **push** run in [Actions](https://github.com/violetteer/violetteer/actions/workflows/preview.yml). Running Verify manually only runs checks. The release publishes an image, runs pending migrations, switches the app, verifies the database-backed health response and tags the image `passed-<full commit SHA>`. A superseded release can stop safely. Check the newest run before retrying.
3. From a checkout with GitHub CLI, Azure CLI and Node 26, run these read-only checks after the release completes. Confirm the selected subscription is the intended one. A revision mismatch means the site has not caught up with the current branch or another change has landed.

   ```sh
   (
     set -eu
     repo=violetteer/violetteer
     export SITE=$(gh variable get SITE --repo "$repo" --env staging)
     export SUBSCRIPTION=$(gh variable get AZURE_SUBSCRIPTION_ID --repo "$repo" --env staging)
     test -n "$SITE" && test -n "$SUBSCRIPTION" || exit 1
     test "$(az account show --query id -o tsv)" = "$SUBSCRIPTION"
     expected=$(gh api "repos/$repo/commits/main" --jq .sha)
     served=$(curl -fsS -o /dev/null -w '%header{x-release}' "https://$SITE.azurewebsites.net/healthz")
     printf 'main %s\nsite %s\n' "$expected" "$served"
     test "$served" = "$expected"
     node deploy/azure/health.mts
     az webapp list -g rg-violetteer-staging --query '[].[name,state,publicNetworkAccess,siteConfig.linuxFxVersion]' -o table
     test "$(az webapp config show -g rg-violetteer-staging -n "$SITE-migrate" --query appCommandLine -o tsv)" = 'node deploy/migrate.mts'
   )
   ```

4. Check that the web app is running and the runner is stopped with public access disabled. Then **test a signed-in browser**. Open the shortcut, complete both sign-ins, browse the catalog, open your own collection and reload normally with another tab open. The monitor checks database readiness, anonymous denial, the shortcut and resource metrics. It cannot verify a tester’s Microsoft session or which app version their browser cached.

## Why there are two sign-ins

Microsoft Entra limits entry to invited testers. App Service checks the allowlist and [the server](../server/lib/runtime.ts) validates the Microsoft token. Inside that gate, Violetteer uses email/password or a passkey. Application roles, catalog grants, membership and Azure administration are separate. [Grant setup](deployment.md#staging-sign-in)

If the browser shows **Could not check your session** with only Retry, it may be running an older cached version of the app. A 403 can occur while health checks are green. Use [Microsoft sign-in for staging](https://violet-g73apjkiojhdc.azurewebsites.net/.auth/login/aad?post_login_redirect_uri=%2F) with the invited account. Save drafts before reloading. Check DevTools → Application → Service workers for a waiting update. Close old staging tabs after saving work and reopen the shortcut if needed. Avoid clearing site storage as a first step because it removes offline copies. Never share token-bearing URLs or request headers.

[The worker](../src/offline/worker.ts) verifies every shell file against its build before activating a complete update. Existing tabs keep their documents and drafts. An interrupted update leaves the previous offline copy available. If a fresh login still fails, check the tester object ID, tenant and app registration before changing any access policy.

## Infrastructure changes and private files

Routine merges do not apply Bicep. Run the [local checks](deployment.md#local-checks) and preview the subscription deployment with the actual private parameter file. Inspect changes to shared resources and alert recipients as well as the target stage.

- Keep the staging parameters in the primary checkout’s ignored `.deploy/staging.parameters.json`. This is machine-local and absent from fresh clones. Keep a protected backup with the operators. Never commit the file, deployment outputs, email hashes, credentials or login links. The [example](../deploy/azure/example.json) contains placeholders.
- Preserve `stage=staging`, `enableSite=true`, `enableGithub=true`, `useAzureMail=true`, `registrySku=Standard`, tester IDs, grant settings and the shared budget settings until intentionally changed. Do not rerun initial secret generation.
- **Refresh the image digest before every infrastructure deployment.** GitHub releases do not edit local files. Read `siteConfig.linuxFxVersion` above, verify the web image against the registry’s passed tag for the live commit, then set `imageSha256` to the 64 hex characters after `@sha256:`. A stale file can roll back the app. Follow the [provisioning guide](deployment.md#one-time-setup-after-explicit-approval) for new environments.
- On failure, follow [recovery steps](staging-operations.md#incident-checklist). An image rollback leaves database changes in place. A local synthetic restore was rehearsed. Azure point-in-time restore and Blob recovery still need an approved rehearsal.

## Production checklist

1. **Decide who can enter.** The current production template also requires Microsoft tester access. Public launch needs an explicit access decision. Keep staging restricted. Decide the nonprofit’s billing subscription and tenant before provisioning if possible.
2. **Finish mail.** Resend reported `violetteer.com` verified and the DNS checks passed. Azure Mail remains active and the staging Resend setting is empty. Confirm the `hello@violetteer.com` inbox, provision separate domain-restricted sending keys through each vault and follow the [cutover and delivery tests](staging-operations.md#branded-email-cutover). No new mail DNS records are currently expected.
3. **Provision separately after approval.** Use [GitHub protections](deployment.md#prepare-github-before-creating-azure-trust) and [bootstrap steps](deployment.md#one-time-setup-after-explicit-approval). The intended production profile is B1, private PostgreSQL, separate identities, database, storage, vault and 35-day database retention. Use a verified staging image and production-only credentials. Never copy the demo data.
4. **Prepare the domain cutover.** Porkbun parks `violetteer.com`. `www` forwards to the HTTPS apex. Keep the staging redirect and mail records. The template currently sets the Azure hostname as `FRONTEND_URL`. Configure the production hostname, certificate, canonical URL, authentication callbacks, passkey relying party and email links before public traffic. Give the DNS owner the actual production verification TXT and apex A values from App Service when available. Verify HTTPS and sign-in on the final domain.
5. **Enable promotion only when ready.** Set `PRODUCTION_ENABLED=true` after the protected production environment, second reviewer, identity and bootstrap are verified. Open [Promote staging to production](https://github.com/violetteer/violetteer/actions/workflows/promote.yml), choose `main` and **Run workflow**. No digest entry is needed. The reviewer approves the pinned image. If main or staging changes, retest and restart promotion. Verify the live revision and browser flow afterwards. [Release and rollback details](deployment.md#releases-and-recovery)
