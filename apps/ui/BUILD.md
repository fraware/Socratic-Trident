# Building the UI

This guide explains how to build the Socratic Trident UI independently or as part of the monorepo.

## Independent Build (Recommended for Deployment)

To build only the UI without building all dependencies:

```bash
# From monorepo root
pnpm --filter @trident/ui build

# Or from apps/ui directory
cd apps/ui
pnpm build
```

This builds the UI independently and is faster when you only need to deploy the UI.

## Full Monorepo Build

To build the entire monorepo (all packages):

```bash
# From monorepo root
pnpm build
```

This builds all packages in dependency order. Use this when you need to build everything.

## Build Output

The build output is in `apps/ui/dist/`:

```
apps/ui/dist/
├── index.html
├── assets/
│   ├── index-[hash].js
│   ├── index-[hash].css
│   └── ...
├── config.json.example  # Template (copy to config.json)
└── [other public assets]
```

## Troubleshooting

### Build Fails with Dependency Errors

If the full monorepo build fails due to dependency issues, you can still build the UI independently:

```bash
pnpm --filter @trident/ui build
```

The UI build is independent and doesn't require other packages to build successfully.

### Path Encoding Issues (Windows)

If you encounter path encoding issues (e.g., special characters in directory names), try:

1. Building from the `apps/ui` directory directly
2. Using the independent build command: `pnpm --filter @trident/ui build`

### Missing Dependencies

If you get dependency errors, ensure dependencies are installed:

```bash
pnpm install
```

## Next Steps

After building, see `docs/DEPLOY_UI.md` for deployment instructions.
