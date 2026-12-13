-- pgvector gives Postgres a column type for embeddings and a fast index to
-- search them by meaning. It has to exist before any table uses it.
CREATE EXTENSION IF NOT EXISTS vector;
