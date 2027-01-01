// Versioned PostgreSQL migrations. The first one is the inherited schema.
import { MigrationInterface, QueryRunner } from "typeorm";
export class Baseline1767225600000 implements MigrationInterface {
  name = "Baseline1767225600000";
  async up(q: QueryRunner) {
    await q.query(
      `CREATE TABLE IF NOT EXISTS folio (id varchar PRIMARY KEY, state text NOT NULL)`,
    );
    await q.query(`CREATE TABLE IF NOT EXISTS decision (
      seq serial PRIMARY KEY, folio varchar NOT NULL REFERENCES folio(id),
      version integer NOT NULL, actor varchar NOT NULL, key varchar NOT NULL,
      command text NOT NULL, snapshot text NOT NULL, "at" varchar NOT NULL,
      UNIQUE(folio,version), UNIQUE(folio,key))`);
  }
  async down(q: QueryRunner) {
    await q.query(`DROP TABLE decision`);
    await q.query(`DROP TABLE folio`);
  }
}
export class DurableEvidence1767229200000 implements MigrationInterface {
  name = "DurableEvidence1767229200000";
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE catalogue (
      revision varchar PRIMARY KEY, kind varchar NOT NULL CHECK (kind IN ('collection','model')),
      body text NOT NULL, added timestamptz NOT NULL DEFAULT now())`);
    await q.query(
      `ALTER TABLE folio ADD COLUMN version integer NOT NULL DEFAULT 0`,
    );
    await q.query(`UPDATE folio SET version = (state::json->>'version')::int`);
    await q.query(
      `ALTER TABLE folio ADD CONSTRAINT folio_version CHECK (version >= 0)`,
    );
    for (const c of ["collection", "model", "request", "node"])
      await q.query(
        `ALTER TABLE decision ADD COLUMN ${c} varchar NOT NULL DEFAULT ''`,
      );
    await q.query(`ALTER TABLE decision
      ADD CONSTRAINT decision_version CHECK (version >= 1),
      ADD CONSTRAINT decision_actor CHECK (actor IN ('curator','examiner','historian'))`);
    await q.query(`CREATE FUNCTION protect_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'journal and catalogue rows are append-only'; END $$`);
    for (const t of ["decision", "catalogue"])
      await q.query(`CREATE TRIGGER ${t}_append_only BEFORE UPDATE OR DELETE ON ${t}
        FOR EACH ROW EXECUTE FUNCTION protect_evidence()`);
  }
  async down(q: QueryRunner) {
    await q.query(`DROP TRIGGER decision_append_only ON decision`);
    await q.query(`DROP TABLE catalogue`);
    await q.query(`DROP FUNCTION protect_evidence()`);
    await q.query(`ALTER TABLE decision DROP CONSTRAINT decision_version, DROP CONSTRAINT decision_actor,
      DROP COLUMN collection, DROP COLUMN model, DROP COLUMN request, DROP COLUMN node`);
    await q.query(`ALTER TABLE folio DROP COLUMN version`);
  }
}
export const migrations = [Baseline1767225600000, DurableEvidence1767229200000];
