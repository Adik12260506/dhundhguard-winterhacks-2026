# AWS SAM custom build rules for DHUNDHGUARD Lambda functions.
# Installs runtime dependencies from requirements-lambda.txt directly into
# $(ARTIFACTS_DIR) without modifying tracked requirements files.
# For Linux arm64 Lambda compatibility, run `sam build --use-container`.

.PHONY: build-ApiFunction build-CleanupFunction

PYTHON ?= python3
REQUIREMENTS_FILE := requirements-lambda.txt

define build_lambda_artifact
	@test -n "$(ARTIFACTS_DIR)" || (echo "ERROR: ARTIFACTS_DIR is not set." >&2; exit 1)
	@test -f "$(REQUIREMENTS_FILE)" || (echo "ERROR: $(REQUIREMENTS_FILE) not found." >&2; exit 1)
	@mkdir -p "$(ARTIFACTS_DIR)"
	$(PYTHON) -m pip install --no-cache-dir --upgrade -r "$(REQUIREMENTS_FILE)" --target "$(ARTIFACTS_DIR)"
	rm -rf "$(ARTIFACTS_DIR)/app"
	cp -R app "$(ARTIFACTS_DIR)/app"
	find "$(ARTIFACTS_DIR)/app" -type d -name "__pycache__" -exec rm -rf {} +
	find "$(ARTIFACTS_DIR)/app" -type f -name "*.py[cod]" -delete
endef

build-ApiFunction:
	$(build_lambda_artifact)

build-CleanupFunction:
	$(build_lambda_artifact)
