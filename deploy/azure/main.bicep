@minLength(1)
param budgetEmails string[]
@minValue(1)
param monthlyBudget int = 50
@description('First day of the initial deployment month at midnight UTC. Keep fixed on redeploy.')
param budgetStart string
@minLength(64)
@maxLength(64)
param imageSha256 string
param entraClientId string
@minLength(1)
param testerObjectIds string[]
param stagingCatalogHashes string[] = []
param stagingCatalogGrantor string = ''
param pauseUploads bool = false
@allowed(['staging', 'production'])
param stage string
@description('Opt into F1 and IP-restricted PostgreSQL for a synthetic production rehearsal only.')
param productionRehearsal bool = false
param adminObjectId string
param adminName string
@description('Repository portion of the GitHub OIDC subject, including immutable IDs where enabled.')
@allowed(['violetteer@376574086/violetteer@873767403'])
param githubRepository string = 'violetteer@376574086/violetteer@873767403'
param enableSite bool = false
param useAzureMail bool = false
@description('Create GitHub trust only after the corresponding environment has been protected.')
param enableGithub bool = false
var location = 'westus2'
var dedicated = stage == 'production' && !productionRehearsal
var prefix = '10.62'
var suffix = uniqueString(resourceGroup().id)
var siteName = 'violet-${suffix}'

module mail 'email.bicep' = if (useAzureMail) {
  name: 'staging-mail'
  dependsOn: [vault]
}

resource runtime 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'violet-${stage}-runtime'
  location: location
}
resource migrator 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'violet-${stage}-migrator'
  location: location
}
resource release 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'violet-${stage}-release'
  location: location
}
resource github 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = if (enableGithub) {
  parent: release
  name: 'github'
  properties: {
    audiences: ['api://AzureADTokenExchange']
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:${githubRepository}:environment:${stage}'
  }
}

module registry 'access.bicep' = {
  scope: resourceGroup('rg-violetteer-images')
  name: 'access-${stage}'
  params: {
    principals: [release.properties.principalId, runtime.properties.principalId, migrator.properties.principalId]
    stage: stage
  }
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: siteName
  location: location
  properties: {
    sku: { family: 'A', name: 'standard' }
    tenantId: tenant().tenantId
    enableRbacAuthorization: true
    enablePurgeProtection: true
    softDeleteRetentionInDays: 30
  }
}
resource secrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, runtime.id)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
    principalId: runtime.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource network 'Microsoft.Network/virtualNetworks@2024-05-01' = if (dedicated) {
  name: 'violetteer'
  location: location
  properties: {
    addressSpace: { addressPrefixes: ['${prefix}.0.0/16'] }
    subnets: [
      {
        name: 'app'
        properties: {
          addressPrefix: '${prefix}.1.0/24'
          delegations: [
            { name: 'app', properties: { serviceName: 'Microsoft.Web/serverFarms' } }
          ]
        }
      }
      {
        name: 'db'
        properties: {
          addressPrefix: '${prefix}.2.0/24'
          delegations: [
            { name: 'db', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }
          ]
        }
      }
    ]
  }
}
resource zone 'Microsoft.Network/privateDnsZones@2024-06-01' = if (dedicated) {
  name: 'private.postgres.database.azure.com'
  location: 'global'
}
resource link 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = if (dedicated) {
  parent: zone
  name: 'violetteer'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: { id: network.id }
  }
}
resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: siteName
  location: location
  sku: { name: 'Standard_B1ms', tier: 'Burstable' }
  properties: {
    version: '16'
    authConfig: { activeDirectoryAuth: 'Enabled', passwordAuth: 'Disabled', tenantId: tenant().tenantId }
    storage: { storageSizeGB: 32 }
    backup: { backupRetentionDays: stage == 'production' ? 35 : 7 }
    network: dedicated ? {
      publicNetworkAccess: 'Disabled'
      delegatedSubnetResourceId: '${network.id}/subnets/db'
      privateDnsZoneArmResourceId: zone.id
    } : { publicNetworkAccess: 'Enabled' }
  }
  dependsOn: [link]
}
resource db 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: 'violetteer_${stage}'
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}

