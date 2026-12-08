#!/usr/bin/env bash
# Local production release script for TaxSorted using operator-owned local auth
# (flyctl + wrangler) and optional scoped Keychain secrets via `with-taxsorted`.
#
# Preserves the same safety sequence as .github/workflows/deploy.yml:
#   1. Clean Git tree + local Fly/Wrangler auth check
#   2. Record Fly.io API and Cloudflare Pages rollback points before changes
#   3. Verify append-only public-funding and central release ledger prefixes
#   4. Quality gate (tests, infra, lint, typecheck, validate:learn, prod audit, build, check-build)
#   5. HMRC fraud-header validation (when HMRC_* + GOV_VENDOR_PUBLIC_IP are set)
#   6. Deploy API FIRST to Fly.io, then verify live API contracts + publication state
#   7. Build closed/aligned frontend artifact, verify zero leakage & 36-page contract
#   8. Deploy frontend to Cloudflare Pages, then run live smoke-frontend.sh + /llms.txt check

set -euo pipefail

CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-cf4198e651bf3009877d49f688c9d88e}"
CLOUDFLARE_PAGES_PROJECT="${CLOUDFLARE_PAGES_PROJECT:-taxsorted}"
FLY_APP="${FLY_APP:-taxsorted-api}"

DRY_RUN=false
IN_PLACE_API=false
SKIP_QUALITY_GATE=false
PUBLIC_DATA_ENABLED="${UK_PROFESSIONAL_OPPORTUNITIES_PUBLIC_DATA_ENABLED:-false}"
EMERGENCY_STOP="${UK_PROFESSIONAL_OPPORTUNITIES_EMERGENCY_STOP:-true}"

usage() {
  cat >&2 <<'EOF'
Usage: scripts/release/deploy-local.sh [options]

Options:
  --dry-run            Run preflight, rollback capture, ledger checks, quality gate,
                       and closed-gate frontend verification without deploying.
  --in-place           Roll out API onto existing Fly machines without creating an
                       ephemeral release_command VM (uses --skip-release-command
                       --update-only --strategy rolling; api/src/index.ts still runs
                       advisory-locked migrate() before listening on :8080).
  --skip-quality-gate  Skip local npm test/lint/typecheck/learn/audit if already verified
                       on this exact commit SHA.
  -h, --help           Show this help text.

Optional environment variables (inject via `with-taxsorted run`):
  TAX_EXPERT_CANARY_API_KEY   Enables full authenticated scripts/release/smoke-api.sh.
  HMRC_CLIENT_ID, HMRC_CLIENT_SECRET, GOV_VENDOR_PUBLIC_IP
                              Enables live HMRC sandbox validate:fraud-headers preflight.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --in-place)
      IN_PLACE_API=true
      shift
      ;;
    --skip-quality-gate)
      SKIP_QUALITY_GATE=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 64
      ;;
  esac
done

# Ensure we run from the repository root.
if [[ ! -f "package.json" || ! -f "api/fly.toml" || ! -f "scripts/release/smoke-frontend.sh" ]]; then
  echo "Run scripts/release/deploy-local.sh from the TaxSorted repository root." >&2
  exit 64
fi

# Require a clean Git working tree so the deployed artifact maps 1:1 to a commit SHA.
if [[ -n "$(git status --porcelain)" ]]; then
  echo "Refusing to deploy from a dirty Git working tree. Commit or stash changes first." >&2
  git status --short >&2
  exit 1
fi

COMMIT_SHA="$(git rev-parse HEAD)"
echo "==> Release commit: ${COMMIT_SHA}"

# Check local CLI sessions (never prints credentials).
echo "==> Verifying local Fly.io and Cloudflare Wrangler authentication"
flyctl auth whoami >/dev/null
CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID}" npx --no-install wrangler whoami >/dev/null

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

