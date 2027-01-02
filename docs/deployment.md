# Violetteer on Azure

Start with the [cloud handoff](cloud-handoff.md) for live settings, release verification and launch status. See the [staging operations runbook](staging-operations.md) for monitoring, recovery, demo data and branded email.

Local development still uses `npm run dev`, local PostgreSQL and local media. Both Azure environments require invitation through Entra and a separate application login. A production deployment does not open public registration or authorize importing AVSA records. Use synthetic data in staging. Keep the legacy password file out of the image and repository.

See [storage and rate limits](storage-and-rate-limits.md#rollout-and-incident-response) for the upload pause switch, legacy measurement and Azure alerts.

## Staging sign-in

Keep `stagingCatalogHashes` and `stagingCatalogGrantor` in the private staging parameters when redeploying the stack. Supply the lowercase SHA-256 hex digest of each approved email address after trimming and lowercasing it, and the name of the person authorizing access. Treat the hashes as private. Both settings default to empty and production ignores them.

On the first verified sign-in, each matching account receives one year of full catalog access. This leaves membership and admin roles unchanged. Removing a hash stops future issuance. To end an existing grant, set its `revokedAt` through an authorized grant operation and retain the record to prevent reissuance.

If Azure rejects a session check with HTTP 401 or 403, the client tries [App Service token refresh](https://learn.microsoft.com/en-us/azure/app-service/configure-authentication-oauth-tokens#refresh-auth-tokens) once and repeats the session read on success. If refresh fails, sign in to Microsoft again.

## Architecture

[stack.bicep](../deploy/azure/stack.bicep) targets one subscription and one stage at a time. Use West US 2 for both. Each stage gets a dedicated resource group named `rg-violetteer-staging` or `rg-violetteer-production`. The only shared application infrastructure is a private container registry in `rg-violetteer-images`. Staging publishes images. Production can only pull them.

| Per environment            | Configuration                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Linux App Service          | Free F1 for staging, B1 for production by default. One app serves Express and Vite over HTTPS with an Entra allowlist. |
| PostgreSQL Flexible Server | PostgreSQL 16 B1ms, 32 GiB, Entra only, 7 days of backups in staging and 35 in production                              |
| Networking                 | F1 uses exact outbound IP firewall rules. B1 uses private DNS and separate app and database subnets.                   |
| Migrations                 | A second app on the same stage's plan, separate identity, ingress disabled between runs, 15 minute migration timeout   |
| Media                      | Separate LRS storage account, private media container, no account keys, seven days of blob and container soft deletion |
| Key Vault                  | Separate RBAC vault with purge protection and 30 days of soft deletion                                                 |
| Budget                     | 50 billing currency units per group per month by default, emails at 50%, 80% and 100%                                  |

## Prelaunch costs

Provision **staging only** first. Keep production automation disabled until you actually need the second environment. Each deployment targets one stage and never creates the other. To rehearse the production workflow cheaply, set `productionRehearsal` to `true` in the production parameters **before creating the server**. That uses a separate F1 plan and firewall-restricted server with the same approval gate. Use synthetic data. The default production profile keeps a dedicated Basic plan and private networking.

| Running in West US 2                   | Approximate monthly fixed cost at retail | With both eligible introductory offers |
| -------------------------------------- | ---------------------------------------: | -------------------------------------: |
| F1 staging only                        |                                      $21 |                                     $0 |
| F1 staging and F1 rehearsal            |                                      $37 |                                    $16 |
| F1 staging and dedicated B1 production |                                      $50 |                                    $29 |

Estimates assume 730 hours, a shared Basic registry at retail, one $12.41 database compute charge and $3.68 of database storage per environment. Dedicated production adds about $12.41 for hosting and $0.50 for private DNS. Allow extra for usage, media, backups, registry overages, vault operations, network traffic, external mail and taxes.

- Check the subscription's [free services](https://azure.microsoft.com/en-us/free/) before budgeting around them. The 12-month PostgreSQL allowance covers 750 B1ms hours, 32 GB of storage and 32 GB of backups per month across the subscription. The selected size qualifies when the account is eligible.
- If the subscription explicitly includes one free **Standard** registry, set `registrySku` to `Standard` for the initial registry and both stages. Schedule a reminder to switch back to Basic before the benefit expires and review stored image capacity. Basic is the cheaper default without credits.
- The single **subscription-wide** budget includes both stages, the registry and all other subscription spend. It defaults to 50 in billing currency and alerts both recipients at 50%, 80% and 100%. Use the same `subscriptionMonthlyBudget`, `budgetEmails` and fixed `budgetStart` in both parameter files because both deployments reconcile the same budget. The individual group budgets use `monthlyBudget`. Alerts do not stop spending.
- The [Free plan](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/azure-subscription-service-limits#app-service-limits) sleeps when idle and limits CPU to 60 minutes per app per day. Quota exhaustion can interrupt a release. It lacks Always On and [VNet integration](https://learn.microsoft.com/en-us/azure/app-service/overview-vnet-integration). No public custom domain or uptime guarantee is assumed.
- On F1 the server has a public address. Allowlist both apps’ current and possible outbound IPs as individual addresses. The F1 runner used a possible address outside the current set during staging bootstrap. These IPs can be shared with other customers. Both roles still require Entra tokens and verified TLS. Never add the Azure-wide firewall exception. Check actual rules after any plan change or recreation. Incremental deployments add new addresses without removing stale rules, so explicitly retire obsolete entries after review.
- Moving from a public rehearsal server to a VNet-injected server requires a separate migration or rebuild. Do not flip the switch on a populated server and assume an in-place network change. Rehearse recovery and add availability monitoring before launch.

## Identities

The core stack creates three managed identities per stage. The separate [monitor](../deploy/azure/monitor.bicep) adds a fourth read-only identity in staging. The web identity reads that vault, manages media in that container and uses the DML-only role `violet_runtime`. The migration identity uses `violet_migrator`, owns application objects and has no vault or media grant. Both can pull images. GitHub uses an environment-specific federated identity with Website Contributor scoped to the two sites, read access to the private migration results container and registry access. Anyone able to release arbitrary code effectively has access to that environment's application data. Protect workflow edits, main and the environments accordingly. No subscription Owner, role administration, database administrator or vault role goes to GitHub.

## Local checks

Use the [repository prerequisites](../CONTRIBUTING.md#local-setup). Supply a reviewed Bicep CLI on PATH, set `BICEP_CLI` or use the verified local macOS executable in `.deploy/bin/bicep-osx-arm64`. The Bicep check compiles the templates offline into ignored files.

```sh
npm run azure:check
npm run build
node scripts/test-azure-host.ts
CATALOG_ROUTE_TESTS=1 npm test
bash deploy/azure/test-release.sh
sh deploy/test-container.sh
```

The release script tests stub the cloud operations. The container test builds locally and uses disposable TLS PostgreSQL. It applies the full migration chain twice, checks runtime permissions and probes the protected origin.

For a provider preview only, verify the subscription first. The [example parameters](../deploy/azure/example.json) contain deliberately fake identities and a fake digest. Update the budget start to the first of the current UTC month before previewing. Never deploy the example.

```sh
az account show --subscription "$SUBSCRIPTION_ID" --query '{name:name,id:id,tenant:tenantId}'
az deployment sub what-if --subscription "$SUBSCRIPTION_ID" --location westus2 \
  --template-file .deploy/stack.json --parameters @deploy/azure/example.json stage=staging \
  --validation-level Provider
```

Repeat with `stage=production productionRehearsal=true` for the low-cost rehearsal or `stage=production` for the private launch profile. A successful preview cannot verify quotas, identity propagation, subnet connectivity, image availability or application login.

## Prepare GitHub before creating Azure trust

A repository administrator should protect main against direct pushes, require verification and review changes to deployments, workflows and migrations. In Settings → Environments create `staging` and `production`. Restrict both to the main branch only, exclude tags, disable bypass and require a second reviewer for production with self-review disabled. Ensure both operators can approve. Keep repository variables `STAGING_ENABLED` and `PRODUCTION_ENABLED` unset until each stage is ready.

The workflow uses [GitHub OIDC](https://docs.github.com/en/actions/reference/security/oidc) without Azure client secrets. Confirm the subject format before provisioning. Run `gh api repos/violetteer/violetteer/actions/oidc/customization/sub` and verify the immutable prefix. Staging expects `repo:violetteer@376574086/violetteer@873767403:environment:staging`. After a transfer, check the IDs again before updating the trust and both release guards. Set `enableGithub=true` in Bicep only after protecting the environment. Removing a parameter in an incremental deployment does not revoke an existing credential. Delete the federated credential explicitly to revoke trust.

## One-time setup after explicit approval

Provision staging first. Infrastructure changes stay under operator review. The workflow can release code but cannot provision the stack. Azure resource creation starts billing.

1. Confirm provider registrations, regional quota and permission to assign RBAC roles. Use a separate Entra security group for PostgreSQL administrators with MFA-protected human members. Keep the GitHub identities out of that group. Confirm Sara's subscription access separately.
2. Create `rg-violetteer-images` in West US 2 and deploy [registry.bicep](../deploy/azure/registry.bicep) at group scope. With a human AcrPush grant, publish a reviewed, tested Linux AMD64 bootstrap image from clean main. Keep the digest from the push. Use the same repository and registry as the workflow.

   ```sh
   sha=$(git rev-parse HEAD)
   tag="$REGISTRY/violetteer:$sha"
   docker build --platform linux/amd64 --build-arg RELEASE_SHA="$sha" -t "$tag" .
   sh deploy/test-container.sh "$tag"
   az acr login --subscription "$SUBSCRIPTION_ID" --name "${REGISTRY%%.*}"
   docker push "$tag"
   ```

3. Create a single-tenant Entra web app registration per stage. Copy the example into `.deploy/staging.parameters.json` or `.deploy/production.parameters.json`. Supply the registration client ID, tester object IDs in this tenant, admin group name and object ID, both budget emails, fixed budget start and the 64 hex digest characters without the prefix. Leave `enableSite` false for bootstrap. For production use the exact successful staging image. Preview again with those parameters. Only after approval apply with the same arguments using `az deployment sub create` in place of `az deployment sub what-if` and omit `--validation-level Provider`. Record the nonsecret outputs.
4. Add the web redirect URI `https://<siteName>.azurewebsites.net/.auth/login/aad/callback` and enable ID tokens. Follow [Microsoft's secretless App Service configuration](https://learn.microsoft.com/en-us/azure/app-service/configure-authentication-provider-aad#use-a-managed-identity-instead-of-a-secret). On the web app registration federate the runtime identity's principal ID as the subject with issuer `https://login.microsoftonline.com/<tenant-id>/v2.0` and audience `api://AzureADTokenExchange`. Bicep selects the runtime identity's client ID for the assertion. Keep this separate from GitHub trust.

   Initialize `auth-secret` once in the new vault through [bootstrap-auth.bicep](../deploy/azure/bootstrap-auth.bicep). Regenerating it invalidates sessions. From a trusted shell without tracing, after verifying the new group and subscription, run

   ```sh
   set -o pipefail
   openssl rand -hex 32 | tr -d '\n' | jq -Rs '{parameters:{authSecret:{value:.}}}' |
     az deployment group create --subscription "$SUBSCRIPTION_ID" -g "$GROUP" \
       --name bootstrap-auth --template-file .deploy/bootstrap-auth.json --parameters @/dev/stdin -o none
   ```

   Staging uses `useAzureMail=true`. [email.bicep](../deploy/azure/email.bicep) provisions a dedicated Azure-managed sender and stores its delivery key in the stage vault. No external DNS changes are required. The first staging delivery reached Gmail's spam folder. Check spam during signup. Treat the key as sensitive since it controls that Communication Services resource.

   **Before public launch** coordinate with the domain owner to verify DKIM and SPF for `violetteer.com`, provision a separate sending-only Resend key per environment in `resend-api-key`, then select `useAzureMail=false` for that environment. Check [Key Vault references](https://learn.microsoft.com/en-us/azure/app-service/app-service-key-vault-references), verify sender and reply-to addresses, and test inbox placement for verification and reset. Retire the old service only after confirming delivery. The default Resend provider requires its key and sends from `noreply@violetteer.com`. Never copy secrets or action links into deployment logs or Git.

5. For private production use an admin host connected to its VNet with private DNS. For F1 bootstrap, temporarily allow only the operator's exact public IP and remove that rule immediately after setup, including on failure. Use Azure CLI and psql with your OS trust bundle. Sign in as an admin group member and use the actual group display name, database host and managed identity **principal** IDs from this stage. Run once on the empty server. Verify each target before executing.

   ```sh
   export PGHOST="$DATABASE_HOST" PGUSER="$ADMIN_GROUP" PGSSLMODE=verify-full
   export PGSSLROOTCERT=/etc/ssl/certs/ca-certificates.crt
   (
     set -eu
     PGPASSWORD=$(az account get-access-token --subscription "$SUBSCRIPTION_ID" --resource-type oss-rdbms --query accessToken -o tsv)
     export PGPASSWORD
     psql -X -v ON_ERROR_STOP=1 -d postgres -v runtime="$RUNTIME_ID" -v migrator="$MIGRATOR_ID" -f deploy/azure/principals.sql
     psql -X -v ON_ERROR_STOP=1 -1 -d "violetteer_$STAGE" -f deploy/azure/roles.sql
   )
   ```

   [Entra principal mapping](https://learn.microsoft.com/en-us/azure/postgresql/security/security-manage-entra-users) binds the two roles to those identities. The grants assume a new database. Inspect existing ownership before any adoption or restore.

6. For bootstrap, use an operator with access to the migration site and Storage Blob Data Reader on this stage's `migration-results` container. Verify the active subscription and export `AZURE_SUBSCRIPTION_ID`, `STAGE`, `SITE` (the web site name), `IMAGE` (full registry path with `@sha256:…`) and `RELEASE_SHA` (the full commit baked into that image). Run `bash deploy/azure/migrate.sh` and verify success. Check Key Vault resolution and the Entra configuration. Reapply the reviewed stack with `enableSite=true` and the same image. Save this setting in the private parameters. On subsequent infrastructure changes always supply the currently deployed digest and enabled state to avoid resetting a release. Verify the release header at `/healthz`, anonymous denial, invited access, media and application login before enabling automation.
7. Set GitHub **environment variables** `AZURE_CLIENT_ID` from `githubClientId`, `SITE` from `siteName`, `REGISTRY` from `registryHost`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`. Do not use the Entra web registration client ID for GitHub. Set the corresponding **repository variable** `STAGING_ENABLED` or `PRODUCTION_ENABLED` to `true` only after that stage is ready.

## Releases and recovery

[Verify Violetteer](../.github/workflows/preview.yml) runs quality, disposable database, build and container checks. Pull requests cannot enter the release job. A successful push to main builds and tests a release image, publishes it and starts the [private migration app](../deploy/azure/migrate.sh) with that digest. The workflow temporarily admits only the current runner IPv4 address to the empty warmup endpoint and SCM. It sends an HTTPS request because a Free app can stay dormant after start. The runner checks the stage and baked revision and claims a fresh run ID in the private results container before executing Prisma. GitHub waits for that specific success marker, then disables ingress, stops the runner and clears the command arguments. An old marker cannot authorize another release. The runner shares the [existing plan](https://learn.microsoft.com/en-us/azure/app-service/overview-hosting-plans) and requires no Container Apps environment, load balancer or dedicated IPs. Only a successful execution permits switching the staging site. A 200 health response must show the expected commit and read the sync revision. Then the workflow publishes the passed tag and reports the digest.

To release, open **Actions → [Promote staging to production](../.github/workflows/promote.yml) → Run workflow** on `main`. No inputs are required. The other reviewer approves the production job in GitHub. **Verify Violetteer** remains safe to run for checks alone.

Promotion requires `PRODUCTION_ENABLED=true` and the protected production environment described above. The workflow repeats verification, reads the staging App Service image and checks its digest against the registry’s passed tag for the selected commit. It also checks the live staging health response for that commit. The approval job names the pinned digest. The [release script](../deploy/azure/release.sh) rechecks the main branch, passed tag and staging health before migration and again before switching production to that image. If main advances, wait for the new staging release, test it and start a new promotion.

Use additive, backward-compatible migrations while the prior app still serves traffic. Backfill separately and defer removals until the rollback window closes. Never edit applied migration files. A migration failure blocks the image switch. Inspect the migration app logs, the run ID in migration-results, Prisma history and the actual schema before a reviewed repair. Never reset a live database. The release workflow attempts to restore the previous image on readiness timeout. Cancellation or platform failures can require manually restoring the previous digest. Verify health again. Image rollback leaves database changes in place.

For data recovery, pause writes, restore PostgreSQL to a separate private server at the chosen point in time, validate identity mappings, grants and data, then deliberately cut over. Recover media independently within its soft-delete window. For nonprofit handoff, plan a separate reviewed redeployment and data transfer if the tenant changes. Recreate identities, vault values, access grants and GitHub trust and verify both environments before retiring anything.
