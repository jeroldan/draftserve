#!/bin/sh
# Builds Draft§erve for Firefox and has Mozilla sign it as a private ("unlisted") add-on.
# The signed .xpi lands in draftserve/signed/. Install it once; it stays after Firefox restarts.
#
# Needs your Mozilla API key and secret (see README, "Permanent install in Firefox") in
#   ~/.config/draftserve/amo.env
# as two lines:
#   WEB_EXT_API_KEY=user:12345678:123
#   WEB_EXT_API_SECRET=abc...
#
# Mozilla signs each version number only once, so bump the version before signing again.
set -e
cd "$(dirname "$0")/.."

KEYS="${DRAFTSERVE_AMO_KEYS:-$HOME/.config/draftserve/amo.env}"
if [ ! -f "$KEYS" ]; then
	echo "Missing $KEYS (your Mozilla API key and secret). See README, \"Permanent install in Firefox\"." >&2
	exit 1
fi
set -a
. "$KEYS"
set +a

npx pnpm@9 build:firefox
npx -y web-ext@8 sign \
	--channel unlisted \
	--source-dir packages/plugin/build \
	--artifacts-dir ../signed
echo "Signed file: $(ls -t ../signed/*.xpi | head -1)"
