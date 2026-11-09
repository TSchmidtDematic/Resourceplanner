# Resource Planner – Kubernetes Deployment

This guide deploys the existing Docker images to a Kubernetes cluster. It uses
the frontend/reverse-proxy image as the public entry point and keeps the API
and SQLite database inside the cluster.

## 1. Architecture and limits

- `resourceplanner-web` serves the React build with Caddy and proxies `/api/*`
  to the backend service. The Ingress controller terminates HTTPS.
- `resourceplanner-backend` runs one FastAPI process. Its SQLite file lives on
  a persistent volume mounted at `/data`.
- The backend must remain at **one replica** with the current design. Startup
  runs Alembic migrations and starts an in-process backup scheduler; multiple
  replicas could race migrations and create duplicate scheduled backups.
- The PVC uses `ReadWriteOnce`. The cluster needs a default StorageClass, or
  the PVC must be updated with the name of the cluster's StorageClass.
- This is a persistent single-instance deployment, not a highly available
  database setup. For HA or horizontal backend scaling, migrate to PostgreSQL
  and move scheduled backups out of the API process (or add leader election).
  The current requirements do not include a PostgreSQL driver.

The API client uses the same-origin `/api` path in container images. Local
development retains its existing `http://<host>:8000/api` fallback.

## 2. Prerequisites

- A Kubernetes cluster and `kubectl` configured for it.
- Traefik installed as the Ingress controller, with its Kubernetes Ingress
  provider enabled and a `websecure` entrypoint listening on HTTPS port 443.
  The cluster must also have Traefik's `Middleware` CRD installed for the
  sample upload-size middleware.
- The hostname `controlsplanner.kion.cloud` must resolve to the Traefik
  ingress endpoint.
- For the Key Vault integration below, this guide assumes AKS with the Azure
  Key Vault provider for Secrets Store CSI Driver enabled. The CSI driver's
  CRD and Azure provider must be installed. Traefik terminates TLS using the
  Kubernetes Secret `resourceplanner-tls`, synced from Key Vault.
- The container images are stored in the private Azure Container Registry
  `e2r2s02pacr0005`. The AKS kubelet identity must have the `AcrPull` role.
- Configure Traefik to redirect its HTTP entrypoint to `websecure` if HTTP
  requests should automatically upgrade to HTTPS.
- Docker access and Azure CLI access to build images and push them to the ACR.

## 3. Build and push images

Run these commands from the repository root in PowerShell. The manifest uses
the same registry, repository names, and `1.0.0` tag.

```powershell
$acrName = "e2r2s02pacr0005"
$registry = "$acrName.azurecr.io"
$tag = "1.0.0"

az acr login --name $acrName
docker build -t "$registry/resourceplanner-backend`:$tag" ./backend
docker build -t "$registry/resourceplanner-web`:$tag" -f proxy/Dockerfile .
docker push "$registry/resourceplanner-backend`:$tag"
docker push "$registry/resourceplanner-web`:$tag"
```

The web image build sets `VITE_API_BASE_URL=/api`, so browser requests go
through the same-origin Ingress and Caddy proxy. Do not expose the backend
Service publicly.

## 4. Configure and apply

Create the namespace and a stable signing key. Keep the key outside source
control; changing it invalidates existing login cookies.

```powershell
kubectl create namespace resourceplanner
$secretKey = python -c "import secrets; print(secrets.token_hex(32))"
kubectl create secret generic resourceplanner-secrets `
  --namespace resourceplanner `
  --from-literal="SECRET_KEY=$secretKey"
```

If the Secret already exists, update it using your normal secret-management
process rather than deleting it casually. The application manifest is already
configured for `controlsplanner.kion.cloud`; verify DNS points to Traefik.
It also references the pushed ACR images using tag `1.0.0`.

- `ALLOWED_ORIGINS` is set to `https://controlsplanner.kion.cloud`.
- Set `ingressClassName` and the `websecure` entrypoint annotation to match
  the Traefik installation if they differ.
- Adjust the `resourceplanner-upload-limit` Middleware's
  `maxRequestBodyBytes` if database backup files can exceed 100 MiB.
- Set `storageClassName` under the PVC if the cluster has no default class.

### Sync the TLS certificate from Azure Key Vault

The configured vault is `e2r2s01PKeyVault0001`. The Key Vault certificate
must be exportable and include its private key. The CSI provider retrieves
the certificate's backing secret as PEM and syncs it into the Kubernetes TLS
Secret consumed by Traefik.

