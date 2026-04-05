# Schemas and API contracts

Single guide for canonical JSON/OpenAPI sources, UI subset contracts, version headers, bump rules, and CI checks.

**See also:** [Documentation index](README.md), [packages/spec/README.md](../packages/spec/README.md), [packages/spec/ui-contract/README.md](../packages/spec/ui-contract/README.md).

## Canonical sources

**Authoritative contracts** live in `packages/spec/ui-contract/`:

- `bundle.schema.json` — ResponseBundle (`rb.v1`)
- `receipt.schema.json` — Receipt (`receipt.v1`)
- `openapi.yaml` — HTTP API

**UI fixtures (v0)** in `apps/ui/src/contracts/` validate a subset the UI depends on (`bundle.contract.json`, `receipt.contract.json`, `evidence-strict-fail.contract.json`, etc.).

**Runtime validation:** `apps/ui/src/lib/contracts.ts` (tests in `contracts.test.ts`).

UI contracts are **subset validators**: overlapping fields must match the canonical schema types and version strings.

## Version headers

The API sends:

- `X-API-Version: 1.0.0` — semver API version
- `X-Schemas-Version: rb.v1,receipt.v1` — comma-separated schema versions

Bundles include `bundle_version` (e.g. `rb.v1`) which must align with `X-Schemas-Version`.

## UI expectations and compatibility

Configured in `apps/ui/src/lib/config.ts` (see `UI_EXPECTED_VERSIONS`).

`assessCompatibility()` returns:

| Level | Meaning |
|-------|--------|
| **ok** | API major matches; schema majors match (`rb.v1`, `rb.v1.1`, …). |
| **warn** | Missing headers or minor schema drift; UI may still render. |
| **block** | API or schema **major** mismatch; UI must not render debate results. |

`parseSchemaVersion` accepts forms like `rb.v1`, `rb.1` (legacy), and comma-separated lists.

User-facing errors include guidance when versions block rendering.

## CI validation

```bash
pnpm validate:schemas
```

`scripts/validate-schemas.mjs` checks UI contracts against canonical schemas and version identifiers. CI runs this in `.github/workflows/ci.yml`.

## When schemas change

1. Update canonical files under `packages/spec/ui-contract/`.
2. Run `pnpm validate:schemas`.
3. Adjust UI contracts in `apps/ui/src/contracts/` if the UI-owned subset changed.
4. If majors change, update `UI_EXPECTED_VERSIONS` in `apps/ui/src/lib/config.ts`.
5. Run `pnpm --filter @trident/spec test` and UI tests as needed.

Prefer **optional fields** and **minor** schema bumps for additive changes so older UIs keep working.

### Direct imports (preferred pattern)

The UI can import canonical JSON from `@trident/spec` (Vite workspace resolution). Example:

```typescript
import bundleSchema from '@trident/spec/ui-contract/bundle.schema.json';
```

## Version format and bump rules

### API (`X-API-Version`)

- **Major** (X.0.0): breaking HTTP contract changes.
- **Minor** (x.Y.0): new endpoints, additive optional fields, schema minor bumps.
- **Patch** (x.y.Z): fixes, non-breaking.

### Schemas (`X-Schemas-Version`)

Examples: `rb.v1`, `rb.v1.1` (additive), `rb.v2` (breaking).

**Major bump** (`rb.v1` → `rb.v2`) only for incompatible changes: removed required fields, new required fields without default, type changes, incompatible semantics, removed enum values clients rely on.

**Minor bump** (`rb.v1` → `rb.v1.1`) for additive optional fields, new optional objects, new enum values if clients tolerate unknowns, relaxed constraints.

### Compatibility matrix (summary)

- Old bundle `rb.v1` with UI expecting `rb.v1.1`: typically **warn**, render with missing optional fields ignored.
- New bundle `rb.v1.1` with UI expecting `rb.v1`: typically **warn**, extra fields ignored.
- `rb.v2` vs UI expecting `rb.v1`: **block**.

## Version header examples

Initial:

```
X-API-Version: 1.0.0
X-Schemas-Version: rb.v1,receipt.v1
```

After additive schema change:

```
X-API-Version: 1.1.0
X-Schemas-Version: rb.v1.1,receipt.v1
```

After breaking schema change:

```
X-API-Version: 2.0.0
X-Schemas-Version: rb.v2,receipt.v1
```

## Migration and testing

**Additive (minor) workflow:** add optional properties → bump schema minor → bump API minor → update fixtures optionally → no mandatory UI code change.

**Breaking (major) workflow:** plan deprecation, dual support if needed, migration notes, coordinated UI + API rollout.

Contract tests in `packages/spec/test/` cover advertised versions and compatibility assumptions. Extend them when bumping versions.

## References

- `packages/spec/VERSION_BUMP_RULES.md`
- `packages/spec/ui-contract/VERSIONING.md`
- `apps/ui/src/lib/config.ts`
- `packages/spec/test/contract.spec.ts`
