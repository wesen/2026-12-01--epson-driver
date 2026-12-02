#!/usr/bin/env bash
# Compatibility entry point; requires --printer-uri or EPS_PRINTER_URI.
set -euo pipefail
SCRIPT_DIR=$(CDPATH= cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
REPO_ROOT=$(CDPATH= cd "$SCRIPT_DIR/../../../../../.." && pwd -P)
exec python3 "$REPO_ROOT/tools/epson_submit.py" "$@"