# Capture production rollback points before any mutation.
echo "==> Capturing production rollback points"
fly_status="${TMP_DIR}/fly-status-before.json"
flyctl status --app "${FLY_APP}" --json >"${fly_status}"
fly_target="$(
  jq --compact-output --exit-status '
    [
      .Machines[]
      | {
          release_version: .config.metadata.fly_release_version,
          release_id: .config.metadata.fly_release_id,
          image: .config.image
        }
    ]
    | unique
    | if length == 1 then .[0]
      else error("Fly Machines do not share one release and image")
      end
    | select([.release_version, .release_id, .image] | all(type == "string" and length > 0))
  ' "${fly_status}"
)"
echo "    Fly.io rollback: ${fly_target}"

pages_before="$(
  CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID}" \
    npx --no-install wrangler pages deployment list \
      --project-name="${CLOUDFLARE_PAGES_PROJECT}" \
      --environment=production | head -n 8
)"
echo "    Cloudflare Pages recent production deployments:"
printf '%s\n' "${pages_before}"

# Append-only public-funding change prefix check.
echo "==> Verifying append-only public-funding and central release ledgers"
pf_resp="${TMP_DIR}/public-funding-changes-before.json"
pf_prefix="${TMP_DIR}/public-funding-prefix.json"
pf_status="$(curl --silent --show-error --connect-timeout 10 --max-time 30 \
  --retry 4 --retry-delay 2 --retry-all-errors \
  --header 'Cache-Control: no-cache' \
  --output "${pf_resp}" --write-out '%{http_code}' \
  'https://api.taxsorted.io/v1/public-funding/uk/changes?limit=100')"
if [[ "${pf_status}" != "200" ]]; then
  echo "Could not capture live public-funding change feed (HTTP ${pf_status}); refusing to deploy." >&2
  exit 1
fi
jq --exit-status '.schema == "taxsorted.uk.public-funding.changes/1" and .page.hasMore == false and (.data | type == "array")' "${pf_resp}" >/dev/null
jq '.data' "${pf_resp}" >"${pf_prefix}"
jq --exit-status --slurpfile before "${pf_prefix}" \
  '($before[0]) as $old | (length >= ($old | length)) and (.[0:($old | length)] == $old)' \
  research/uk/public-funding/data/uk-public-funding-release-history.json >/dev/null

rl_resp="${TMP_DIR}/release-ledger-before.json"
rl_prefix="${TMP_DIR}/release-ledger-prefix.json"
rl_status="$(curl --silent --show-error --connect-timeout 10 --max-time 30 \
  --retry 4 --retry-delay 2 --retry-all-errors \
  --header 'Cache-Control: no-cache' \
  --output "${rl_resp}" --write-out '%{http_code}' \
  'https://api.taxsorted.io/v1/open-data/releases')"
if [[ "${rl_status}" != "200" ]]; then
  echo "Could not capture live release ledger (HTTP ${rl_status}); refusing to deploy." >&2
  exit 1
fi
jq --exit-status '.schema == "taxsorted.open-data-release-ledger/1" and (.checkpoints | type == "array")' "${rl_resp}" >/dev/null
jq '.checkpoints' "${rl_resp}" >"${rl_prefix}"
jq --exit-status --slurpfile before "${rl_prefix}" \
  '($before[0]) as $old | (length >= ($old | length)) and (.[0:($old | length)] == $old)' \
  api/src/release-checkpoints.json >/dev/null
echo "    Ledger prefix checks passed."

# Local quality gate.
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
TEST_NODE_OPTS="${NODE_OPTIONS:-}"
if [[ "${NODE_MAJOR}" -ge 25 && "${TEST_NODE_OPTS}" != *"--no-experimental-webstorage"* ]]; then
  TEST_NODE_OPTS="${TEST_NODE_OPTS:+${TEST_NODE_OPTS} }--no-experimental-webstorage"
fi

if [[ "${SKIP_QUALITY_GATE}" != true ]]; then
  echo "==> Running full local quality gate"
  NODE_OPTIONS="${TEST_NODE_OPTS}" npm test
  npm run test:infrastructure
  npm run lint --workspace frontend
  npm run typecheck
  npm run validate:learn
  npm audit --omit=dev --audit-level=high
