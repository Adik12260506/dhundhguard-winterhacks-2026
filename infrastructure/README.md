# DHUNDHGUARD AWS Infrastructure & Deployment Guide

This directory contains the real, cost-conscious AWS Serverless Application Model (SAM) deployment template for the existing DHUNDHGUARD FastAPI application and supporting AWS services.

> **Current Status:** Source code is published to GitHub (`https://github.com/Adik12260506/dhundhguard-winterhacks-2026`, branch `main`). Deployment artifacts are authored and unit-tested locally, **not yet deployed to AWS** because `aws` CLI, `sam` CLI, `docker`, and AWS credentials are not present in the current workspace environment.

## Architecture & Cost Controls

| AWS Service | Resource | Cost / Security Configuration |
|---|---|---|
| **AWS Amplify** | `amplify.yml` (monorepo `appRoot: frontend`) | Static build & hosting; only `VITE_API_BASE_URL` exposed (zero AWS secrets) |
| **Amazon API Gateway (HTTP API)** | `HttpApi` | Cheaper than REST API; `$default` stage throttling (`10 req/s`, burst `20`) & restricted CORS |
| **AWS Lambda (API)** | `ApiFunction` (`app.lambda_handler.handler` via Mangum) | Python 3.12 `arm64`, 256 MB, 20 s timeout, JSON logs, least-privilege IAM scoped to table + index ARN |
| **Amazon DynamoDB** | `HazardReportsTable` | `PAY_PER_REQUEST` (no idle cost), SSE enabled, GSI `category-reported_at-index`, native TTL on `expires_at_epoch`, PITR off by default, `DeletionPolicy: Retain` |
| **Amazon EventBridge + Cleanup Lambda** | `CleanupFunction` (`app.lambda_cleanup.handler`) | Runs every 6 hours (`rate(6 hours)`), 128 MB `arm64`, IAM limited to `Scan` + `DeleteItem` on `HazardReportsTable` |
| **Amazon CloudWatch Logs** | Log groups for API & Cleanup Lambdas | Explicit **14-day retention** to prevent unbounded storage cost |
| **Amazon SNS (optional)** | `AlertsTopic` | Disabled by default (`EnableSnsAlerts=false`) |

## Prerequisites (Run on Your Machine / CI)

1. Install **AWS CLI v2** and **AWS SAM CLI**.
2. Configure credentials (`aws configure` or SSO) with permission to create CloudFormation/SAM stacks.
3. Confirm identity:
   ```bash
   aws sts get-caller-identity
   ```

## Step 1: Deploy Backend (API Gateway + Lambda + DynamoDB + EventBridge)

```bash
chmod +x infrastructure/deploy.sh
AWS_REGION=ap-south-1 \
STACK_NAME=dhundhguard-prod \
DYNAMODB_TABLE_PREFIX=dhundhguard-prod \
ALLOWED_CORS_ORIGINS="https://<your-amplify-branch>.<app-id>.amplifyapp.com,http://127.0.0.1:5173" \
./infrastructure/deploy.sh
```

Note the `ApiBaseUrl` output (e.g., `https://abc123.execute-api.ap-south-1.amazonaws.com`).

> Note: Both Lambda functions use `Metadata: BuildMethod: makefile`, so `sam build` invokes `backend/Makefile` to install directly from `backend/requirements-lambda.txt` (including `mangum` and `boto3`, omitting `uvicorn[standard]`) and copy only `app/` into each build artifact without modifying `backend/requirements.txt`.

## Step 2: Deploy Frontend (AWS Amplify)

1. The repository is already pushed to `https://github.com/Adik12260506/dhundhguard-winterhacks-2026` (`main`). Push any new changes before deploying.
2. In **AWS Amplify Console** → **Create new app** → connect your repository.
3. Amplify will automatically read [amplify.yml](../amplify.yml) (`appRoot: frontend`, output `dist`).
4. Set environment variables in Amplify:
   - `VITE_APP_NAME=DHUNDHGUARD`
   - `VITE_API_BASE_URL=<ApiBaseUrl from Step 1>` (no trailing slash)
   - `VITE_API_TIMEOUT_MS=10000`
   - `VITE_LOG_LEVEL=info`
5. Add a SPA rewrite rule in Amplify (**Hosting → Rewrites and redirects**):
   - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$)/>`
   - Target: `/index.html`
   - Type: `200 (Rewrite)`
6. Trigger deploy, then update `AllowedCorsOrigins` on the backend stack with the live `https://...amplifyapp.com` URL.

## Step 3: Post-Deployment Verification

```bash
API="<ApiBaseUrl>"

# 1. Health check
curl -i "$API/api/v1/health"

# 2. Live Open-Meteo weather check from Lambda
curl -s "$API/api/v1/weather?latitude=28.6139&longitude=77.2090&forecast_hours=3" | head -c 400

# 3. DynamoDB write + read round-trip
ID=$(curl -s -X POST "$API/api/v1/reports" -H "Content-Type: application/json" \
  -d '{"hazard_type":"dense_fog","severity":"moderate","latitude":28.6139,"longitude":77.2090,"location_label":"Smoke Test","description":"Post-deploy verification report."}' \
  | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")
curl -s "$API/api/v1/reports/$ID"

# 4. CloudWatch logs
aws logs tail "/aws/lambda/dhundhguard-prod-api" --since 10m
```

## Teardown (Destructive — Run Only When Intended)

```bash
# Removes API Gateway, Lambdas, EventBridge schedule, and log groups.
# DynamoDB table has DeletionPolicy: Retain and must be deleted manually if desired.
sam delete --stack-name dhundhguard-prod --region ap-south-1
```
