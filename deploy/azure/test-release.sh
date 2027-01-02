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
export FIXTURE_DIGEST=$DIGEST
export STAGE=production GITHUB_EVENT_NAME=workflow_dispatch
export log_file
log_file=$(mktemp)
trap 'rm -f "$log_file"' EXIT
docker() {
  case "$1" in
    build|tag) ;;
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
    "acr repository show"*) echo "${PASSED:-$DIGEST}" ;;
    *-migrate/config/web*ipSecurityRestrictionsDefaultAction*) echo "${DEFAULT_ACTION:-Deny}" ;;
    *-migrate*publicNetworkAccess*) ;;
    *-migrate/config/web*)
      [[ $* == *"$FIXTURE_DIGEST"* && $* == *"node deploy/migrate.mjs"* ]] || return 1 ;;
    *-migrate/stop*|*-migrate/start*) ;;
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
    *config/web*) echo "DOCKER|$REGISTRY/violetteer@sha256:previous" ;;
    *) return 1 ;;
  esac
}
export -f sh docker git sleep curl az
run() {
  : > "$log_file"
  env "$@" bash deploy/azure/release.sh >/dev/null
}
run
grep -q "$DIGEST" "$log_file"
[[ $(wc -l < "$log_file") -eq 1 ]] || exit 1
for failure in GITHUB_REPOSITORY=other/violetteer DEFAULT_ACTION=Allow PASSED=other HEAD_SHA=other JOB=Failed JOB=Running GITHUB_REF=refs/heads/topic DIGEST=invalid; do
  if run "$failure"; then exit 1; fi
  [[ ! -s $log_file ]] || exit 1
done
for failure in SERVED=other CODE=302; do
  if run "$failure"; then exit 1; fi
  [[ $(wc -l < "$log_file") -eq 2 ]] || exit 1
  tail -1 "$log_file" | grep -q previous
done
run STAGE=staging GITHUB_EVENT_NAME=push DIGEST=
tail -1 "$log_file" | grep -q "passed-$GITHUB_SHA"
if run STAGE=staging GITHUB_EVENT_NAME=push DIGEST= JOB=Failed; then exit 1; fi
if grep -q "passed-" "$log_file"; then exit 1; fi
echo 'Release promotion, refusal and rollback checks passed.'