fi

# Optional HMRC fraud-prevention header validation (when local Keychain creds are injected).
if [[ -n "${HMRC_CLIENT_ID:-}" && -n "${HMRC_CLIENT_SECRET:-}" && -n "${GOV_VENDOR_PUBLIC_IP:-}" ]]; then
  echo "==> Validating fraud-prevention headers against HMRC Test API"
  npm run validate:fraud-headers --workspace api
else
  echo "==> Skipping HMRC Test API fraud-header validation (set HMRC_CLIENT_ID, HMRC_CLIENT_SECRET, GOV_VENDOR_PUBLIC_IP via 'with-taxsorted' to run locally)"
fi

if [[ "${DRY_RUN}" == true ]]; then
  echo "==> Dry run: building and checking closed-gate frontend artifact without deploying"
  UK_PROFESSIONAL_OPPORTUNITIES_PUBLIC_DATA_ENABLED=false \
  UK_PROFESSIONAL_OPPORTUNITIES_EMERGENCY_STOP=true \
    npm run build
  node scripts/release/frontend-contract.mjs check-build
  echo "==> Dry run passed cleanly for ${COMMIT_SHA}. No production changes were made."
  exit 0
fi

# Step 1 of live deploy: API ships FIRST.
echo "==> Deploying API to Fly.io (${FLY_APP})"
if [[ "${IN_PLACE_API}" == true ]]; then
  build_log="${TMP_DIR}/fly-build.log"
  flyctl deploy -c api/fly.toml --remote-only --build-only | tee "${build_log}"
  built_image="$(awk '/^image:[[:space:]]+/ { print $2 }' "${build_log}" | tail -n 1)"
  if [[ -z "${built_image}" ]]; then
    echo "Could not determine built Fly image from --build-only output." >&2
    exit 1
  fi
  flyctl deploy -c api/fly.toml \
    --image "${built_image}" \
    --skip-release-command \
    --update-only \
    --strategy rolling
else
  flyctl deploy -c api/fly.toml --remote-only
fi

# Step 2 of live deploy: verify live API & determine exact professional-opportunities state.
API_PO_STATE="closed"
if [[ -n "${TAX_EXPERT_CANARY_API_KEY:-}" ]]; then
  echo "==> Running full live API smoke suite (scripts/release/smoke-api.sh)"
  gh_out="${TMP_DIR}/github-output.txt"
  : >"${gh_out}"
  RUNNER_TEMP="${TMP_DIR}" GITHUB_OUTPUT="${gh_out}" bash scripts/release/smoke-api.sh
  API_PO_STATE="$(awk -F= '$1 == "professional_opportunities_state" { print $2 }' "${gh_out}" | tail -n 1)"
  API_PO_STATE="${API_PO_STATE:-closed}"
else
  echo "==> Verifying live public API contracts (set TAX_EXPERT_CANARY_API_KEY via 'with-taxsorted' for authenticated smoke-api.sh checks)"
  curl --fail --silent --show-error https://api.taxsorted.io/v1/health >/dev/null
  curl --fail --silent --show-error https://api.taxsorted.io/v1/wake >/dev/null
  curl --fail --silent --show-error https://api.taxsorted.io/v1/agent/tools >/dev/null
  curl --fail --silent --show-error https://api.taxsorted.io/llms.txt >/dev/null
  curl --fail --silent --show-error https://api.taxsorted.io/agent.txt -o "${TMP_DIR}/live-api-agent.txt"
  cmp --silent frontend/public/agent.txt "${TMP_DIR}/live-api-agent.txt"
  po_http="$(curl --silent --output /dev/null --write-out '%{http_code}' https://api.taxsorted.io/v1/professional-opportunities/uk)"
  if [[ "${po_http}" == "200" ]]; then
    API_PO_STATE="open"
  elif [[ "${po_http}" == "503" ]]; then
    API_PO_STATE="closed"
  else
    echo "Unexpected HTTP ${po_http} from /v1/professional-opportunities/uk; refusing to advance frontend." >&2
    exit 1
  fi
