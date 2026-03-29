#!/usr/bin/env node
/**
 * CLI tool: st-verify
 * Verifies bundles, receipts, disclosed leaves, and revision chains.
 */

import {
  verifyReceipt,
  verifyDisclosedLeavesFile,
  verifyRevisionChainFiles,
  loadBundle,
  loadReceipt,
  loadDisclosedLeaves
} from "./index.js";

function printUsage() {
  console.error(`
Usage: st-verify <command> [options]

Commands:
  receipt    Verify a bundle against a receipt
    --bundle <file>     Path to bundle JSON file
    --receipt <file>    Path to receipt JSON file

  disclosed  Verify disclosed leaves file
    --file <file>       Path to disclosed leaves JSON file

  revision   Verify revision chain
    --parent <file>     Path to parent bundle JSON file
    --child <file>      Path to child bundle JSON file

Examples:
  st-verify receipt --bundle bundle.json --receipt receipt.json
  st-verify disclosed --file disclosed_leaves.json
  st-verify revision --parent parent.json --child child.json
`);
}

function parseArgs(): {
  command: string;
  options: Record<string, string>;
} {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    printUsage();
    process.exit(1);
  }

  const command = args[0]!;
  const options: Record<string, string> = {};

  for (let i = 1; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];

    if (!key || !key.startsWith("--") || !value) {
      console.error(`Error: Invalid argument format: ${key || ""} ${value || ""}`);
      printUsage();
      process.exit(1);
    }

    const optionKey = key.slice(2);
    if (optionKey) {
      options[optionKey] = value;
    }
  }

  return { command, options };
}

function main() {
  const { command, options } = parseArgs();

  try {
    switch (command) {
      case "receipt": {
        const bundlePath = options.bundle;
        const receiptPath = options.receipt;
        if (!bundlePath || !receiptPath) {
          console.error(
            "Error: --bundle and --receipt are required for receipt command"
          );
          printUsage();
          process.exit(1);
        }

        const bundle = loadBundle(bundlePath);
        const receipt = loadReceipt(receiptPath);
        const result = verifyReceipt(bundle, receipt);

        if (result.ok) {
          console.log("✓ Receipt verification passed");
          process.exit(0);
        } else {
          console.error("✗ Receipt verification failed:");
          for (const error of result.errors) {
            console.error(`  - ${error}`);
          }
          process.exit(1);
        }
      }
        break;

      case "disclosed": {
        const filePath = options.file;
        if (!filePath) {
          console.error("Error: --file is required for disclosed command");
          printUsage();
          process.exit(1);
        }

        const disclosedLeaves = loadDisclosedLeaves(filePath);
        const result = verifyDisclosedLeavesFile(disclosedLeaves);

        if (result.ok) {
          console.log("✓ Disclosed leaves verification passed");
          process.exit(0);
        } else {
          console.error("✗ Disclosed leaves verification failed:");
          for (const error of result.errors) {
            console.error(`  - ${error}`);
          }
          process.exit(1);
        }
      }
        break;

      case "revision": {
        const parentPath = options.parent;
        const childPath = options.child;
        if (!parentPath || !childPath) {
          console.error(
            "Error: --parent and --child are required for revision command"
          );
          printUsage();
          process.exit(1);
        }

        const parentBundle = loadBundle(parentPath);
        const childBundle = loadBundle(childPath);
        const result = verifyRevisionChainFiles(parentBundle, childBundle);

        if (result.ok) {
          console.log("✓ Revision chain verification passed");
          process.exit(0);
        } else {
          console.error("✗ Revision chain verification failed:");
          for (const error of result.errors) {
            console.error(`  - ${error}`);
          }
          process.exit(1);
        }
      }
        break;

      default: {
        console.error(`Error: Unknown command: ${command}`);
        printUsage();
        process.exit(1);
      }
    }
  } catch (error) {
    console.error(
      `Error: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }
}

main();

