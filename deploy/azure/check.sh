#!/bin/sh
# Offline compilation only. Never sign in, restore modules or create resources.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p .deploy
export DOTNET_BUNDLE_EXTRACT_BASE_DIR="$PWD/.deploy/dotnet"
export BICEP_CLI_TELEMETRY_OPTOUT=1
compiler=${BICEP_CLI:-bicep}
if [ -z "${BICEP_CLI:-}" ] && [ -x .deploy/bin/bicep-osx-arm64 ]; then
  compiler=.deploy/bin/bicep-osx-arm64
fi
for template in registry access firewall main stack bootstrap-auth email monitor; do
  "$compiler" build "deploy/azure/$template.bicep" --no-restore --outfile ".deploy/$template.json"
done

# Keep the cost and isolation invariants visible even without an Azure account.
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const template = name => JSON.parse(readFileSync('.deploy/' + name + '.json', 'utf8'));
const stack = template('stack');
const { resources, variables } = template('main');
assert.equal(stack.parameters.subscriptionMonthlyBudget.defaultValue, 50);
assert.equal(stack.resources.budget.properties.filter, undefined);
assert.equal(stack.resources.budget.properties.timeGrain, 'Monthly');
assert.match(stack.resources.budget.properties.notifications, /50, 80, 100/);
assert.equal(stack.parameters.productionRehearsal.defaultValue, false);
assert.equal(stack.parameters.registrySku.defaultValue, 'Basic');
assert.equal(Object.values(resources).filter(r => r.type === 'Microsoft.Web/serverfarms').length, 1);
assert(!JSON.stringify(stack).includes('Microsoft.App/'));
assert.match(variables.dedicated, /'production'.*not.*productionRehearsal/);
assert.match(resources.plan.sku.name, /'dedicated'.*'B1'.*'F1'/);
assert.equal(resources.runner.properties.serverFarmId, resources.site.properties.serverFarmId);
assert.equal(resources.runner.properties.publicNetworkAccess, 'Disabled');
assert.notDeepEqual(resources.runner.identity, resources.site.identity);
assert.equal(resources.pg.properties.authConfig.passwordAuth, 'Disabled');
assert.match(resources.pg.properties.network, /dedicated.*Disabled.*Enabled/);
assert.match(resources.appFirewall.condition, /not.*dedicated/);
assert.match(resources.appFirewall.properties.parameters.addresses.value,/possibleOutboundIpAddresses/);
const {rules} = template('firewall').resources;
assert.equal(rules.properties.startIpAddress, rules.properties.endIpAddress);
assert.match(rules.condition, /not\(equals.*0\.0\.0\.0/);
console.log('Budget, plan, migration isolation and firewall checks passed.');
JS
