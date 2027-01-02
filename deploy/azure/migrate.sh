#!/usr/bin/env bash
# Also usable during first setup by an operator with site and result container access.
set -euo pipefail
[[ $STAGE == staging || $STAGE == production ]] || exit 1
[[ $SITE =~ ^violet-[a-z0-9]+$ && $RELEASE_SHA =~ ^[a-f0-9]{40}$ ]] || exit 1
[[ $IMAGE =~ ^violet[a-z0-9]+\.azurecr\.io/violetteer@sha256:[0-9a-f]{64}$ ]] || exit 1
[[ $(az account show --query id -o tsv) == "$AZURE_SUBSCRIPTION_ID" ]] || exit 1
runner="https://management.azure.com/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/rg-violetteer-$STAGE/providers/Microsoft.Web/sites/$SITE-migrate"
api='api-version=2023-12-01'
run=$(openssl rand -hex 16)
command='node deploy/migrate.mjs'
configure() {
  az rest -m patch -u "$runner/config/web?$api" -o none --body \
    "$(jq -nc --arg fx "DOCKER|$IMAGE" --arg cmd "$1" '{properties:{linuxFxVersion:$fx, appCommandLine:$cmd}}')"
}
stop() { az rest -m post -u "$runner/stop?$api" -o none; }
trap 'stop && configure "$command"' EXIT
stop
configure "$command $run $STAGE $RELEASE_SHA"
az rest -m post -u "$runner/start?$api" -o none
echo "Waiting for migration $run"
for _ in {1..100}; do
  states=$(az storage blob list --account-name "${SITE/-/}" --auth-mode login --container-name migration-results \
    --prefix "$run/" --query '[].name' -o tsv)
  if grep -qx "$run/failed" <<< "$states"; then echo 'Migration failed'; exit 1; fi
  if grep -qx "$run/succeeded" <<< "$states"; then exit 0; fi
  sleep 10
done
echo 'No migration success marker before timeout'
exit 1
