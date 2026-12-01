# Namespace Request: Resource Planner

**Team:** CoE ASRS  |  **Contact:** Tobias Schmidt  |  **Deputy:** Dirk Köhler

How to read this document: each section starts with the **question** from IT (grey quote block), followed by our **answer**. Items marked with ⚠ are open and need input from IT.

---

## 1. What is the application called, and what does it do?

> What is the application called, and what does it do?

**Answer**

**Resource Planner** (namespace `resourceplanner`).

Resource Planner is an internally developed web application that helps engineering and commissioning teams plan their staff across projects. Planners maintain employees with their departments, locations, qualifications and visa status, as well as projects with their WBS structure, machine types and equipment. Staff are assigned to projects in an interactive Gantt chart, which shows absences and utilisation and detects booking conflicts. A dashboard and reports with Excel export give management an overview of capacity, forecast and supply versus demand per cost center and project. The application is role-based: planners and administrators manage the data, while employees can view and book their own assignments within their permissions. It is a small internal tool with a limited number of users, and the user interface is available in German, English, Spanish and Lithuanian.

---

## 2. Ownership and contacts

> Which team owns it? Who is the technical contact (plus deputy), and who is the business owner?

**Answer**

| Role | Name |
|---|---|
| Owning team | CoE ASRS |
| Technical contact | Tobias Schmidt |
| Deputy | Dirk Köhler |
| Business owner | Tobias Schmidt and Dirk Köhler |

---

## 3. Alerts and maintenance notices

> Which Teams channel or email list should receive alerts and maintenance notices?

**Answer**

- **Teams channel:** none available
- **Email list:** manager.controls@dematic.com

---

## 4. Environments, region and date

> Which environments and region do you need, and by when?

**Answer**

| | |
|---|---|
| Environments | DEV and PRD |
| Region | Europe, Azure Sweden Central (`swedencentral`) |
| Needed by | As soon as possible |

---

## 5. Cost center

> Which Cost Center pays for it? (If the Cost Center is 901, also give the BU Cost Center and Company ID.)

**Answer**

**Cost Center 5411.** It is not 901, so no BU Cost Center or Company ID is required.

---

## 6. Components and containerization

> Which components does the application have, and is it already containerized?

**Answer**

The application has two components, both already containerized (Docker images, built from the repository):

1. **resourceplanner-backend**: Python 3.12 / FastAPI (Uvicorn) REST API with SQLite as database (single file on a persistent volume). It also runs the built-in backup scheduler (APScheduler). The container runs as a non-root user (UID 1000).
2. **resourceplanner-web**: Caddy 2 serving the static React build (React 19 / TypeScript / Vite) and reverse-proxying `/api/*` to the backend, so the browser uses a single origin.

There is no separate database server. Kubernetes manifests already exist in the repository (`k8s/`).

**Note on the container registry:** The images are currently stored in the private Azure Container Registry `e2r2s02pacr0005`. This name is only referenced in our deployment documentation. If a different registry is assigned for Sweden Central or for the DEV/PRD environments, the image references will be updated accordingly.

---

## 7. Ports and protocols

> Which ports and protocols does each component use?

**Answer**

| Component | Port | Protocol | Reachable from |
|---|---|---|---|
| Ingress (Traefik) | 443 | HTTPS (TLS terminated here) | Users (see question 11) |
| resourceplanner-web (Caddy) | 80 | HTTP | Only inside the cluster, from the ingress |
| resourceplanner-backend (FastAPI/Uvicorn) | 8000 | HTTP | Only inside the cluster, from resourceplanner-web |

The backend has no public exposure (ClusterIP service only). All traffic from users enters through the ingress on 443 and is forwarded unencrypted inside the cluster: Ingress → web:80 → backend:8000. There are no other listening ports, and the database is a local SQLite file, so there is no database port.

**Notes**

- Our ingress only listens on the HTTPS entrypoint (`websecure`). An HTTP (port 80) to HTTPS redirect is not part of our manifest. If it is wanted, it has to be configured at the ingress controller (Traefik) level.
- Traffic inside the cluster (ingress → web → backend) is plain HTTP. If there are platform requirements for in-cluster encryption, such as mTLS via a service mesh, please let us know.

---

## 8. CPU, memory and replicas

> How much CPU and memory, and how many copies (replicas), does each component need? An estimate is fine.

**Answer**

| Component | CPU request / limit | Memory request / limit | Replicas |
|---|---|---|---|
| resourceplanner-backend | 100m / 1 core | 256Mi / 1Gi | 1 |
| resourceplanner-web | 50m / 500m | 64Mi / 256Mi | 2 |

These are estimates. The application is a small internal tool, and the actual load is expected to stay well below the limits. The limits are deliberately generous because further functionality is planned.

The backend must run with **one replica**: it uses SQLite, runs database migrations at startup and an in-process backup scheduler, so a second instance would cause conflicts. It is deployed with the `Recreate` strategy, so an update causes a short downtime. The web component is stateless and runs with two replicas for availability.

The same values apply to DEV and PRD.

---

## 9. Storage and backup

> Does the application store data on disk (stateful) or not (stateless)? If stateful: how much, and what backup do you need?

**Answer**

**Stateful.** The backend stores all data in a SQLite database file (`/data/resource_planner.db`) on a persistent volume (ReadWriteOnce). The web component is stateless.

- **Size:** The database is very small (a few hundred KB today). We request a **2 Gi** persistent volume per environment (DEV and PRD), which leaves ample room for growth and for backup files. If the data grows, we will ask for an expansion.
- **Backup:** The application has a built-in backup function. It creates consistent SQLite copies on a configurable schedule (daily, weekly or monthly, at a chosen time) in `/data/backups`. A backup file is only a few hundred KB.
- **What we need from the platform:** An off-cluster backup of the persistent volume, such as storage snapshots or a copy to a separate protected location, because the application's own backups sit on the same volume as the database and would be lost together with it. Please tell us what the platform offers and what retention applies. We also need a StorageClass with a retained volume that is not deleted when the application is redeployed.

