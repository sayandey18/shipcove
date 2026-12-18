#!/usr/bin/env bash
# Generates a throwaway self-signed CA and a localhost server certificate for
# the e2e HTTPS target. The engine is pointed at the CA with NODE_EXTRA_CA_CERTS,
# so TLS verification stays ON during the tests.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)/work/certs"
mkdir -p "$DIR"
cd "$DIR"
if [ -f server.crt ] && [ -f ca.crt ]; then echo "certs exist in $DIR"; exit 0; fi

openssl req -x509 -newkey rsa:2048 -nodes -days 30 \
  -subj "/CN=Shipcove E2E Test CA" -keyout ca.key -out ca.crt \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -subj "/CN=localhost" \
  -keyout server.key -out server.csr 2>/dev/null
cat > server.ext <<EXT
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,IP:127.0.0.1
EXT
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 30 -out server.crt -extfile server.ext 2>/dev/null
chmod 644 server.key
echo "certs written to $DIR"
