#!/usr/bin/env bash
set -euo pipefail

# Safe, non-destructive SAM deployment helper for DHUNDHGUARD backend.
# Requires: AWS CLI, AWS SAM CLI, and configured AWS credentials.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TEMPLATE_FILE="${SCRIPT_DIR}/template.yaml"
BUILD_DIR="${REPO_ROOT}/.aws-sam/build"
STACK_NAME="${STACK_NAME:-dhundhguard-prod}"
ENVIRONMENT="${ENVIRONMENT:-prod}"
AWS_REGION="${AWS_REGION:-ap-south-1}"
TABLE_PREFIX="${DYNAMODB_TABLE_PREFIX:-dhundhguard-prod}"
CORS_ORIGINS="${ALLOWED_CORS_ORIGINS:-http://127.0.0.1:5173}"
USE_CONTAINER="${USE_CONTAINER:-true}"

for tool in aws sam; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "ERROR: '$tool' CLI is not installed or not on PATH." >&2
    exit 1
  fi
done

BUILD_ARGS=(--template-file "$TEMPLATE_FILE" --build-dir "$BUILD_DIR")
if [[ "$USE_CONTAINER" == "true" ]]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "ERROR: 'docker' is required when USE_CONTAINER=true for Linux arm64 Lambda builds." >&2
    exit 1
  fi
  BUILD_ARGS+=(--use-container)
fi

echo "Checking AWS caller identity..."
aws sts get-caller-identity --region "$AWS_REGION"

echo "Validating SAM template..."
sam validate --template-file "$TEMPLATE_FILE" --region "$AWS_REGION"

echo "Building Lambda artifacts..."
sam build "${BUILD_ARGS[@]}"

echo "Verifying Lambda build artifacts..."
for fn in ApiFunction CleanupFunction; do
  fn_dir="${BUILD_DIR}/${fn}"
  for entry in app mangum boto3 fastapi pydantic pydantic_settings httpx; do
    if [[ ! -d "${fn_dir}/${entry}" ]]; then
      echo "ERROR: Missing '${entry}' in ${fn_dir}" >&2
      exit 1
    fi
  done
done

echo "Deploying stack '$STACK_NAME' in '$AWS_REGION'..."
sam deploy \
  --template-file "${BUILD_DIR}/template.yaml" \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --resolve-s3 \
  --capabilities CAPABILITY_IAM \
  --no-fail-on-empty-changeset \
  --parameter-overrides \
    "Environment=${ENVIRONMENT}" \
    "DynamoDBTablePrefix=${TABLE_PREFIX}" \
    "AllowedCorsOrigins=${CORS_ORIGINS}"

echo "Deployment complete. Stack outputs:"
aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --query "Stacks[0].Outputs" \
  --output table
