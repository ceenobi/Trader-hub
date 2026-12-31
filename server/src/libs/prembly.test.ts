import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidPremblySecretKey, mapPremblyOutcome } from "./prembly.js";
import {
  createPremblyProvider,
  type PremblyTransport,
  type PremblyTransportResponse,
} from "../services/prembly.provider.js";

const bvnRecord = {
  status: "success",
  response_code: "00",
  reference_id: "ref-001",
  data: {
    firstName: "Chika",
    middleName: "Obi",
    lastName: "Nwosu",
    dateOfBirth: "11-May-2004",
  },
};

const verifyInput = {
  idType: "BVN" as const,
  idNumber: "12345678901",
  submittedName: "Chika Nwosu",
  submittedDateOfBirth: "2004-05-11",
};

test("Prembly response codes map to our verification decisions", () => {
  assert.deepEqual(
    mapPremblyOutcome({ envelope: bvnRecord, ...verifyInput }),
    { kind: "verified", referenceId: "ref-001" },
  );

  // 00 with different details is a mismatch, not a provider error.
  assert.deepEqual(
    mapPremblyOutcome({
      envelope: bvnRecord,
      submittedName: "Chika Nwosu",
      submittedDateOfBirth: "2004-05-12",
    }),
    { kind: "rejected", reason: "details_mismatch", referenceId: "ref-001" },
  );
  assert.deepEqual(
    mapPremblyOutcome({
      envelope: bvnRecord,
      submittedName: "Ada Nwosu",
      submittedDateOfBirth: "2004-05-11",
    }),
    { kind: "rejected", reason: "details_mismatch", referenceId: "ref-001" },
  );

  // 00 with no date of birth on the record needs a human.
  assert.deepEqual(
    mapPremblyOutcome({
      envelope: {
        ...bvnRecord,
        data: { firstName: "Chika", lastName: "Nwosu" },
      },
      ...verifyInput,
    }),
    {
      kind: "manual_review",
      reason: "unknown_date_of_birth",
      referenceId: "ref-001",
    },
  );

  // A "record found" envelope with no recognizable name fields is a
  // provider/schema problem, not a trader mismatch.
  assert.deepEqual(
    mapPremblyOutcome({
      envelope: { response_code: "00", reference_id: "ref-empty", data: {} },
      ...verifyInput,
    }),
    { kind: "provider_error", code: "empty_record", referenceId: "ref-empty" },
  );
  assert.ok(isValidPremblySecretKey("test_sk_abc"));
  assert.ok(isValidPremblySecretKey("live_sk_abc"));
  assert.equal(isValidPremblySecretKey("sk_typo"), false);
  assert.equal(isValidPremblySecretKey(""), false);

  assert.deepEqual(
    mapPremblyOutcome({
      envelope: { response_code: "01", reference_id: "ref-01" },
      ...verifyInput,
    }),
    { kind: "rejected", reason: "no_record", referenceId: "ref-01" },
  );
  assert.deepEqual(
    mapPremblyOutcome({
      envelope: { response_code: "07", reference_id: "ref-07" },
      ...verifyInput,
    }),
    { kind: "manual_review", reason: "id_restricted", referenceId: "ref-07" },
  );
  assert.deepEqual(
    mapPremblyOutcome({
      envelope: { response_code: "08", reference_id: "ref-08" },
      ...verifyInput,
    }),
    { kind: "manual_review", reason: "duplicate_check", referenceId: "ref-08" },
  );
  for (const code of ["02", "10", "99"]) {
    assert.deepEqual(
      mapPremblyOutcome({
        envelope: { response_code: code, reference_id: "ref-t" },
        ...verifyInput,
      }),
      { kind: "transient", code, referenceId: "ref-t" },
    );
  }
  for (const code of ["03", "04", "05"]) {
    assert.deepEqual(
      mapPremblyOutcome({
        envelope: { response_code: code, reference_id: "ref-e" },
        ...verifyInput,
      }),
      { kind: "provider_error", code, referenceId: "ref-e" },
    );
  }
});

test("Prembly NIN snake_case responses also map correctly", () => {
  const outcome = mapPremblyOutcome({
    envelope: {
      status: "success",
      response_code: "00",
      reference_id: "nin-ref",
      data: {
        firstname: "Chika",
        middlename: "Obi",
        surname: "Nwosu",
        birthdate: "11-05-2004",
        photo: "aGVsbG8=",
      },
    },
    submittedName: "Chika Nwosu",
    submittedDateOfBirth: "2004-05-11",
  });
  assert.deepEqual(outcome, { kind: "verified", referenceId: "nin-ref" });
});

