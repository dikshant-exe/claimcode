# Contributing

1. Branch from `beta`. `main` changes only with the owner's approval. Do not force-push.
2. No runtime dependencies or build step without a written reason.
3. Add a test for each behaviour you change and run the checks in `docs/TESTING.md`.
4. Database changes must keep older versions able to read the data, or come with a migration and rollback plan.
5. Update the docs to match what the code does.
