import assert from "node:assert/strict";
import test from "node:test";
import {
  AiProviderError,
  createOpenAiCompatibleProvider,
} from "./provider.js";

type RecordedCall = { url: string; init?: RequestInit };

const fakeFetch = (
  respond: (call: RecordedCall) => Response | Promise<Response>,
) => {
  const calls: RecordedCall[] = [];
  const fetchImpl = async (input: string | URL, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  };
  return { fetchImpl, calls };
};

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

test("extractOrder posts the prompt and returns the validated contract", async () => {
  const { fetchImpl, calls } = fakeFetch(() =>
    jsonResponse({
      choices: [
        {
          message: {
            content: JSON.stringify({
              customer: { rawName: "Mama Ngozi" },
              items: [{ rawName: "indomie", quantity: 3, unit: "carton" }],
            }),
          },
        },
      ],
    }),
  );
  const provider = createOpenAiCompatibleProvider({
    fetchImpl,
    apiKey: "test-key",
    baseUrl: "https://ai.example/v1/",
    model: "small-model",
  });

  const extraction = await provider.extractOrder("3 carton indomie for Mama Ngozi");
  assert.equal(extraction.customer.rawName, "Mama Ngozi");
  assert.deepEqual(extraction.items, [
    { rawName: "indomie", quantity: 3, unit: "carton" },
  ]);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://ai.example/v1/chat/completions");
  const body = JSON.parse(String(calls[0].init?.body));
  assert.equal(body.model, "small-model");
  assert.equal(body.temperature, 0);
  assert.equal(body.max_tokens, 800, "output is capped");
  assert.equal(body.response_format.type, "json_object");
  assert.ok(String(body.messages[1].content).includes("3 carton indomie"));
});

test("extractOrder rejects invalid JSON and contract violations", async () => {
  const broken = createOpenAiCompatibleProvider({
    fetchImpl: fakeFetch(() =>
      jsonResponse({ choices: [{ message: { content: "{not json" } }] }),
    ).fetchImpl,
    apiKey: "test-key",
    model: "small-model",
  });
  await assert.rejects(() => broken.extractOrder("x"), AiProviderError);

  const offContract = createOpenAiCompatibleProvider({
    fetchImpl: fakeFetch(() =>
      jsonResponse({ choices: [{ message: { content: '{"items":[]}' } }] }),
    ).fetchImpl,
    apiKey: "test-key",
    model: "small-model",
  });
  await assert.rejects(() => offContract.extractOrder("x"), AiProviderError);

  const empty = createOpenAiCompatibleProvider({
    fetchImpl: fakeFetch(() => jsonResponse({ choices: [] })).fetchImpl,
    apiKey: "test-key",
    model: "small-model",
  });
  await assert.rejects(() => empty.extractOrder("x"), AiProviderError);
});

test("extractOrderFromImage sends the photo as an image part", async () => {
  const { fetchImpl, calls } = fakeFetch(() =>
    jsonResponse({
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: [{ rawName: "indomie", quantity: 2 }],
            }),
          },
        },
      ],
    }),
  );
  const provider = createOpenAiCompatibleProvider({
    fetchImpl,
    apiKey: "test-key",
    model: "vision-model",
  });

  const extraction = await provider.extractOrderFromImage(
    "data:image/jpeg;base64,AAAA",
  );
  assert.equal(extraction.items[0].quantity, 2);

  const body = JSON.parse(String(calls[0].init?.body));
  assert.equal(body.model, "vision-model");
  const content = body.messages[1].content;
  assert.ok(Array.isArray(content));
  assert.equal(content[0].type, "text");
  assert.deepEqual(content[1], {
    type: "image_url",
    image_url: { url: "data:image/jpeg;base64,AAAA" },
  });
});

test("transcribe posts the recording as multipart", async () => {
  const { fetchImpl, calls } = fakeFetch(() =>
    jsonResponse({ text: "  3 carton indomie  " }),
  );
  const provider = createOpenAiCompatibleProvider({
    fetchImpl,
    apiKey: "test-key",
    baseUrl: "https://ai.example/v1",
    model: "small-model",
    transcriptionModel: "whisper-small",
  });

  const transcript = await provider.transcribe("data:audio/webm;base64,AAAA");
  assert.equal(transcript, "3 carton indomie");

  assert.equal(calls[0].url, "https://ai.example/v1/audio/transcriptions");
  const form = calls[0].init?.body;
  assert.ok(form instanceof FormData);
  assert.equal(form.get("model"), "whisper-small");
  const file = form.get("file");
  assert.ok(file instanceof Blob);
  assert.equal(file.type, "audio/webm");
  // The runtime must set the multipart boundary; a manual header breaks it.
  assert.equal(
    (calls[0].init?.headers as Record<string, string>)["Content-Type"],
    undefined,
  );
});

test("transcribe needs a transcription model", async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({ text: "x" }));
  const provider = createOpenAiCompatibleProvider({
    fetchImpl,
    apiKey: "test-key",
    model: "small-model",
    // Explicit: the factory otherwise reads the developer's .env.
    transcriptionModel: "",
  });
  await assert.rejects(
    () => provider.transcribe("data:audio/webm;base64,AAAA"),
    (error: unknown) =>
      error instanceof AiProviderError && error.status === 503,
  );
  assert.equal(calls.length, 0);
});

test("a provider error keeps the status", async () => {
  const { fetchImpl } = fakeFetch(
    () => new Response("rate limited", { status: 429 }),
  );
  const provider = createOpenAiCompatibleProvider({
    fetchImpl,
    apiKey: "test-key",
    model: "small-model",
  });
  await assert.rejects(
    () => provider.extractOrder("x"),
    (error: unknown) =>
      error instanceof AiProviderError && error.status === 429,
  );
});

test("embed keeps the provider's order and rejects incomplete answers", async () => {
  const { fetchImpl, calls } = fakeFetch(() =>
    jsonResponse({
      data: [
        { index: 1, embedding: [0.3, 0.4] },
        { index: 0, embedding: [0.1, 0.2] },
      ],
    }),
  );
  const provider = createOpenAiCompatibleProvider({
    fetchImpl,
    apiKey: "test-key",
    model: "small-model",
    embeddingModel: "embed-small",
  });

  assert.deepEqual(await provider.embed(["first", "second"]), [
    [0.1, 0.2],
    [0.3, 0.4],
  ]);
  const body = JSON.parse(String(calls[0].init?.body));
  assert.equal(body.model, "embed-small");
  assert.deepEqual(body.input, ["first", "second"]);

  const incomplete = createOpenAiCompatibleProvider({
    fetchImpl: fakeFetch(() =>
      jsonResponse({ data: [{ index: 0, embedding: [0.1] }] }),
    ).fetchImpl,
    apiKey: "test-key",
    model: "small-model",
    embeddingModel: "embed-small",
  });
  await assert.rejects(() => incomplete.embed(["a", "b"]), AiProviderError);
});
