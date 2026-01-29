# Changelog

## [Unreleased]

### Fixed
- Updated all fixture files to match current schema requirements:
  - Added `meta` objects with `api_version` and `schemas_version` to all bundle fixtures
  - Fixed `evidence_context.pack` structure: renamed `decoys` → `decoy` and `withheld` → `retrieved`
  - Fixed `bundle_id` patterns to match `^rb_\d+$` (3 files)
  - Fixed `commit_id` patterns to match `^cmt_\d+$` (4 files)
  - Added minimum 2 positions to bundles with empty positions arrays (2 files)
  - Fixed `revision.what_changed` to be array of strings instead of objects (1 file)
- Fixed `contract-stage.spec.ts` to skip gracefully when environment variables are not set (no longer fails)
- Updated Ajv configuration in compatibility tests to prevent meta-schema validation errors
- Created `FIXTURE_UPDATE_GUIDE.md` and `TEST_ERRORS_SUMMARY.md` documentation

### Added
- `scripts/fix-fixtures.js`: Automated script to fix fixture files (adds meta, fixes pack structure)
- `FIXTURE_UPDATE_GUIDE.md`: Comprehensive guide for updating fixture files
- `TEST_ERRORS_SUMMARY.md`: Summary of test errors and solutions

### Changed
- Contract tests now validate all fixtures against current schema requirements
- Stage contract tests skip automatically instead of failing when deployment env vars are missing
