#!/bin/sh
# Disposable CA and server certificate for the isolated container smoke test.
set -eu
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=PreviewTestCA \
  -addext basicConstraints=critical,CA:TRUE -keyout ca.key -out ca.crt
openssl req -new -newkey rsa:2048 -nodes -subj /CN=localhost -keyout test.key -out test.csr
printf 'subjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > test.ext
openssl x509 -req -in test.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out test.crt -days 1 -extfile test.ext
chmod 600 test.key
