# Deploying the QA worker on Google Cloud Run

The worker has no port, so use a **Cloud Run job** (batch, recommended) or a
**worker pool** (always-on). Do not deploy it as a Cloud Run service.

## 1. Prerequisites

- PostgreSQL reachable privately (Cloud SQL with private IP, or AlloyDB) and a
  dedicated role owning only schema `consent_qa`.
- Artifact Registry repo, a runtime service account with
  `roles/secretmanager.secretAccessor` and `roles/cloudsql.client` (if Cloud SQL).
- Direct VPC egress or a Serverless VPC connector to reach the DB.
- Egress decision: matrix runs fetch operator-approved origins only. Region of
  the job = network region of the check (locale never selects egress).

## 2. Build and push

```sh
REGION=europe-west1; PROJECT=my-project; REPO=consentui
IMAGE=$REGION-docker.pkg.dev/$PROJECT/$REPO/qa-worker:$(git rev-parse --short HEAD)
docker build -f operations/Dockerfile -t "$IMAGE" .      # from repo root
docker push "$IMAGE"
```

## 3. Secrets

```sh
printf '%s' "postgres://qa_worker:...@10.0.0.5:5432/consent" | \
  gcloud secrets create consent-qa-db --data-file=-
# optional collector auth
printf '%s' "authorization=Bearer%20..." | gcloud secrets create consent-qa-otlp --data-file=-
```

## 4. Migrate once

```sh
gcloud run jobs create consent-qa-migrate --region $REGION --image "$IMAGE" \
  --service-account qa-worker@$PROJECT.iam.gserviceaccount.com \
  --network default --subnet default --vpc-egress private-ranges-only \
  --set-secrets DATABASE_URL=consent-qa-db:latest --args migrate --max-retries 0
gcloud run jobs execute consent-qa-migrate --region $REGION --wait
```

## 5. Worker job

```sh
gcloud run jobs create consent-qa-worker --region $REGION --image "$IMAGE" \
  --service-account qa-worker@$PROJECT.iam.gserviceaccount.com \
  --network default --subnet default --vpc-egress private-ranges-only \
  --set-secrets DATABASE_URL=consent-qa-db:latest,OTEL_EXPORTER_OTLP_HEADERS=consent-qa-otlp:latest \
  --set-env-vars QA_LEASE_SECONDS=300,QA_IDLE_MS=5000,OTEL_EXPORTER_OTLP_ENDPOINT=https://collector.internal:4318 \
  --cpu 2 --memory 4Gi --tasks 3 --parallelism 3 --task-timeout 3600 --max-retries 0 \
  --args worker
```

`--vpc-egress private-ranges-only` keeps DB traffic private while public
origins go out via Cloud Run's default egress; use `all-traffic` + Cloud NAT
if checks must leave from a fixed IP. Tasks run until `--task-timeout`; on
SIGTERM a worker stops after its current job; an interrupted job's lease
expires and another worker retries it (fencing discards the stale result).
Schedule batches with Cloud Scheduler → `gcloud run jobs execute`.

Always-on alternative: `gcloud beta run worker-pools deploy consent-qa-worker
--image "$IMAGE" --instances 2 ...` with the same secrets/env/network flags.

## 6. Operate

```sh
# enqueue from an operator workstation or a one-off job
QA_APPROVED_BY=alice DATABASE_URL=... node operations/cli.mjs enqueue plan.json
gcloud run jobs execute consent-qa-worker --region $REGION --args status --wait
```

Logs: stdout JSON is parsed by Cloud Logging (`level`, `msg`, `job_id`,
`origin_host`). Reports live in `consent_qa.jobs.report`; export them with SQL.

## Checklist

- [ ] No ingress (job/worker pool, never a service)
- [ ] DB role limited to `consent_qa`; secret via Secret Manager
- [ ] Every enqueued plan has written site-owner approval; `QA_APPROVED_BY` set
- [ ] `QA_DAILY_BUDGET` sized per origin; `--parallelism` sized to DB pool
- [ ] Image pinned by digest for production rollouts
