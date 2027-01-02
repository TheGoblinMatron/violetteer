// Dedicated to staging transactional email. No changes to external DNS.
var name = 'violet-${uniqueString(resourceGroup().id)}'
resource mail 'Microsoft.Communication/emailServices@2023-03-31' = {
  name: name
  location: 'global'
  properties: { dataLocation: 'United States' }
}
resource domain 'Microsoft.Communication/emailServices/domains@2023-03-31' = {
  parent: mail
  name: 'AzureManagedDomain'
  location: 'global'
  properties: {
    domainManagement: 'AzureManaged'
    userEngagementTracking: 'Disabled'
  }
}
resource sender 'Microsoft.Communication/communicationServices@2023-03-31' = {
  name: name
  location: 'global'
  properties: {
    dataLocation: 'United States'
    linkedDomains: [domain.id]
  }
}
output host string = sender.properties.hostName
output address string = 'DoNotReply@${domain.properties.mailFromSenderDomain}'

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: name
}
resource deliveryKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'email-delivery-key'
  properties: { value: sender.listKeys().primaryKey }
}
