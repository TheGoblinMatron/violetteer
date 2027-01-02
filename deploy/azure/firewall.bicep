// Use the app plan’s published outbound addresses only. Never grant the 0.0.0.0 Azure-wide exception.
param serverName string
@minLength(1)
param addresses string[]

resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = {
  name: serverName
}

resource rules 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = [for address in addresses: if (!empty(address) && address != '0.0.0.0') {
  parent: pg
  name: 'app-${replace(address, '.', '-')}'
  properties: {
    startIpAddress: address
    endIpAddress: address
  }
}]