fi
echo "    Live API professional-opportunities state: ${API_PO_STATE}"

# Step 3 of live deploy: align frontend publication gate strictly to live API state.
FRONTEND_STATE="closed"
EFFECTIVE_PUBLIC="false"
EFFECTIVE_STOP="true"
if [[ "${PUBLIC_DATA_ENABLED}" == "true" && ( -z "${EMERGENCY_STOP}" || "${EMERGENCY_STOP}" == "false" ) && "${API_PO_STATE}" == "open" ]]; then
  FRONTEND_STATE="open"
  EFFECTIVE_PUBLIC="true"
  EFFECTIVE_STOP="false"
fi

echo "==> Building exact frontend release (state: ${FRONTEND_STATE})"
UK_PROFESSIONAL_OPPORTUNITIES_PUBLIC_DATA_ENABLED="${EFFECTIVE_PUBLIC}" \
UK_PROFESSIONAL_OPPORTUNITIES_EMERGENCY_STOP="${EFFECTIVE_STOP}" \
  npm run build

# Verify edge gate & zero leakage before uploading.
opportunities_page='frontend/out/uk/opportunities/index.html'
scrutiny_page='frontend/out/uk/regulator-scrutiny/index.html'
test -f "${opportunities_page}"
test -f "${scrutiny_page}"
test -f frontend/out/_worker.js
test -f frontend/out/_routes.json
grep --fixed-strings --quiet '"taxsorted.uk.professional-opportunity-edge-gate/1"' frontend/out/_worker.js
grep --fixed-strings --quiet "\"state\":\"${FRONTEND_STATE}\"" frontend/out/_worker.js
grep --fixed-strings --quiet '"/uk/opportunities/*"' frontend/out/_routes.json
grep --fixed-strings --quiet '"/uk/regulator-scrutiny/*"' frontend/out/_routes.json
if [[ "${FRONTEND_STATE}" == "closed" ]]; then
  grep --fixed-strings --quiet 'This research is awaiting its required independent review.' "${opportunities_page}"
  grep --fixed-strings --quiet 'This evidence ledger is awaiting its required independent review.' "${scrutiny_page}"
  for protected_phrase in \
    'Commercial-property fixtures' \
    'Most automated-penalty decisions reviewed in 2025 to 2026 were cancelled' \
    'Business rates valuation, property state and list correction' \
    'Schedule 36 information notices and privilege'
  do
    if grep --recursive --fixed-strings --quiet "${protected_phrase}" frontend/out; then
      echo "Protected UK professional-opportunity content leaked into closed frontend artifact." >&2
      exit 1
    fi
  done
fi
node scripts/release/frontend-contract.mjs check-build

# Step 4 of live deploy: Cloudflare Pages deployment + live smoke checks.
echo "==> Deploying frontend/out to Cloudflare Pages (${CLOUDFLARE_PAGES_PROJECT}, branch main)"
(
  cd frontend
  CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID}" \
    npx --no-install wrangler pages deploy out \
      --project-name="${CLOUDFLARE_PAGES_PROJECT}" \
      --branch=main \
      --commit-hash="${COMMIT_SHA}" \
      --commit-dirty=false
)

echo "==> Running live frontend smoke suite (scripts/release/smoke-frontend.sh)"
RUNNER_TEMP="${TMP_DIR}" \
FRONTEND_PROFESSIONAL_OPPORTUNITIES_STATE="${FRONTEND_STATE}" \
  bash scripts/release/smoke-frontend.sh

curl --fail --silent --show-error --location https://taxsorted.io/llms.txt -o "${TMP_DIR}/live-llms.txt"
cmp --silent frontend/public/llms.txt "${TMP_DIR}/live-llms.txt"

echo "==> Production release complete and verified for ${COMMIT_SHA}."
