// Staging diagnostics only. The workflow has no database login or deployment role.
param siteName string
resource site 'Microsoft.Web/sites@2023-12-01' existing = { name: siteName }
resource database 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = { name: siteName }
resource reader 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'violet-staging-monitor'
  location: resourceGroup().location
}
resource github 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  name: 'github'
  parent: reader
  properties: {
    audiences: ['api://AzureADTokenExchange']
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:violetteer@376574086/violetteer@873767403:environment:staging'
  }
}
var role = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '43d0d8ad-25c7-4714-9337-8ba259a9fe05')
resource siteRead 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(site.id, reader.id, role)
  scope: site
  properties: {
    roleDefinitionId: role
    principalId: reader.properties.principalId
    principalType: 'ServicePrincipal'
  }
}
resource databaseRead 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(database.id, reader.id, role)
  scope: database
  properties: {
    roleDefinitionId: role
    principalId: reader.properties.principalId
    principalType: 'ServicePrincipal'
  }
}
output clientId string = reader.properties.clientId
