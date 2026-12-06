# Photo critique — pre-launch checklist

Run before launch (or any production cut-over):

1. Live criteria is the intended version (`is_live` on `critique_criteria_versions`).
2. Worked examples = 0 unless Alan has approved a model answer.
3. **Orphan storage:** from this repo root:

```bash
node scripts/photo-critique-orphan-storage.mjs
```

Must print `"orphan_count": 0`. If not, inspect the id list, then `node scripts/photo-critique-orphan-storage.mjs --delete` only for ids that have no critique row and are not Alan / pier.
