#!/usr/bin/env node
/**
 * Script to fix fixture files to match current schema requirements.
 * 
 * Usage: node packages/spec/scripts/fix-fixtures.js
 * 
 * This script:
 * 1. Adds missing `meta` object to bundles
 * 2. Fixes `evidence_context.pack` structure (decoys→decoy, withheld→retrieved)
 * 3. Ensures required arrays exist
 * 4. Fixes `bundle_id` and `commit_id` patterns (if needed)
 * 5. Validates `revision.what_changed` is array of strings
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FIXTURES_DIR = path.join(__dirname, '../fixtures/vectors');

const BUNDLE_FIXTURES = [
  'conformance_bundle_child_rev_0005.json',
  'conformance_bundle_parent_rev_0004.json',
  'conformance_bundle_rb_v1_committed_full_0002.json',
  'conformance_bundle_rb_v1_minimal_0001.json',
  'conformance_bundle_rb_v1_odd_0003.json',
  'conformance_bundle_rb_v1_published_redacted_0002.json',
];

const RECEIPT_FIXTURES = [
  'conformance_receipt_child_rev_0005.json',
  'conformance_receipt_parent_rev_0004.json',
  'conformance_receipt_v1_ledger7_0003.json',
  'conformance_receipt_v1_redacted_ledger8_0002.json',
];

function fixBundle(fixturePath) {
  const content = fs.readFileSync(fixturePath, 'utf-8');
  let bundle = JSON.parse(content);
  let changed = false;

  // 1. Add meta object if missing
  if (!bundle.meta) {
    bundle.meta = {
      api_version: '1.0.0',
      schemas_version: 'rb.v1,receipt.v1',
    };
    changed = true;
    console.log(`  ✓ Added meta object`);
  }

  // 2. Fix evidence_context.pack structure
  if (bundle.evidence_context?.pack) {
    const pack = bundle.evidence_context.pack;
    
    // Rename decoys → decoy
    if (pack.decoys !== undefined && pack.decoy === undefined) {
      pack.decoy = pack.decoys;
      delete pack.decoys;
      changed = true;
      console.log(`  ✓ Renamed decoys → decoy`);
    }
    
    // Rename withheld → retrieved
    if (pack.withheld !== undefined && pack.retrieved === undefined) {
      pack.retrieved = pack.withheld;
      delete pack.withheld;
      changed = true;
      console.log(`  ✓ Renamed withheld → retrieved`);
    }
    
    // Ensure required arrays exist
    if (!Array.isArray(pack.provided)) {
      pack.provided = pack.provided ? [pack.provided] : [];
      changed = true;
      console.log(`  ✓ Fixed provided array`);
    }
    if (!Array.isArray(pack.retrieved)) {
      pack.retrieved = [];
      changed = true;
      console.log(`  ✓ Added retrieved array`);
    }
    if (!Array.isArray(pack.decoy)) {
      pack.decoy = [];
      changed = true;
      console.log(`  ✓ Added decoy array`);
    }
  }

  // 3. Fix bundle_id pattern (if needed)
  if (bundle.bundle_id && !/^rb_\d+$/.test(bundle.bundle_id)) {
    console.warn(`  ⚠ bundle_id "${bundle.bundle_id}" doesn't match pattern ^rb_\\d+$ - manual fix needed`);
  }

  // 4. Check positions count
  const positions = bundle.debate?.debate_output?.positions;
  if (positions && Array.isArray(positions) && positions.length < 2) {
    console.warn(`  ⚠ Only ${positions.length} position(s) found, need at least 2 - manual fix needed`);
  }

  // 5. Fix revision.what_changed (convert objects to strings)
  if (bundle.revision?.what_changed) {
    const whatChanged = bundle.revision.what_changed;
    if (Array.isArray(whatChanged)) {
      const needsFix = whatChanged.some(item => typeof item === 'object' && item !== null);
      if (needsFix) {
        bundle.revision.what_changed = whatChanged.map(item => {
          if (typeof item === 'object' && item !== null) {
            // Convert object to string representation
            return JSON.stringify(item);
          }
          return String(item);
        });
        changed = true;
        console.log(`  ✓ Fixed what_changed (converted objects to strings)`);
      }
    }
  }

  // Ensure revision has all required fields
  if (bundle.revision) {
    if (!bundle.revision.parent_bundle_hash && bundle.revision.parent_bundle_hash !== null) {
      bundle.revision.parent_bundle_hash = null;
      changed = true;
      console.log(`  ✓ Added parent_bundle_hash`);
    }
    if (!bundle.revision.revision_reason) {
      bundle.revision.revision_reason = 'Initial bundle';
      changed = true;
      console.log(`  ✓ Added revision_reason`);
    }
    if (!Array.isArray(bundle.revision.what_changed)) {
      bundle.revision.what_changed = [];
      changed = true;
      console.log(`  ✓ Fixed what_changed array`);
    }
    if (!Array.isArray(bundle.revision.json_patch_rfc6902)) {
      bundle.revision.json_patch_rfc6902 = [];
      changed = true;
      console.log(`  ✓ Added json_patch_rfc6902 array`);
    }
  }

  if (changed) {
    fs.writeFileSync(fixturePath, JSON.stringify(bundle, null, 2) + '\n', 'utf-8');
    return true;
  }
  return false;
}

function fixReceipt(fixturePath) {
  const content = fs.readFileSync(fixturePath, 'utf-8');
  let receipt = JSON.parse(content);
  let changed = false;

  // Fix commit_id pattern (if needed)
  if (receipt.commit_id && !/^cmt_\d+$/.test(receipt.commit_id)) {
    console.warn(`  ⚠ commit_id "${receipt.commit_id}" doesn't match pattern ^cmt_\\d+$ - manual fix needed`);
    // Try to auto-fix common patterns
    const match = receipt.commit_id.match(/(\d+)/);
    if (match) {
      const newCommitId = `cmt_${match[1].padStart(8, '0')}`;
      receipt.commit_id = newCommitId;
      changed = true;
      console.log(`  ✓ Fixed commit_id to ${newCommitId}`);
    }
  }

  if (changed) {
    fs.writeFileSync(fixturePath, JSON.stringify(receipt, null, 2) + '\n', 'utf-8');
    return true;
  }
  return false;
}

// Main execution
console.log('Fixing fixture files...\n');

let totalFixed = 0;

// Fix bundle fixtures
console.log('Bundles:');
for (const filename of BUNDLE_FIXTURES) {
  const fixturePath = path.join(FIXTURES_DIR, filename);
  if (fs.existsSync(fixturePath)) {
    console.log(`\n${filename}:`);
    if (fixBundle(fixturePath)) {
      totalFixed++;
      console.log(`  ✓ Fixed`);
    } else {
      console.log(`  - No changes needed`);
    }
  } else {
    console.log(`\n${filename}: ⚠ File not found`);
  }
}

// Fix receipt fixtures
console.log('\n\nReceipts:');
for (const filename of RECEIPT_FIXTURES) {
  const fixturePath = path.join(FIXTURES_DIR, filename);
  if (fs.existsSync(fixturePath)) {
    console.log(`\n${filename}:`);
    if (fixReceipt(fixturePath)) {
      totalFixed++;
      console.log(`  ✓ Fixed`);
    } else {
      console.log(`  - No changes needed`);
    }
  } else {
    console.log(`\n${filename}: ⚠ File not found`);
  }
}

console.log(`\n\nDone! Fixed ${totalFixed} file(s).`);
console.log('\n⚠ Note: Some fixes require manual intervention:');
console.log('  - bundle_id/commit_id pattern mismatches');
console.log('  - Positions count < 2');
console.log('\nRun tests: pnpm --filter @trident/spec test');
