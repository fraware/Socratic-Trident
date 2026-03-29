#!/usr/bin/env node

/**
 * Schema Validation Script
 * 
 * Ensures UI contracts match canonical schemas byte-for-byte (or are compatible).
 * This script prevents schema drift between UI and backend.
 * 
 * Usage:
 *   node scripts/validate-schemas.mjs
 * 
 * Exit codes:
 *   0 - All schemas match
 *   1 - Schema drift detected
 */

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");

// Schema pairs to validate
const SCHEMA_PAIRS = [
  {
    canonical: "packages/spec/ui-contract/bundle.schema.json",
    ui: "apps/ui/src/contracts/bundle.contract.json",
    name: "Bundle schema",
  },
  {
    canonical: "packages/spec/ui-contract/receipt.schema.json",
    ui: "apps/ui/src/contracts/receipt.contract.json",
    name: "Receipt schema",
  },
];

/**
 * Deep comparison of JSON schemas, allowing UI contracts to be subsets
 * of canonical schemas (UI contracts may only validate fields UI relies on).
 * 
 * Note: UI contracts may validate a wrapper structure (e.g., with session_id)
 * while canonical schemas validate the bundle itself (with bundle_id).
 * This is acceptable for v0 as long as the fields that overlap match.
 */
/**
 * Resolve a property from the canonical schema when the UI contract uses a
 * denormalized top-level field (e.g. positions under debate.debate_output).
 */
function resolveCanonicalProperty(canonical, field) {
  const root = canonical.properties;
  if (!root) return null;
  if (root[field]) return root[field];
  const fromDebateOutput = root.debate?.properties?.debate_output?.properties?.[field];
  if (fromDebateOutput) return fromDebateOutput;
  const fromSth = root.sth?.properties?.[field];
  if (fromSth) return fromSth;
  return null;
}

function schemasCompatible(canonical, ui) {
  // Check that UI contract required fields are present in canonical
  // OR are UI-specific additions (like session_id wrapper)
  if (ui.required && Array.isArray(ui.required)) {
    for (const field of ui.required) {
      // Allow UI-specific fields (session_id, created_at) that may be added by UI
      const uiSpecificFields = ["session_id", "created_at", "session", "leaf_hash"];
      if (uiSpecificFields.includes(field)) {
        // These are UI-specific and don't need to be in canonical
        continue;
      }
      
      if (!canonical.required || !canonical.required.includes(field)) {
        // Check if field exists in canonical properties
        if (!canonical.properties || !canonical.properties[field]) {
          return {
            compatible: false,
            reason: `UI requires field "${field}" but it's not in canonical schema`,
          };
        }
      }
    }
  }

  // Check that UI contract properties match canonical (UI can be subset)
  // UI contracts may only validate fields the UI relies on, but those fields must match canonical
  if (ui.properties && canonical.properties) {
    for (const [field, uiProp] of Object.entries(ui.properties)) {
      // Allow UI-specific fields that may be added by UI layer
      const uiSpecificFields = ["session_id", "created_at", "session", "leaf_hash"];
      if (uiSpecificFields.includes(field)) {
        // These are UI-specific wrapper fields, skip validation
        continue;
      }
      
      const canonicalProp = resolveCanonicalProperty(canonical, field);
      if (!canonicalProp) {
        // Check nested properties (e.g., commitment.bundle_hash)
        const nestedPath = field.split(".");
        let current = canonical.properties;
        let found = false;
        for (const segment of nestedPath) {
          if (current[segment]?.properties) {
            current = current[segment].properties;
            found = true;
          } else if (current[segment]) {
            // Found the property but it's not nested
            found = true;
            break;
          } else {
            found = false;
            break;
          }
        }
        if (!found) {
          return {
            compatible: false,
            reason: `UI contract includes field "${field}" not in canonical schema`,
          };
        }
        // If we got here, the nested path exists, continue
        continue;
      }

      // Check type compatibility
      if (uiProp.type && canonicalProp.type && uiProp.type !== canonicalProp.type) {
        return {
          compatible: false,
          reason: `Field "${field}" type mismatch: UI has ${uiProp.type}, canonical has ${canonicalProp.type}`,
        };
      }
    }
  }

  // Check schema version identifiers match
  // UI contracts may have different $id, but version strings should match
  const uiVersion = extractVersion(ui);
  const canonicalVersion = extractVersion(canonical);
  
  if (uiVersion && canonicalVersion && uiVersion !== canonicalVersion) {
    return {
      compatible: false,
      reason: `Schema version mismatch: UI contract references "${uiVersion}", canonical schema uses "${canonicalVersion}"`,
    };
  }
  
  // If canonical has bundle_version/receipt_version enum, UI contract should be compatible with that version
  if (canonicalVersion && !uiVersion) {
    // UI contract doesn't specify version - this is acceptable for subset contracts
    // but we should warn if the canonical version changes
  }

  return { compatible: true };
}

/**
 * Extract version identifier from schema
 */
function extractVersion(schema) {
  // Check bundle_version enum for bundle schema
  if (schema.properties?.bundle_version?.enum) {
    return schema.properties.bundle_version.enum[0];
  }
  
  // Check receipt_version enum for receipt schema
  if (schema.properties?.receipt_version?.enum) {
    return schema.properties.receipt_version.enum[0];
  }
  
  // Check $id for version info
  if (schema.$id) {
    const match = schema.$id.match(/\.(v\d+)/);
    if (match) {
      return match[1];
    }
  }
  
  return null;
}

/**
 * Main validation function
 */
function validateSchemas() {
  let hasErrors = false;
  const errors = [];

  for (const pair of SCHEMA_PAIRS) {
    try {
      const canonicalPath = join(rootDir, pair.canonical);
      const uiPath = join(rootDir, pair.ui);

      const canonical = JSON.parse(readFileSync(canonicalPath, "utf-8"));
      const ui = JSON.parse(readFileSync(uiPath, "utf-8"));

      const result = schemasCompatible(canonical, ui);

      if (!result.compatible) {
        hasErrors = true;
        errors.push(`❌ ${pair.name}: ${result.reason}`);
        errors.push(`   Canonical: ${pair.canonical}`);
        errors.push(`   UI: ${pair.ui}`);
      } else {
        console.log(`✅ ${pair.name}: Compatible`);
      }
    } catch (error) {
      hasErrors = true;
      errors.push(`❌ ${pair.name}: Error reading files`);
      errors.push(`   ${error.message}`);
    }
  }

  if (hasErrors) {
    console.error("\n❌ Schema validation failed:");
    errors.forEach((err) => console.error(err));
    console.error("\nTo fix:");
    console.error("1. Update UI contracts to match canonical schemas");
    console.error("2. Or update canonical schemas if UI contracts are correct");
    console.error("3. Run this script again to verify");
    process.exit(1);
  } else {
    console.log("\n✅ All schemas are compatible");
    process.exit(0);
  }
}

// Run validation
validateSchemas();
