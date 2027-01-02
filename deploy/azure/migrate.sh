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
command='node deploy/migrate.mts'
configure() {
  az rest -m patch -u "$runner/config/web?$api" -o none --body \
    "$(jq -nc --arg fx "DOCKER|$IMAGE" --arg cmd "$1" '{properties:{linuxFxVersion:$fx, appCommandLine:$cmd}}')"
}
stop() { az rest -m post -u "$runner/stop?$api" -o none; }
# F1 doesn't boot a stopped container until an HTTP request arrives.
# Restrict the warmup endpoint and SCM to this runner before enabling access.
ip=$(curl -4fsS --max-time 10 https://api.ipify.org)
[[ $ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ && $ip != 0.0.0.0 ]] || exit 1
access() {
  az rest -m patch -u "$runner?$api" --body "$(jq -nc --arg access "$1" '{properties:{publicNetworkAccess:$access}}')" -o none
}
# A failed Azure request must not short-circuit the remaining cleanup.
secure_runner() {
  local failed=0
  access Disabled || failed=1
  stop || failed=1
  configure "$command" || failed=1
  return "$failed"
}
cleanup() {
  local status=$?
  if ! secure_runner; then
    echo 'Retrying migration runner cleanup' >&2
    sleep 3
    secure_runner || { echo 'Check migration runner state before retrying' >&2; exit 1; }
  fi
  exit "$status"
}
trap cleanup EXIT
access Disabled
stop
configure "$command $run $STAGE $RELEASE_SHA"
rule=$(jq -nc --arg ip "$ip/32" '{properties:{ipSecurityRestrictions:[{ipAddress:$ip,name:"warmup",priority:100,action:"Allow"}],ipSecurityRestrictionsDefaultAction:"Deny",scmIpSecurityRestrictionsUseMain:true}}')
az rest -m patch -u "$runner/config/web?$api" --body "$rule" -o none
[[ $(az rest -u "$runner/config/web?$api" --query properties.ipSecurityRestrictionsDefaultAction -o tsv) == Deny ]] || exit 1
access Enabled
az rest -m post -u "$runner/start?$api" -o none
for _ in {1..5}; do
  if curl -4fsS --max-time 90 "https://$SITE-migrate.azurewebsites.net/" | grep -qx OK; then break; fi
  sleep 5
done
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
