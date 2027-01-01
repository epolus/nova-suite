@description('Azure region')
param location string = resourceGroup().location

@description('Name prefix')
param name string = 'nova'

@description('Published image tag, for example 0.1.9')
param novaTag string = '0.1.9'

@description('Container Apps environment resource ID')
param environmentId string

@description('Managed Postgres host')
param postgresHost string

@description('Redis host')
param redisHost string

@description('Storage account name')
param storageAccount string

resource engine 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${name}-engine'
  location: location
  properties: {
    managedEnvironmentId: environmentId
    configuration: {
      ingress: {
        external: false
        targetPort: 4000
        transport: 'http'
      }
    }
    template: {
      containers: [
        {
          name: 'nova-engine'
          image: 'epolus/nova-suite:engine-${novaTag}'
          resources: {
            cpu: json('1.0')
            memory: '2Gi'
          }
          env: [
            { name: 'POSTGRES_HOST', value: postgresHost }
            { name: 'POSTGRES_APP_USER', value: 'nova_runtime' }
            { name: 'POSTGRES_SSLMODE', value: 'require' }
            { name: 'DB_SCHEMA_VERSION', value: 'v00.01.67' }
            { name: 'REDIS_ENABLED', value: 'true' }
            { name: 'REDIS_URL', value: 'rediss://${redisHost}:6380' }
            { name: 'AZURE_STORAGE_ACCOUNT', value: storageAccount }
            { name: 'AZURE_STORAGE_CONTAINER', value: 'nova' }
            { name: 'TRUST_PROXY', value: '1' }
            { name: 'NODE_ENV', value: 'production' }
          ]
          probes: [
            {
              type: 'Liveness'
              httpGet: {
                path: '/livez'
                port: 4000
              }
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/readyz'
                port: 4000
              }
            }
          ]
        }
      ]
      scale: {
        minReplicas: 2
        maxReplicas: 6
      }
    }
  }
}

resource worker 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${name}-worker'
  location: location
  properties: {
    managedEnvironmentId: environmentId
    template: {
      containers: [
        {
          name: 'nova-worker'
          image: 'epolus/nova-suite:worker-${novaTag}'
          resources: {
            cpu: json('1.0')
            memory: '2Gi'
          }
          env: [
            { name: 'POSTGRES_HOST', value: postgresHost }
            { name: 'POSTGRES_APP_USER', value: 'nova_runtime' }
            { name: 'POSTGRES_SSLMODE', value: 'require' }
            { name: 'DB_SCHEMA_VERSION', value: 'v00.01.67' }
            { name: 'AZURE_STORAGE_ACCOUNT', value: storageAccount }
            { name: 'AZURE_STORAGE_CONTAINER', value: 'nova' }
            { name: 'NOVA_ENGINE_URL', value: 'https://${engine.properties.configuration.ingress.fqdn}' }
            { name: 'NODE_ENV', value: 'production' }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 4
      }
    }
  }
}

resource web 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${name}-web'
  location: location
  properties: {
    managedEnvironmentId: environmentId
    configuration: {
      ingress: {
        external: true
        targetPort: 3000
        transport: 'http'
      }
    }
    template: {
      containers: [
        {
          name: 'nova-web'
          image: 'epolus/nova-suite:web-${novaTag}'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
        }
      ]
    }
  }
}

output engineFqdn string = engine.properties.configuration.ingress.fqdn
output webFqdn string = web.properties.configuration.ingress.fqdn