resource administrator 'Microsoft.DBforPostgreSQL/flexibleServers/administrators@2024-08-01' = {
  parent: pg
  name: adminObjectId
  properties: {
    principalName: adminName
    principalType: 'Group'
    tenantId: tenant().tenantId
  }
}
var image = '${registry.outputs.loginServer}/violetteer@sha256:${imageSha256}'
var endpoint = '${pg.properties.fullyQualifiedDomainName}:5432/${db.name}'
// The migration process shares this stage's compute only. No ingress or web credentials.
resource runner 'Microsoft.Web/sites@2023-12-01' = {
  name: '${siteName}-migrate'
  location: location
  kind: 'app,linux,container'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${migrator.id}': {} }
  }
  properties: {
    publicNetworkAccess: 'Disabled'
    httpsOnly: true
    serverFarmId: plan.id
    virtualNetworkSubnetId: dedicated ? '${network.id}/subnets/app' : null
    siteConfig: {
      linuxFxVersion: 'DOCKER|${image}'
      appCommandLine: 'node deploy/migrate.mts'
      acrUseManagedIdentityCreds: true
      acrUserManagedIdentityID: migrator.properties.clientId
      alwaysOn: false
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      appSettings: [
        { name: 'WEBSITES_PORT', value: '8080' }
        { name: 'DEPLOY_ENV', value: stage }
        { name: 'DATABASE_URL', value: 'postgresql://violet_migrator@${endpoint}' }
        { name: 'MANAGED_IDENTITY_CLIENT_ID', value: migrator.properties.clientId }
        { name: 'AZURE_STORAGE_ACCOUNT', value: storage.name }
      ]
    }
  }
}
resource results 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: service
  name: 'migration-results'
  properties: { publicAccess: 'None' }
}
resource reporter 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: results
  name: guid(results.id, migrator.id)
  properties: {
    roleDefinitionId: blobContributor
    principalId: migrator.properties.principalId
    principalType: 'ServicePrincipal'
  }
}
resource observer 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: results
  name: guid(results.id, release.id)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1')
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
  }
}
resource runnerOperator 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: runner
  name: guid(runner.id, release.id)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'de139f84-1756-47ae-9be6-808fbbe84772')
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
  }
}
resource deployer 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: site
  name: guid(site.id, release.id)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'de139f84-1756-47ae-9be6-808fbbe84772')
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'violet${suffix}'
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    supportsHttpsTrafficOnly: true
    minimumTlsVersion: 'TLS1_2'
  }
}
resource service 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: true, days: 7 }
    containerDeleteRetentionPolicy: { enabled: true, days: 7 }
  }
}
resource media 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: service
  name: 'media'
  properties: { publicAccess: 'None' }
}

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: siteName
  location: location
  kind: 'linux'
  sku: { name: dedicated ? 'B1' : 'F1', capacity: 1 }
  properties: { reserved: true }
}
resource site 'Microsoft.Web/sites@2023-12-01' = {
  name: siteName
  location: location
  kind: 'app,linux,container'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${runtime.id}': {} }
  }
  dependsOn: [secrets]
  properties: {
    enabled: enableSite
    keyVaultReferenceIdentity: runtime.id
    httpsOnly: true
    serverFarmId: plan.id
    virtualNetworkSubnetId: dedicated ? '${network.id}/subnets/app' : null
    siteConfig: {
      linuxFxVersion: 'DOCKER|${image}'
      acrUseManagedIdentityCreds: true
      acrUserManagedIdentityID: runtime.properties.clientId
      alwaysOn: dedicated
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      healthCheckPath: dedicated ? '/healthz' : null
      appSettings: [
        { name: 'WEBSITES_PORT', value: '8080' }
        { name: 'WEBSITE_WARMUP_PATH', value: '/healthz' }
        { name: 'WEBSITE_WARMUP_STATUSES', value: '200' }
        { name: 'FRONTEND_URL', value: 'https://${siteName}.azurewebsites.net' }
        { name: 'DEPLOY_ENV', value: stage }
        { name: 'MANAGED_IDENTITY_CLIENT_ID', value: runtime.properties.clientId }
        { name: 'DATABASE_URL', value: 'postgresql://violet_runtime@${endpoint}' }
        { name: 'BETTER_AUTH_SECRET', value: '@Microsoft.KeyVault(VaultName=${vault.name};SecretName=auth-secret)' }
        { name: 'AZURE_MAIL_HOST', value: useAzureMail ? mail!.outputs.host : '' }
        { name: 'AZURE_MAIL_SENDER', value: useAzureMail ? mail!.outputs.address : '' }
        { name: 'AZURE_MAIL_KEY', value: useAzureMail ? '@Microsoft.KeyVault(VaultName=${vault.name};SecretName=email-delivery-key)' : '' }
        { name: 'RESEND_API_KEY', value: useAzureMail ? '' : '@Microsoft.KeyVault(VaultName=${vault.name};SecretName=resend-api-key)' }
        { name: 'AZURE_STORAGE_ACCOUNT', value: storage.name }
        { name: 'AZURE_TENANT_ID', value: tenant().tenantId }
        { name: 'AZURE_CLIENT_ID', value: entraClientId }
        { name: 'STAGING_CATALOG_HASHES', value: stage == 'staging' ? join(stagingCatalogHashes, ',') : '' }
        { name: 'STAGING_CATALOG_GRANTOR', value: stage == 'staging' ? stagingCatalogGrantor : '' }
        { name: 'AZURE_TESTER_IDS', value: join(testerObjectIds, ',') }
        { name: 'OVERRIDE_USE_MI_FIC_ASSERTION_CLIENTID', value: runtime.properties.clientId }
        { name: 'DISABLE_UPLOADS', value: string(pauseUploads) }
      ]
    }
  }
}

