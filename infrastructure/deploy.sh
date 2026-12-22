#!/usr/bin/env bash
set -euo pipefail

# Safe, non-destructive SAM deployment helper for DHUNDHGUARD backend.
# Requires: AWS CLI, AWS SAM CLI, and configured AWS credentials.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEMPLATE_FILE="${SCRIPT_DIR}/template.yaml"
STACK_NAME="${STACK_NAME:-dhundhguard-prod}"
AWS_REGION="${AWS_REGION:-ap-south-1}"
TABLE_PREFIX="${DYNAMODB_TABLE_PREFIX:-dhundhguard-prod}"
CORS_ORIGINS="${ALLOWED_CORS_ORIGINS:-http://127.0.0.1:5173}"

for tool in aws sam; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "ERROR: '$tool' CLI is not installed or not on PATH." >&2
    exit 1
  fi
done

echo "Checking AWS caller identity..."
aws sts get-caller-identity --region "$AWS_REGION"

echo "Validating SAM template..."
sam validate --template-file "$TEMPLATE_FILE" --region "$AWS_REGION"

echo "Building Lambda artifacts..."
sam build --template-file "$TEMPLATE_FILE" --use-container

echo "Deploying stack '$STACK_NAME' in '$AWS_REGION'..."
sam deploy \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --resolve-s3 \
  --capabilities CAPABILITY_IAM \
  --no-fail-on-empty-changeset \
  --parameter-overrides \
    "Environment=prod" \
    "DynamoDBTablePrefix=${TABLE_PREFIX}" \
    "AllowedCorsOrigins=${CORS_ORIGINS}"

echo "Deployment complete. Stack outputs:"
aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --region "$AWS_REGION" \
  --query "Stacks[0].Outputs" \
  --output table
