@allowed(['Basic', 'Standard'])
param registrySku string = 'Basic'

// One immutable release reference shared by the two environments.
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: 'violet${uniqueString(resourceGroup().id)}'
  location: 'eastus2'
  sku: { name: registrySku }
  properties: { adminUserEnabled: false }
}
output loginServer string = registry.properties.loginServer