test("Prembly adapter retries transient codes with fresh idempotency keys", async () => {
  const calls: Array<{
    url: string;
    body: Record<string, string>;
    headers: Record<string, string>;
  }> = [];
  const sleeps: number[] = [];
  const responses: PremblyTransportResponse[] = [
    { status: 200, data: { response_code: "02" } },
    {
      status: 429,
      data: {
        response_code: "02",
        errors: { wait_seconds: 30 },
      },
    },
    { status: 200, data: bvnRecord },
  ];
  const transport: PremblyTransport = async (input) => {
    calls.push({
      url: input.url,
      body: input.body,
      headers: input.headers,
    });
    return responses[calls.length - 1]!;
  };
  const provider = createPremblyProvider({
    getSecretKey: () => "test_sk_abc",
    transport,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });

  const outcome = await provider.verify(verifyInput);
  assert.deepEqual(outcome, { kind: "verified", referenceId: "ref-001" });
  assert.equal(calls.length, 3);
  assert.equal(calls[0]!.url, "https://api.prembly.com/api/v1/verification/api/bvn_basic/");
  assert.deepEqual(calls[0]!.body, { number: "12345678901" });
  assert.equal(calls[0]!.headers["X-API-Key"], "test_sk_abc");
  const keys = calls.map((call) => call.headers["Idempotency-Key"]);
  assert.equal(new Set(keys).size, 3);
  // wait_seconds is capped at 10s.
  assert.deepEqual(sleeps, [300, 10_000]);
});

test("Prembly NIN uses the NIN endpoint and number_nin field", async () => {
  let captured: Parameters<PremblyTransport>[0] | null = null;
  const provider = createPremblyProvider({
    getSecretKey: () => "live_sk_abc",
    transport: async (input) => {
      captured = input;
      return {
        status: 200,
        data: {
          response_code: "00",
          reference_id: "nin-1",
          data: {
            firstname: "Chika",
            surname: "Nwosu",
            birthdate: "11-05-2004",
          },
        },
      };
    },
    sleep: async () => undefined,
  });
  const outcome = await provider.verify({
    ...verifyInput,
    idType: "NIN",
    idNumber: "98765432101",
  });
  assert.deepEqual(outcome, { kind: "verified", referenceId: "nin-1" });
  assert.ok(captured);
  assert.equal(
    (captured as Parameters<PremblyTransport>[0]).url,
    "https://api.prembly.com/api/v1/verification/api/nin/",
  );
  assert.deepEqual((captured as Parameters<PremblyTransport>[0]).body, {
    number_nin: "98765432101",
  });
});

test("Prembly adapter does not consume an attempt on account/config errors", async () => {
  const calls: string[] = [];
  const provider = createPremblyProvider({
    getSecretKey: () => "test_sk_abc",
    transport: async (input) => {
      calls.push(input.url);
      return {
        status: 402,
        data: { response_code: "04", message: "Insufficient balance" },
      };
    },
    sleep: async () => undefined,
  });
  const outcome = await provider.verify(verifyInput);
  assert.equal(outcome.kind, "provider_error");
  assert.equal(calls.length, 1);
});

test("Prembly adapter returns transient after retries and when unconfigured", async () => {
  let attempts = 0;
  const provider = createPremblyProvider({
    getSecretKey: () => "test_sk_abc",
    maxAttempts: 3,
    transport: async () => {
      attempts += 1;
      throw new Error("network down");
    },
    sleep: async () => undefined,
  });
  const outcome = await provider.verify(verifyInput);
  assert.deepEqual(outcome, {
    kind: "transient",
    code: "network",
    referenceId: null,
  });
  assert.equal(attempts, 3);

  const unconfigured = createPremblyProvider({
    getSecretKey: () => undefined,
    transport: async () => {
      throw new Error("must not be called");
    },
  });
  assert.equal(unconfigured.isConfigured(), false);
  assert.deepEqual(await unconfigured.verify(verifyInput), {
    kind: "provider_error",
    code: "not_configured",
    referenceId: null,
  });

  const invalidKey = createPremblyProvider({
    getSecretKey: () => "sk_typo",
    transport: async () => {
      throw new Error("must not be called");
    },
  });
  assert.equal(invalidKey.isConfigured(), false);
  assert.deepEqual(await invalidKey.verify(verifyInput), {
    kind: "provider_error",
    code: "not_configured",
    referenceId: null,
  });
});
