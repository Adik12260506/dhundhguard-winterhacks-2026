# DHUNDHGUARD — Deployment Guide

> **Current Status:** AWS deployment artifacts are prepared and locally validated, but **not yet deployed** because `aws` CLI, `sam` CLI, `docker`, and AWS credentials are absent in this environment. Do not deploy without reviewing stack parameters and IAM permissions.

## Prerequisites
- **AWS CLI v2** (`aws configure` or SSO configured)
- **AWS SAM CLI**
- **Docker** (if building Lambda packages with `--use-container`)
- **Git remote** (GitHub, GitLab, or CodeCommit) for AWS Amplify Hosting

## 1. Initialize & Push Repository (Manual Approval Required)

Before connecting Amplify, review staged files carefully and ensure no `.env`, `.db`, `node_modules/`, or `.venv/` entries appear:

```bash
git init
git status
git add .
git commit -m "Initial DHUNDHGUARD release"
# git remote add origin <your-repo-url>
# git push -u origin main
```

## 2. Backend Deployment (API Gateway + Lambda + DynamoDB + EventBridge)

Template: [infrastructure/template.yaml](../infrastructure/template.yaml)

Resources provisioned:
- **Amazon DynamoDB** (`HazardReportsTable`): `PAY_PER_REQUEST`, SSE encryption, GSI `category-reported_at-index`, TTL on `expires_at_epoch`, `DeletionPolicy: Retain`.
- **Amazon API Gateway (HTTP API v2)**: `$default` throttling (`10 req/s`, burst `20`), restrictive CORS.
- **AWS Lambda (`ApiFunction`)**: Python 3.12 `arm64`, 256 MB, 20 s timeout, Mangum adapter (`app.lambda_handler.handler`), JSON logs, least-privilege IAM scoped to table + index ARN.
- **Amazon EventBridge + Cleanup Lambda (`CleanupFunction`)**: Runs `rate(6 hours)` to purge expired reports, 128 MB `arm64`, IAM limited to `Scan` + `DeleteItem`.
- **CloudWatch Log Groups**: 14-day retention.
- **Optional SNS (`AlertsTopic`)**: Disabled by default (`EnableSnsAlerts=false`).

> **Packaging note:** `sam build` reads `backend/requirements.txt` by default. Stage `backend/requirements-lambda.txt` (includes `mangum` and `boto3`, excludes `uvicorn[standard]`) as the Lambda manifest when building your deployment bundle.

Deploy command:
```bash
AWS_REGION=ap-south-1 \
STACK_NAME=dhundhguard-prod \
DYNAMODB_TABLE_PREFIX=dhundhguard-prod \
ALLOWED_CORS_ORIGINS="https://<branch>.<app-id>.amplifyapp.com" \
./infrastructure/deploy.sh
```

Note the `ApiBaseUrl` CloudFormation output.

## 3. Frontend Deployment (AWS Amplify Hosting)

Build spec: [amplify.yml](../amplify.yml) (`appRoot: frontend`, artifact `dist`).

1. In **AWS Amplify Console**, connect your Git repository and branch.
2. Configure environment variables (public values only — **never** add AWS credentials):
   - `VITE_APP_NAME=DHUNDHGUARD`
   - `VITE_API_BASE_URL=<ApiBaseUrl from Step 2>` (no trailing slash)
   - `VITE_API_TIMEOUT_MS=10000`
   - `VITE_LOG_LEVEL=info`
3. Add SPA rewrite rule under **Hosting → Rewrites and redirects**:
   - Source: `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$)/>`
   - Target: `/index.html`
   - Type: `200 (Rewrite)`
4. Deploy and copy the live `https://...amplifyapp.com` URL.
5. Update `AllowedCorsOrigins` on the backend stack to match the exact production Amplify origin (removing `http://127.0.0.1:5173`).

## 4. Post-Deployment Verification

```bash
API="<ApiBaseUrl>"

curl -i "$API/api/v1/health"
curl -s "$API/api/v1/weather?latitude=28.6139&longitude=77.2090&forecast_hours=3" | head -c 400
curl -s "$API/api/v1/reports/summary"
aws logs tail "/aws/lambda/dhundhguard-prod-api" --since 10m
```

Verify CORS from the live browser frontend (`Network` tab shows `access-control-allow-origin` matching your Amplify URL).

## 5. Credential Rotation & Security Reminder

If any secret, token, or AWS key is ever accidentally committed to Git, **deleting the file in a later commit is NOT sufficient** — the secret remains in Git history. Immediately revoke/rotate the credential at the issuing provider, update runtime environment variables, and rewrite Git history if required.
