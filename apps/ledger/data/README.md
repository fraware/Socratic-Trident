# Ledger data directory

The transparency log service appends commitment records to a JSON Lines file on disk.

- **Default path:** `data/log.jsonl` (relative to the ledger process working directory), overridable with `LEDGER_LOG_PATH`.
- **Git:** `*.jsonl` files here are ignored so local and deployment log state is never committed.

The service creates the file on first write if it does not exist.
