// One-time bootstrap or explicit rotation only. Never include this in ordinary redeployments.
@secure()
@minLength(64)
param authSecret string

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: 'violet-${uniqueString(resourceGroup().id)}'
}
resource auth 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'auth-secret'
  properties: { value: authSecret }
}
