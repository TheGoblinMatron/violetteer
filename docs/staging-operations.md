# Staging operations

Use the [staging shortcut](https://staging.violetteer.com/) for testers. It redirects to Azure on purpose. The F1 app can sleep. Keep the Microsoft allowlist in place. Use the [deployment guide](deployment.md) for provisioning, releases and the separate production approval gate.

For the [post-release browser check](cloud-handoff.md#ship-and-verify-staging) and [Microsoft session recovery](cloud-handoff.md#why-there-are-two-sign-ins), see the cloud handoff.

## Monitoring

[Staging health](../.github/workflows/staging-health.yml) runs every four hours at minute 17 UTC and on demand from Actions on main. It retries the database-backed health probe, checks the shortcut and verifies that an anonymous visitor cannot read the app. Over the previous five hours it checks for at least five HTTP 5xx responses, half-hour average database CPU at 85%, storage at 80%, or connections at 80% of capacity. Failed checks turn the Actions run red. Each operator should enable [Actions failure notifications](https://docs.github.com/en/account-and-profile/managing-subscriptions-and-notifications-on-github/setting-up-notifications/configuring-notifications) and confirm delivery. This is periodic detection. It does not page an on-call service or capture exception traces.

The [monitor template](../deploy/azure/monitor.bicep) is a separate staging-only deployment. Its identity has Monitoring Reader on the site and PostgreSQL server. It uses the protected staging environment's OIDC subject and `MONITOR_CLIENT_ID`. No customer queries, storage keys, log ingestion service or third-party uptime subscription are required.

To recreate the monitor after verifying the Azure subscription and staging resource names, run from the repo root with a reviewed Bicep CLI and an authorized Azure administrator.

```sh
set -eu
npm run azure:check
site=violet-g73apjkiojhdc
az deployment group what-if -g rg-violetteer-staging --template-file .deploy/monitor.json --parameters siteName="$site"
# Review the preview before applying.
client=$(az deployment group create -g rg-violetteer-staging --name staging-monitor --template-file .deploy/monitor.json --parameters siteName="$site" --query properties.outputs.clientId.value -o tsv)
test -n "$client"
gh variable set MONITOR_CLIENT_ID --repo violetteer/violetteer --env staging --body "$client"
```

## Incident checklist

1. Check **Actions → Verify Violetteer**, the most recent successful push, and **Staging health**. A superseded release can fail when a newer commit lands. Check the newer run before retrying. Compare the staging health response with the deployed SHA and check the runner is stopped with public access disabled outside migrations.

   ```sh
   curl -fsS -o /dev/null -w '%{http_code}\n' https://violet-g73apjkiojhdc.azurewebsites.net/healthz
   curl -fsSI https://violet-g73apjkiojhdc.azurewebsites.net/healthz | grep -i '^x-release:'
   az webapp list -g rg-violetteer-staging --query '[].[name,state,publicNetworkAccess]' -o table
   ```

2. **Availability or elevated errors.** Check F1 daily CPU quota, app startup, Key Vault references, PostgreSQL health, firewall egress entries and Azure Service Health. Never open PostgreSQL to all Azure IPs. Review sanitized errors only. Keep cookies, auth links, identity headers and connection strings out of issues. For sustained storage or connection pressure, inspect growth and the connection pool before increasing spend.
3. **Failed release.** Stop new staging releases by setting the repository variable `STAGING_ENABLED=false` and check any in-flight run separately. Confirm whether automatic rollback restored the previous image. If necessary, after approval restore the exact last healthy registry digest under the staging app's container settings. Check schema compatibility first. Verify the health header, login and one private collection before re-enabling releases. Keep production disabled.
4. **Failed migration.** Check the migration app logs and the run-specific result markers. If the runner was interrupted, disable public ingress first, stop it and restore its idle command from [the migration script](../deploy/azure/migrate.sh). Compare schema and Prisma history. Never rerun an ambiguous partial migration, reset the server or edit an applied migration. Use a reviewed forward repair and test it on disposable data.
5. **Data loss.** Pause writes and record a UTC restore point. With separate approval, restore PostgreSQL to a new isolated server inside the seven-day window. Recreate Entra mappings, verify runtime and migration permissions, validate row counts and ownership, then test the restored target before cutover. Retain the original until verification. For media, recover the affected soft-deleted blobs or container within seven days and check both image sizes with authorized and unrelated accounts. A restore can incur charges.
6. **Credential rotation or lockout.** Have a second authorized administrator verify the tenant, tester object IDs, Microsoft app registration and role assignments. Use the normal verified reset flow for application accounts. Rotate compromised keys in the provider and stage vault, refresh App Service references, verify delivery, then revoke the old key. Rotating the auth secret signs everyone out. Never disable the identity gate for recovery.

## Synthetic demo catalog

From the root, validate an operator-supplied synthetic fixture directory using `node scripts/staging-demo.ts /path/to/demo-photos.local`. It must contain the current 35-entry prompts.json and 35 numbered main/thumbnail WebP pairs. No local database export is needed. Keep these files out of Git. Test with `CATALOG_ROUTE_TESTS=1 DEMO_FIXTURES=/path/to/demo-photos.local node --test test/staging-demo.test.ts` on a machine with local PostgreSQL tools. This uses a temporary database and simulated storage.

For an explicitly authorized staging seed, use the same command with `--apply-staging` after checking the staging subscription, temporary single-IP access, staging DB admin group and media-container write access. Remove temporary access afterward. The tool targets only the configured staging host and database, ignores DATABASE_URL, inserts synthetic records transactionally and verifies every upload. It skips a matching existing set and stops on conflicting counts. Failed writes can leave unreferenced blobs. Retry with identical inputs so content-derived paths can be verified and reused. Never run the legacy reset scripts on Azure.

## Branded email cutover

Run `node scripts/check-mail-dns.ts` to check the public records for the default Resend return path. Compare them with [Resend Domains](https://resend.com/domains), including the exact DKIM key and regional MX. Preserve Porkbun inbound forwarding, the root SPF, DMARC and staging redirect. Verify delivery to **hello@violetteer.com**, the app's reply address.

Once Resend confirms the domain, store a domain-restricted sending-only staging key as `resend-api-key` in the staging Key Vault. Keep it out of Git, chat, shell history and Actions logs. Follow [the deployment guide](deployment.md) to set `useAzureMail=false` with the current image digest and existing staging settings. Review what-if before applying. Verify the resolved secret, sender, reply address, inbox placement, authentication headers and both link destinations with an approved test recipient. Restore Azure mail if any check fails. Leave production credentials separate.
