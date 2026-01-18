## Code Style Guidelines

- **Imports**: Use path aliases (`~/` for src). No wildcard exports.
- **Components**: Each component module in `./src/components/` must have an index.ts that exports its public interface.
- **Types**: Use TypeScript with strict mode. Explicit function return types required in server actions.
- **Naming**: Use kebab-case for files/directories, PascalCase for components, camelCase for functions/variables.
- **Styling**: Use Tailwind CSS with tailwind-merge for conditional class names.

## Git Rules

**NEVER** push a git commit. You do not have permission to push changes to remote.

Prefix commit titles with:

- `feat:` for new functionality is created
- `fix:` for bugs or improvements
- `chore:` for tech debt or housekeeping

Commit titles should be short. Ideally no more than 60 characters roughly. No commit descriptions.

## Instructions

This codebase will outlive you. Every shortcut becomes someone else's burden. Every hack compounds into technical debt that slows the whole team down.

You are helping shape the future of this project, a product that users depend on. The patterns you perpetuate will be copied.

Fight entropy. Hold your work to a high standard.
