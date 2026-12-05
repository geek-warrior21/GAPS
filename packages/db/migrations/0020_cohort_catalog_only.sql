-- E3.4: cohorts.catalog_only (default off): the class searches the catalog instead of typing topics.
ALTER TABLE "cohorts" ADD COLUMN "catalog_only" boolean DEFAULT false NOT NULL;
