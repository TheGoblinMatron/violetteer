#!/usr/bin/env bash
# Runs only inside a protected GitHub environment. No persistent cloud credentials.
set -euo pipefail
[[ $GITHUB_REPOSITORY == violetteer/violetteer && $GITHUB_REF == refs/heads/main ]] || exit 1
[[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ && $REGISTRY =~ ^violet[a-z0-9]+\.azurecr\.io$ && $SITE =~ ^violet-[a-z0-9]+$ ]] || exit 1
case "$STAGE:$GITHUB_EVENT_NAME" in
  staging:push|staging:workflow_dispatch) [[ -z ${DIGEST:-} ]] || exit 1 ;;
  production:workflow_dispatch)
    [[ ${DIGEST:-} =~ ^sha256:[0-9a-f]{64}$ && ${STAGING_SITE:-} =~ ^violet-[a-z0-9]+$ && $STAGING_SITE != "$SITE" ]] || exit 1 ;;
  *) exit 2 ;;
esac

current_main() {
  [[ $(git ls-remote --exit-code origin refs/heads/main | cut -f1) == "$GITHUB_SHA" ]] ||
    { echo "Refusing a superseded release"; exit 1; }
}
current_main
repo=$REGISTRY/violetteer
if [[ $GITHUB_EVENT_NAME == push ]]; then
  docker build --platform linux/amd64 --build-arg RELEASE_SHA="$GITHUB_SHA" -t "$repo:$GITHUB_SHA" .
  sh deploy/test-container.sh "$repo:$GITHUB_SHA"
fi

token=$(curl -fsS -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
  "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=api%3A%2F%2FAzureADTokenExchange" | jq -er .value)
echo "::add-mask::$token"
az login --service-principal -u "$AZURE_CLIENT_ID" --tenant "$AZURE_TENANT_ID" --federated-token "$token" -o none
unset token
az account set --subscription "$AZURE_SUBSCRIPTION_ID"
[[ $(az account show --query id -o tsv) == "$AZURE_SUBSCRIPTION_ID" ]] || exit 1
healthy() {
  local headers
  headers=$(curl -fsS --max-time 6 -D - -o /dev/null -w 'status=%{http_code}' "https://$1.azurewebsites.net/healthz") &&
    grep -qx 'status=200' <<< "$headers" &&
    tr -d '\r' <<< "$headers" | grep -iqx "x-release: $GITHUB_SHA"
}
passed_digest() {
  az acr repository show -n "${REGISTRY%%.*}" --image "violetteer:passed-$GITHUB_SHA" --query digest -o tsv
}
require_candidate() {
  current_main
  if [[ $STAGE == production ]]; then
    [[ $(passed_digest) == "$DIGEST" ]] && healthy "$STAGING_SITE" ||
      { echo "Staging changed or is unhealthy. Start a new promotion."; exit 1; }
  fi
}
if [[ $GITHUB_EVENT_NAME == push ]]; then
  az acr login --name "${REGISTRY%%.*}"
  docker push "$repo:$GITHUB_SHA"
  DIGEST=$(docker inspect --format '{{index .RepoDigests 0}}' "$repo:$GITHUB_SHA")
  DIGEST=${DIGEST##*@}
elif [[ $STAGE == staging ]]; then
  # Manual staging inspection ends before any migration or deployment.
  DIGEST=$(passed_digest)
fi
[[ $DIGEST =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
image="$repo@$DIGEST"
base="https://management.azure.com/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/rg-violetteer-$STAGE/providers"
config="$base/Microsoft.Web/sites/$SITE/config/web?api-version=2023-12-01"
previous=$(az rest -u "$config" --query properties.linuxFxVersion -o tsv)
[[ $previous == "DOCKER|$repo@sha256:"* ]] || exit 1
if [[ $STAGE == staging && $GITHUB_EVENT_NAME == workflow_dispatch ]]; then
  if [[ $previous != "DOCKER|$image" ]] || ! healthy "$SITE"; then
    echo "Staging must be healthy and serving the passed image for main."
    exit 1
  fi
  printf 'digest=%s\nsite=%s\n' "$DIGEST" "$SITE" >> "$GITHUB_OUTPUT"
  echo "Staging is serving $GITHUB_SHA at $DIGEST" >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
require_candidate
IMAGE=$image RELEASE_SHA=$GITHUB_SHA bash deploy/azure/migrate.sh
set_image() {
  az rest -m patch -u "$config" --body "$(jq -nc --arg fx "$1" '{properties:{linuxFxVersion:$fx}}')" -o none
}
require_candidate
set_image "DOCKER|$image"
for _ in {1..60}; do
  if healthy "$SITE"; then
    if [[ $STAGE == staging ]]; then
      docker tag "$repo:$GITHUB_SHA" "$repo:passed-$GITHUB_SHA"
      docker push "$repo:passed-$GITHUB_SHA"
    fi
    echo "Released $GITHUB_SHA to $STAGE at $DIGEST" | tee -a "$GITHUB_STEP_SUMMARY"
    exit 0
  fi
  sleep 10
done
echo "Readiness failed. Restoring previous image. Schema changes remain."
set_image "$previous"
exit 1