Enable the AKS Key Vault CSI add-on if it is not already enabled. Replace the
cluster resource group and name with the actual AKS values:

```powershell
$clusterResourceGroup = "REPLACE_WITH_AKS_RESOURCE_GROUP"
$clusterName = "REPLACE_WITH_AKS_CLUSTER_NAME"
$keyVaultName = "e2r2s01PKeyVault0001"

az aks update `
  --resource-group $clusterResourceGroup `
  --name $clusterName `
  --attach-acr e2r2s02pacr0005

az aks enable-addons `
  --addons azure-keyvault-secrets-provider `
  --resource-group $clusterResourceGroup `
  --name $clusterName

$identityClientId = az aks show --resource-group $clusterResourceGroup --name $clusterName --query addonProfiles.azureKeyvaultSecretsProvider.identity.clientId -o tsv
$identityObjectId = az aks show --resource-group $clusterResourceGroup --name $clusterName --query addonProfiles.azureKeyvaultSecretsProvider.identity.objectId -o tsv
$keyVaultId = az keyvault show --name $keyVaultName --query id -o tsv
$tenantId = az keyvault show --name $keyVaultName --query properties.tenantId -o tsv

az role assignment create `
  --role "Key Vault Secrets User" `
  --assignee-object-id $identityObjectId `
  --assignee-principal-type ServicePrincipal `
  --scope $keyVaultId
```

In `k8s/keyvault-certificate.yaml`, replace:

- `REPLACE_WITH_KEYVAULT_PROVIDER_CLIENT_ID` with `$identityClientId`.
- `REPLACE_WITH_AZURE_TENANT_ID` with `$tenantId`.

The role assignment above assumes the vault uses Azure RBAC. If it uses
access policies instead, grant the AKS add-on identity `get` permission for
secrets. The AKS add-on identity needs read access to the certificate's
backing secret either way. Apply the SecretProviderClass before deploying
the web pod:

```powershell
kubectl apply -n resourceplanner -f k8s/keyvault-certificate.yaml
```

The web pod mounts the CSI volume, which causes the driver to create or update
`resourceplanner-tls` in that namespace. The exportable certificate and private
key are exposed together in PEM format, so the template maps that PEM value to
both `tls.crt` and `tls.key`. Traefik reads this Secret and terminates HTTPS;
no certificate private key is stored in this repository.

Apply the resources and wait for both Deployments:

```powershell
kubectl apply -n resourceplanner -f k8s/resourceplanner.yaml
kubectl rollout status -n resourceplanner deployment/resourceplanner-backend
kubectl rollout status -n resourceplanner deployment/resourceplanner-web
```

Initialize the built-in reference data and first admin account once:

```powershell
kubectl exec -n resourceplanner deployment/resourceplanner-backend -- python seed.py
```

Initial login: `admin@resource-planner.de` / `Admin123!`. Change the password
immediately after the first login. The UI should then be available at
`https://controlsplanner.kion.cloud`.

## 5. Storage and backups

The database and application-managed backups should be stored under `/data`,
which is the mounted PVC. In **Stammdaten → Backup**, set the backup folder to
`/data/backups`. PVC persistence is not a substitute for off-cluster backups:
configure storage snapshots or copy backups to an independent protected
location, and periodically test a restore.

Do not delete the PVC when removing or reinstalling the application unless
data loss is intended. `kubectl delete -f k8s/resourceplanner.yaml` removes
the Deployment, Services, ConfigMap, and Ingress, but PVC retention behavior
depends on the provisioner's reclaim policy.

## 6. Updates and operations

For an update, build and push new immutable image tags, change those tags in
the manifest, back up the database, and apply the manifest again. The backend
uses a `Recreate` strategy so only one process accesses the SQLite database
and runs migrations during a rollout; expect brief API downtime. Review
migration compatibility before rolling back an image, since application
startup does not automatically downgrade the schema.

Useful checks:

```powershell
kubectl get pods,services,ingress,pvc -n resourceplanner
kubectl logs -n resourceplanner deployment/resourceplanner-backend
kubectl logs -n resourceplanner deployment/resourceplanner-web
kubectl describe pvc -n resourceplanner resourceplanner-data
```

If a pod is not ready, inspect its events and logs. A PVC stuck in `Pending`
usually indicates a missing or unsuitable StorageClass; an Ingress TLS error
usually means the host or TLS Secret does not match the Ingress configuration.