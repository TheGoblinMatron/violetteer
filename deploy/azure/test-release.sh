#!/usr/bin/env bash
# Test the orchestration with shell functions only. All external services are stubbed.
set -euo pipefail
cd "$(dirname "$0")/../.."
export GITHUB_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa GITHUB_REF=refs/heads/main
export GITHUB_REPOSITORY=violetteer/violetteer REGISTRY=violetfixture.azurecr.io SITE=violet-test
export AZURE_CLIENT_ID=test AZURE_SUBSCRIPTION_ID=test AZURE_TENANT_ID=test
export ACTIONS_ID_TOKEN_REQUEST_TOKEN=test ACTIONS_ID_TOKEN_REQUEST_URL=https://example.invalid/
export GITHUB_STEP_SUMMARY=/dev/null
export DIGEST=sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export FIXTURE_DIGEST=$DIGEST STAGING_SITE=violet-staging
export STAGE=production GITHUB_EVENT_NAME=workflow_dispatch
export log_file cleanup_log
cleanup_log=$(mktemp)
log_file=$(mktemp)
export GITHUB_OUTPUT
GITHUB_OUTPUT=$(mktemp)
trap 'rm -f "$cleanup_log" "$log_file" "$GITHUB_OUTPUT"' EXIT
docker() {
  case "$1" in
    build|tag) [[ $GITHUB_EVENT_NAME == push ]] ;;
    inspect) echo "$REGISTRY/violetteer@$FIXTURE_DIGEST" ;;
    push) echo "$2" >> "$log_file" ;;
    *) return 1 ;;
  esac
}
sh() { [[ $1 == deploy/test-container.sh ]]; }
git() { echo "${HEAD_SHA:-$GITHUB_SHA}"; }
sleep() { :; }
curl() {
  if [[ $* == *api.ipify.org* ]]; then echo 192.0.2.10
  elif [[ $* == *-migrate.azurewebsites.net* ]]; then echo OK
  elif [[ $* == *violet-staging.azurewebsites.net/healthz* ]]; then
    printf 'X-Release: %s\r\nstatus=%s\n' "${STAGING_SERVED:-$GITHUB_SHA}" "${STAGING_CODE:-200}"
  elif [[ $* == *healthz* ]]; then
    printf 'X-Release: %s\r\nstatus=%s\n' "${SERVED:-$GITHUB_SHA}" "${CODE:-200}"
  else
    echo '{"value":"test"}'
  fi
}
az() {
  case "$*" in
    login*|"account set"*|"acr login"*) ;;
    "account show"*) echo test ;;
    "acr repository show"*) echo "${PASSED-$FIXTURE_DIGEST}" ;;
    *-migrate/config/web*ipSecurityRestrictionsDefaultAction*) echo "${DEFAULT_ACTION:-Deny}" ;;
    *-migrate*publicNetworkAccess*Disabled*) record_cleanup disable ;;
    *-migrate*publicNetworkAccess*Enabled*) echo enabled >> "$cleanup_log" ;;
    *-migrate/config/web*)
      [[ $* == *"$FIXTURE_DIGEST"* && $* == *"node deploy/migrate.mts"* ]] || return 1
      if [[ $* == *'node deploy/migrate.mts"'* ]]; then record_cleanup idle; fi ;;
    *-migrate/stop*) record_cleanup stop ;;
    *-migrate/start*) ;;
    "storage blob list"*)
      local prefix
      prefix="$*"
      prefix=${prefix#*--prefix }
      prefix=${prefix%% *}
      case ${JOB:-Succeeded} in
        Succeeded) echo "${prefix}succeeded" ;;
        Failed) echo "${prefix}failed" ;;
        Running) echo "old/succeeded" ;;
      esac ;;
    *"rest -m patch"*) echo "$*" >> "$log_file" ;;
    *violet-staging/config/web*) echo "DOCKER|$REGISTRY/violetteer@${CONFIGURED:-$FIXTURE_DIGEST}" ;;
    *config/web*) echo "DOCKER|$REGISTRY/violetteer@sha256:previous" ;;
    *) return 1 ;;
  esac
}
record_cleanup() {
  grep -qx enabled "$cleanup_log" || return 0
  if [[ ${FAIL_ONCE:-} == "$1" ]] && ! grep -qx "$1" "$cleanup_log"; then
    echo "$1" >> "$cleanup_log"
    return 1
  fi
  echo "$1" >> "$cleanup_log"
  [[ ${FAIL_CLEANUP:-} != "$1" ]]
}
export -f sh docker git sleep curl az record_cleanup
run() {
  : > "$cleanup_log"
  : > "$log_file"
  : > "$GITHUB_OUTPUT"
  env "$@" bash deploy/azure/release.sh >/dev/null
}
inspect() {
  run STAGE=staging SITE="$STAGING_SITE" DIGEST= "$@"
}
inspect
[[ ! -s $log_file ]]
grep -qx "digest=$FIXTURE_DIGEST" "$GITHUB_OUTPUT"
grep -qx "site=$STAGING_SITE" "$GITHUB_OUTPUT"
for failure in PASSED= PASSED=invalid CONFIGURED=other STAGING_SERVED=other STAGING_CODE=503 DIGEST="$DIGEST" HEAD_SHA=other; do
  if inspect "$failure"; then exit 1; fi
  [[ ! -s $GITHUB_OUTPUT && ! -s $log_file ]]
done
run
grep -q "$DIGEST" "$log_file"
[[ $(wc -l < "$log_file") -eq 1 ]] || exit 1
for failure in STAGING_SITE= STAGING_SITE="$SITE" STAGING_SERVED=other STAGING_CODE=503 GITHUB_EVENT_NAME=push GITHUB_REPOSITORY=other/violetteer DEFAULT_ACTION=Allow PASSED=other HEAD_SHA=other JOB=Failed JOB=Running GITHUB_REF=refs/heads/topic DIGEST=invalid; do
  if run "$failure"; then exit 1; fi
  [[ ! -s $log_file ]] || exit 1
done
for failure in SERVED=other CODE=302; do
  if run "$failure"; then exit 1; fi
  [[ $(wc -l < "$log_file") -eq 2 ]] || exit 1
  tail -1 "$log_file" | grep -q previous
done
# A failed cleanup operation must not cancel the remaining safeguards or release the site.
for operation in disable stop idle; do
  run FAIL_ONCE="$operation"
  [[ $(grep -cx "$operation" "$cleanup_log") -eq 2 ]]
  if run JOB=Failed FAIL_ONCE="$operation"; then exit 1; fi
  [[ ! -s $log_file ]]
  if run FAIL_CLEANUP="$operation"; then exit 1; fi
  [[ ! -s $log_file ]]
  for required in disable stop idle; do
    grep -qx "$required" "$cleanup_log" || { echo "Skipped $required after $operation failed"; exit 1; }
  done
done
run STAGE=staging GITHUB_EVENT_NAME=push DIGEST=
tail -1 "$log_file" | grep -q "passed-$GITHUB_SHA"
if run STAGE=staging GITHUB_EVENT_NAME=push DIGEST= JOB=Failed; then exit 1; fi
if grep -q "passed-" "$log_file"; then exit 1; fi
echo 'Release promotion, refusal and rollback checks passed.'
