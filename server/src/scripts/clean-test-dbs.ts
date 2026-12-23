/**
 * Drops leftover `ownashop_test_*` databases from interrupted or failed test
 * runs. A failed assertion can skip a test file's own cleanup, and Atlas
 * eventually refuses new collections at its 500-collection limit.
 *
 * Only touches databases with that exact prefix, so it can never reach real
 * data. Do not run it while another test run is in progress.
 *
 *   npm run clean:test-dbs
 */
import mongoose from "mongoose";
import { env } from "../config/keys.js";

const run = async (): Promise<void> => {
  const client = new mongoose.mongo.MongoClient(env.MONGO_URI);
  await client.connect();
  try {
    const admin = client.db().admin();
    const { databases } = await admin.listDatabases();
    const testDbs = databases.filter((entry) =>
      entry.name.startsWith("ownashop_test_"),
    );

    let dropped = 0;
    for (const entry of testDbs) {
      const database = client.db(entry.name);
      const collections = await database.listCollections().toArray();
      for (const collection of collections) {
        await database.dropCollection(collection.name).catch(() => undefined);
        dropped += 1;
      }
    }

    // Logged before closing, so the output is never lost to an early exit.
    console.log(
      `Dropped ${dropped} collection(s) from ${testDbs.length} leftover test database(s).`,
    );
  } finally {
    await client.close();
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