---

## 10. Database

> Does it need a database? Can it use a managed Azure database instead of running one in the cluster?

**Answer**

**Database:** Yes, the application needs a relational database. It currently uses an embedded **SQLite** file on the persistent volume described in question 9. There is no separate database server in the cluster.

**Managed Azure database:** Not required for the initial deployment. SQLite is sufficient: the data volume is very small (a few hundred KB) and the load is low, so a database server would mean more effort and cost than benefit. A managed database (Azure Database for PostgreSQL) is not supported by the current version, because the application has no PostgreSQL driver and has not been tested against it. We would consider a migration if the application grows, or if the platform requires a managed database for availability and backup reasons. Please let us know if that is a platform requirement.

---

## 11. External reachability

> Must the application be reachable from outside the cluster? By whom, and under which hostname?

**Answer**

**Yes**, the application must be reachable from outside the cluster by browser, over HTTPS (port 443).

- **Who:** Internal Dematic employees only: planners, administrators and the scheduled employees. This explicitly includes commissioning engineers working on construction sites who connect via the company VPN, exactly like our other internal applications. There must be no access from the public internet.
- **Hostname:**
  - PRD: `controlsplanner.kion.cloud` *(placeholder)*
  - DEV: `controlsplanner-dev.kion.cloud` *(placeholder)*

⚠ The hostnames above are only placeholders. We are happy to receive hostname suggestions from IT and will follow the platform's naming conventions. The backend API is not exposed separately. It is only reachable through the web component, under the same hostname (`/api`).

---

## 12. Outbound connections

> Which systems must the application call outbound? (hostname or IP, port, protocol)

**Answer**

**None.** The application does not call any other system. It has no outbound connections to other services, no email sending, no LDAP/Active Directory or SSO integration, and no calls to external APIs. The frontend loads no external resources (no CDN, fonts or analytics). Users log in with accounts managed inside the application.

The only outbound traffic expected is what the platform itself needs, for example pulling the container images from the Azure Container Registry and reading the TLS certificate from Azure Key Vault. Both are infrastructure services, not application calls.

---

## 13. Secrets

> Which secrets does it use (passwords, keys, certificates), and where are they stored today?

**Answer**

| Secret | Purpose | Stored today |
|---|---|---|
| `SECRET_KEY` | Signing key for login tokens (JWT in an httpOnly cookie) | Kubernetes Secret `resourceplanner-secrets`, created manually with `kubectl`. Not in source control. |
| TLS certificate and private key | HTTPS at the ingress | Azure Key Vault `e2r2s01PKeyVault0001`, synced into the Kubernetes Secret `resourceplanner-tls` through the Secrets Store CSI driver |
| Initial admin password | First login after the one-time seed | Set via the environment variable `SEED_ADMIN_PASSWORD` for the seed job, or generated randomly if not set. Must be changed after the first login. |

The application has **no** database password (embedded SQLite), no API keys for other systems, and no service accounts, because it has no outbound connections (question 12). User passwords are stored only as bcrypt hashes inside the database.

Changing `SECRET_KEY` logs out all users, so it must stay stable between deployments. We would like to keep it in Azure Key Vault and sync it into the cluster like the certificate, if the platform supports this. A separate `SECRET_KEY` is used per environment (DEV and PRD).

The Key Vault name is taken from our current documentation and may change for the DEV/PRD environments in Sweden Central.

---

## 14. Access (Entra ID group)

> Which Entra ID group needs access, and what should they be allowed to do in DEV/UAT? (PRD is read-only by default.)

**Answer**

⚠ **Entra ID group:** We are not aware of an existing group for this purpose. Please advise whether an existing group can be used or whether a new one should be created, and what the naming convention is. The group should contain the technical contact and the deputy (Tobias Schmidt, Dirk Köhler) and optionally further members of CoE ASRS.

- **DEV:** read and write access in the namespace (deploy and update workloads, view logs, exec into pods, manage config and secrets of the application)
- **PRD:** read-only (default)

---

## 15. Deployment code

> Where is the deployment code (Helm chart or Kubernetes manifests), and do you need help writing it?

**Answer**

The deployment code is in the application's GitHub repository: `https://github.com/TSchmidtDematic/Resourceplanner`, folder `k8s/`. *(The repository is hosted under a company-managed GitHub account and is going to be moved into the Kion Group organization. The link will then be updated.)*

- `k8s/resourceplanner.yaml`: plain Kubernetes manifests (no Helm chart). It contains the PersistentVolumeClaim, a ConfigMap for the web proxy, the Deployments and ClusterIP Services for backend and web, a Traefik Middleware for the upload size limit, and the Ingress.
- `k8s/keyvault-certificate.yaml`: SecretProviderClass that syncs the TLS certificate from Azure Key Vault.
- `DEPLOYMENT_KUBERNETES.md`: step-by-step deployment guide (build and push images, create the namespace and secret, apply, seed).

The container images are built from `backend/Dockerfile` and `proxy/Dockerfile`.

The manifests were written for a Traefik ingress, the Azure Key Vault CSI driver and a private Azure Container Registry. Hostname, image registry and certificate reference are currently hard-coded for a single environment, so we will need to parameterize them for DEV and PRD. **We would appreciate a review of the manifests against the platform's standards** (ingress class, storage class, security policies, naming, labels) **and help adapting them where needed**, for example to a Helm chart or Kustomize overlays if that is the platform's preferred format.
