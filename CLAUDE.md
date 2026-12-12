# Reqcore

## UI conventions

The design system lives in `app/assets/css/main.css` (Tailwind v4 `@theme`, no `tailwind.config.js`). Reuse it instead of writing class strings from scratch.

- **Colours:** use the theme scales (`brand`, `accent`, `surface`, `success`, `warning`, `danger`, `info`). Never use raw `gray-*`, `slate-*`, `blue-*`, etc.
- **Buttons:** `btn` plus one variant, `btn-primary`, `btn-secondary`, `btn-ghost` or `btn-danger`. Add `btn-sm` for the compact size. Works on `<button>`, `<NuxtLink>` and `<label>`.
- **Form fields:** `input` on `<input>`, `<select>` and `<textarea>`, and `field-label` on their `<label>`. Don't define a local `inputClass` constant.
- **Cards and panels:** `card`, with padding added per use (`card p-6`).
- **Overrides:** the shared classes sit in the components layer, so any utility wins (`btn btn-primary w-full`).
- **Radius:** controls (buttons, inputs) use `rounded-lg`, containers (cards, panels, modals) use `rounded-xl`.
- **Small text:** below `text-xs`, use `text-2xs` (11px) or `text-3xs` (10px), never `text-[11px]` / `text-[10px]`. `tests/unit/design-system.test.ts` enforces this.

## Pull request titles

CI (`.github/workflows/pr-title-lint.yml`) fails any PR whose title is not a Conventional Commit, and release-please builds the changelog from these titles. Always title PRs as:

```
type(optional-scope): subject
```

- **type:** `feat`, `fix`, `perf`, `security`, `docs`, `refactor`, `test`, `build`, `ci` or `chore`
- **subject:** starts with a letter or number, e.g. `feat(jobs): add bulk import`, `fix(sign-up): quieter terms hint`
- When a PR grows to cover several changes, retitle it with the most significant type and a short summary (`feat(notes): private notes and editable PR demo`). Never drop the `type:` prefix.
