# Standalone Vukuf / Oracle deployment

The existing Cloudflare Worker entrypoint and browser protocol stay intact.
The Node.js adapter hosts the same vault logic with persistent SQLite databases
and serializes each vault's operations. The web application is built from
this checkout. No account data, pairing tokens, recovery files, certificates
or tunnel credentials belong in this repository.

## Build from the repository root

```sh
docker build -f deploy/oracle/Dockerfile -t vukuf-selfhost .
```

Run with a named volume for /data, a read-only root filesystem, a non-root user,
and a loopback-only port (for example 127.0.0.1:8080). Keep the process behind a
trusted HTTPS reverse proxy or tunnel; configure PUBLIC_ORIGIN to the exact
external HTTPS origin, with matching Host. In public mode, new vault creation
is disabled. Create/initialize an owner vault only while privately reachable,
then publish it. Do not expose the private initialization service.

## Migration and operation

1. Export an up-to-date backup from the old Vukuf client. Retain the old vault
   and check record count, activity count, IDs, and running session.
2. Import into a fresh vault using the existing encrypted protocol over a trusted
   private connection. Verify a complete decrypted read-back of the projection.
   Snapshot migration preserves records but not all prior CRDT revisions.
3. Back up the encrypted vault database and recovery credentials securely.
   Use the new server's exact origin when generating a recovery package.
4. Publish HTTPS only after verifying the server, access controls and a restart.
   Re-pair the clients at the new origin. Do not remove the old deployment until
   every client has switched and the new data is verified.

Do not print or log bearer credentials, invitation fragments, recovery codes or
decrypted records. Keep backups separately from the live container volume.

## Test (synthetic records only)

```sh
npm ci
./node_modules/.bin/esbuild worker/index.ts --bundle --platform=node --format=esm --target=node24 --alias:cloudflare:workers=./deploy/oracle/durable-object.mjs --outfile=deploy/oracle/worker.mjs
./node_modules/.bin/vitest run deploy/oracle/tests/revision.test.ts
```

The revision suite covers racing encrypted commits, revision conflicts, MCP
writes and packet pagination. Device pairing and physical iOS recovery should
also be verified before a public cutover.
