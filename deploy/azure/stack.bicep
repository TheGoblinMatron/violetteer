targetScope = 'subscription'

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
@allowed(['TheGoblinMatron/violetteer', 'TheGoblinMatron@147907151/violetteer@873767403'])
param githubRepository string = 'TheGoblinMatron/violetteer'
param enableSite bool = false
param useAzureMail bool = false
@description('Create GitHub trust only after the corresponding environment has been protected.')
param enableGithub bool = false

// Both stages reconcile the same unfiltered subscription budget.
@minValue(1)
param subscriptionMonthlyBudget int = 50

resource budget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: 'violetteer-subscription-monthly'
  properties: {
    category: 'Cost'
    amount: subscriptionMonthlyBudget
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

@allowed(['Basic', 'Standard'])
@description('Use Standard only during a verified free Standard registry offer.')
param registrySku string = 'Basic'

resource images 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-violetteer-images'
  location: 'westus2'
}
module registry 'registry.bicep' = {
  name: 'registry-${stage}'
  scope: images
  params: { registrySku: registrySku }
}
resource target 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-violetteer-${stage}'
  location: 'westus2'
}
module app 'main.bicep' = {
  name: 'violetteer-${stage}'
  scope: target
  dependsOn: [registry]
  params: {
    budgetEmails: budgetEmails
    monthlyBudget: monthlyBudget
    budgetStart: budgetStart
    imageSha256: imageSha256
    entraClientId: entraClientId
    testerObjectIds: testerObjectIds
    stagingCatalogHashes: stagingCatalogHashes
    stagingCatalogGrantor: stagingCatalogGrantor
    pauseUploads: pauseUploads
    stage: stage
    productionRehearsal: productionRehearsal
    adminObjectId: adminObjectId
    adminName: adminName
    githubRepository: githubRepository
    enableSite: enableSite
    useAzureMail: useAzureMail
    enableGithub: enableGithub
  }
}
output registryHost string = registry.outputs.loginServer
output siteName string = app.outputs.siteName
output databaseHost string = app.outputs.databaseHost
output runtimeId string = app.outputs.runtimeId
output migratorId string = app.outputs.migratorId
output githubClientId string = app.outputs.githubClientId
