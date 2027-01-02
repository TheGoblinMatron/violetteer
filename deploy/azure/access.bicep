param principals string[]
param stage string
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: 'violet${uniqueString(resourceGroup().id)}'
}
var acrPull = '7f951dda-4ed3-4680-a7ca-43fe172d538d'
var acrPush = '8311e382-0749-4cb8-b61a-304f252e45ec'
resource grants 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for (principal, i) in principals: {
  scope: registry
  name: guid(registry.id, stage, string(i))
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', stage == 'staging' && i == 0 ? acrPush : acrPull)
    principalId: principal
    principalType: 'ServicePrincipal'
  }
}]
output loginServer string = registry.properties.loginServer
