# Slotly — DevOps Capstone (optional extension)

Do this **only after the app works**. DevOps is learned by wrapping a real application in a delivery platform; a DevOps portfolio without an app is just tool screenshots.

Goal: take Slotly from `git push` to running, monitored production, with every layer as code and every claim backed by an artifact.

---

## Layers

| Layer | Build | Artifact to show |
|---|---|---|
| Linux + scripting | systemd service, backup script, log parser on a cheap VPS | scripts in repo, short write-up |
| CI/CD | GitHub Actions: lint → test → build → scan → deploy | green pipeline, branch protection |
| Containers | multi-stage Dockerfile; compose app + Postgres + Redis | image size / build time numbers |
| IaC | Terraform: VPC, compute, managed DB, IAM — no console clicking | `terraform plan` output |
| Orchestration | k3s locally, then EKS/GKE with Helm + Ingress + HPA | `kubectl get pods`, autoscaling demo |
| Observability | Prometheus + Grafana + Loki, dashboards, alerts, SLOs | a real dashboard screenshot |
| GitOps | ArgoCD or Flux syncing from the repo | rollback demo |
| Security | OIDC auth for CI (no long-lived keys), Trivy image scan, secrets manager, least-privilege IAM | scan report, IAM policy |
| Reliability | k6 load test, SLO doc, incident postmortem | **postmortem is the standout artifact** |

---

## Suggested 8-week path

1. **Linux + networking + shell** — do everything on a cheap VPS first (Hetzner/DigitalOcean, ~$5/mo).
2. **CI/CD** — automate test + build + deploy for Slotly.
3. **Docker** — multi-stage build; compose the local stack.
4. **Terraform** — provision the cloud side from scratch; destroy; re-provision.
5. **Kubernetes** — k3s first, then a managed cluster.
6. **Observability** — instrument, dashboard, alert.
7. **GitOps + security** — ArgoCD, OIDC, image scanning.
8. **Reliability** — load test, write the postmortem, publish it.

---

## Practical warnings

- **Cost:** use free tiers (GitHub Actions, Oracle/AWS free tier, k3s). Create a billing alarm the day you open a cloud account and run `terraform destroy` religiously.
- **Don't collect certificates instead of projects.** AWS SAA and CKA help *after* you have something built. A repo without a cert beats a cert without a repo.
- **Most DevOps engineers come from dev or sysadmin.** Your TypeScript background is an asset — you can read the app you are deploying.
- **Security at junior level is table stakes, not a specialty:** no long-lived cloud keys, least privilege, scan images, manage secrets.

---

## Résumé line (once complete)

> Built an end-to-end delivery platform for a full-stack booking app: Terraform-provisioned cloud infrastructure, GitHub Actions CI/CD with OIDC, Dockerized services on Kubernetes via Helm, Prometheus/Grafana observability with SLOs, and a documented postmortem after a simulated outage.

---

## Warm-up projects (if the capstone feels too big)

- **Backup + restore automation** for a database, with a *tested* restore and a schedule.
- **Self-hosted stack** (Gitea + Postgres + reverse proxy) with TLS and monitoring.
- **One-command deploy** script (`make deploy`) for any app.
- **Terraform module** that creates a VM + firewall + DNS + TLS.