module appFirewall 'firewall.bicep' = if (!dedicated) {
  name: 'app-egress'
  params: {
    serverName: pg.name
    // F1 was observed using an address that appeared only in the possible set.
    addresses: union(
      split(site.properties.outboundIpAddresses, ','),
      split(runner.properties.outboundIpAddresses, ','),
      split(site.properties.possibleOutboundIpAddresses, ','),
      split(runner.properties.possibleOutboundIpAddresses, ',')
    )
  }
}

var blobContributor = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
resource writer 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: media
  name: guid(media.id, site.id, blobContributor)
  properties: {
    roleDefinitionId: blobContributor
    principalId: runtime.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource settings 'Microsoft.Web/sites/config@2023-12-01' = {
  parent: site
  name: 'slotConfigNames'
  properties: { appSettingNames: ['OVERRIDE_USE_MI_FIC_ASSERTION_CLIENTID'] }
}

resource auth 'Microsoft.Web/sites/config@2023-12-01' = {
  parent: site
  name: 'authsettingsV2'
  properties: {
    platform: { enabled: true }
    globalValidation: {
      requireAuthentication: true
      unauthenticatedClientAction: 'RedirectToLoginPage'
      redirectToProvider: 'azureactivedirectory'
      excludedPaths: ['/healthz']
    }
    identityProviders: {
      azureActiveDirectory: {
        enabled: true
        registration: {
          clientId: entraClientId
          clientSecretSettingName: 'OVERRIDE_USE_MI_FIC_ASSERTION_CLIENTID'
          openIdIssuer: '${environment().authentication.loginEndpoint}${tenant().tenantId}/v2.0'
        }
        login: { loginParameters: ['scope=openid profile email offline_access'] }
        validation: {
          defaultAuthorizationPolicy: { allowedPrincipals: { identities: testerObjectIds } }
        }
      }
    }
    login: { tokenStore: { enabled: true } }
    httpSettings: { requireHttps: true }
  }
}

resource budget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: 'violetteer-monthly'
  properties: {
    category: 'Cost'
    amount: monthlyBudget
    timeGrain: 'Monthly'
    timePeriod: { startDate: budgetStart }
    notifications: toObject([50, 80, 100], threshold => 'Actual${threshold}', threshold => {
      enabled: true
      operator: 'GreaterThanOrEqualTo'
      threshold: threshold
      thresholdType: 'Actual'
      contactEmails: budgetEmails
    })
  }
}

output origin string = 'https://${site.properties.defaultHostName}'
output siteName string = siteName
output runtimeId string = runtime.properties.principalId
output migratorId string = migrator.properties.principalId
output githubClientId string = release.properties.clientId
output databaseHost string = pg.properties.fullyQualifiedDomainName

// Alert on aggregate load even if each new account stays under its own limits.
// CPU covers the entire app, including decoding rejected images.
resource mediaContacts 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: 'violetteer-media'
  location: 'global'
  properties: {
    groupShortName: 'violetmedia'
    enabled: true
    emailReceivers: [for (address, i) in budgetEmails: {
      name: 'contact-${i}'
      emailAddress: address
      useCommonAlertSchema: true
    }]
  }
}

var mediaMetrics = [
  { metric: 'UsedCapacity', threshold: 20000000000, aggregation: 'Average' }
  { metric: 'Egress', threshold: 5000000000, aggregation: 'Total' }
  { metric: 'Ingress', threshold: 1000000000, aggregation: 'Total' }
  { metric: 'CpuTime', threshold: 900, aggregation: 'Total' }
]

resource mediaAlerts 'Microsoft.Insights/metricAlerts@2018-03-01' = [for item in mediaMetrics: {
  name: 'violetteer-${item.metric}'
  location: 'global'
  properties: {
    severity: 2
    enabled: true
    scopes: [item.metric == 'CpuTime' ? site.id : storage.id]
    evaluationFrequency: 'PT15M'
    windowSize: 'PT1H'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          name: 'HourlyLoad'
          criterionType: 'StaticThresholdCriterion'
          metricName: item.metric
          metricNamespace: item.metric == 'CpuTime' ? 'Microsoft.Web/sites' : 'Microsoft.Storage/storageAccounts'
          operator: 'GreaterThanOrEqual'
          threshold: item.threshold
          timeAggregation: item.aggregation
        }
      ]
    }
    actions: [{ actionGroupId: mediaContacts.id }]
  }
}]
