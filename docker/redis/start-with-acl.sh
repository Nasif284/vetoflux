#!/bin/sh
# Local dev only: starts Redis with the default user, S4's config publisher (s4_control)
# and the edge gateway (s1_gateway).
# In AWS, Terraform creates the users. Both services' rules equal the ones in packages/testkit.
# Security: the file holds password hashes, so no character in a password can add an ACL rule.
set -eu
: "${REDIS_PASSWORD:?set REDIS_PASSWORD in .env}"
: "${REDIS_S4_CONTROL_PASSWORD:?set REDIS_S4_CONTROL_PASSWORD in .env}"
: "${REDIS_S1_GATEWAY_PASSWORD:?set REDIS_S1_GATEWAY_PASSWORD in .env}"

hash_of() {
  printf '%s' "$1" | sha256sum | cut -d ' ' -f 1
}

ACL_FILE=/tmp/users.acl
umask 077
cat > "$ACL_FILE" <<ACL
user default on #$(hash_of "$REDIS_PASSWORD") ~* &* +@all
user s4_control on #$(hash_of "$REDIS_S4_CONTROL_PASSWORD") resetchannels -@all ~cfg:* &cfg:v1:changed +set +hset +hget +hmget +exists +del +expire +persist +evalsha +script|load +publish +ping
user s1_gateway on #$(hash_of "$REDIS_S1_GATEWAY_PASSWORD") resetchannels -@all %R~cfg:* &cfg:v1:changed +get +hmget +subscribe +ping
ACL

exec redis-server --aclfile "$ACL_FILE" --appendonly yes
