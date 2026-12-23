import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ImagePlus,
  Loader2,
  Mic,
  Package,
  Sparkles,
  Square,
  TriangleAlert,
  UserRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect } from "@/components/ui/form-select";
import { useOrderDraft, useOrderPhotoDraft, useOrderVoiceDraft } from "./api";
import {
  clearOrderCaptureText,
  loadOrderCaptureText,
  saveOrderCaptureText,
} from "@/lib/order-capture-draft";
import { getSessionQuery } from "@/middlewares/auth";
import {
  downscalePhoto,
  MAX_PHOTO_BYTES,
  PHOTO_TYPES,
} from "./downscale-photo";
import type { AiOrderDraft } from "@/types";

/** What the invoice form receives after the trader reviews the draft. */
export type OrderDraftSelection = {
  customerId: string | null;
  lines: Array<{ productId: string; quantity: number; rawName: string }>;
};

const NONE = "none";
const MAX_TEXT = 2000;

/**
 * "Paste order" sheet: the trader pastes the message they got (WhatsApp,
 * notebook, SMS) or picks a photo, the server extracts and matches it, and
 * this dialog shows every line for review. Nothing is added to the form until
 * "Use this draft".
 */
export default function OrderDraftSheet({
  open,
  onOpenChange,
  storeId,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  storeId: string;
  onApply: (selection: OrderDraftSelection) => void;
}) {
  const textDraft = useOrderDraft();
  const photoDraft = useOrderPhotoDraft();
  const voiceDraft = useOrderVoiceDraft();
  const { data: session } = useQuery(getSessionQuery());
  const userId = session?._id;
  const photoInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  // The sheet mounts when it opens, so this reads what the same user left
  // behind last time (see lib/order-capture-draft).
  const [text, setText] = useState(() => loadOrderCaptureText(userId));
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [audio, setAudio] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  // Local message for a photo or recording that never left the device.
  const [inputError, setInputError] = useState<string | null>(null);
  const [result, setResult] = useState<AiOrderDraft | null>(null);
  const [customerChoice, setCustomerChoice] = useState<string>(NONE);
  const [lineChoices, setLineChoices] = useState<Record<number, string>>({});

  const pending =
    textDraft.isPending || photoDraft.isPending || voiceDraft.isPending || photoBusy;
  const error = textDraft.error ?? photoDraft.error ?? voiceDraft.error;

  // Recording timer; the callback runs from the interval, not during render.
  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  // Keep the typed message on this device while the sheet is open; closing
  // saves it explicitly and applying clears it.
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(
      () => saveOrderCaptureText(userId, text),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [open, text, userId]);

  // Stops an active recording without producing a clip (sheet closed/reset).
  const discardRecorder = () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorder.onstop = null;
    if (recorder.state !== "inactive") recorder.stop();
    recorder.stream.getTracks().forEach((track) => track.stop());
    recorderRef.current = null;
  };

  // Never leave the microphone capturing after the sheet closes.
  useEffect(() => () => discardRecorder(), []);

  const reset = () => {
    discardRecorder();
    textDraft.reset();
    photoDraft.reset();
    voiceDraft.reset();
    setResult(null);
    setText("");
    setPhoto(null);
    setAudio(null);
    setRecording(false);
    setSeconds(0);
    setInputError(null);
    setCustomerChoice(NONE);
    setLineChoices({});
  };

  /**
   * Closing keeps the message for next time; applying it clears the saved copy.
   * The save happens before the reset, and the save effect stops once closed.
   */
  const close = ({ keep = true }: { keep?: boolean } = {}) => {
    if (keep) saveOrderCaptureText(userId, text);
    else clearOrderCaptureText();
    onOpenChange(false);
    reset();
  };

  const showResult = (body: AiOrderDraft) => {
    setResult(body);
    setCustomerChoice(body.customer.match?.id ?? NONE);
    setLineChoices(
      Object.fromEntries(
        body.items.map((item, index) => [index, item.match?.id ?? NONE]),
      ),
    );
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setInputError(null);
    if (!PHOTO_TYPES.includes(file.type)) {
      setInputError("Choose a JPEG, PNG, or WebP photo.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setInputError("The photo must be 8 MB or smaller.");
      return;
    }
    setPhotoBusy(true);
    try {
      setPhoto(await downscalePhoto(file));
    } catch (photoError) {
      setInputError(
        photoError instanceof Error
          ? photoError.message
          : "Could not read this photo.",
      );
    } finally {
      setPhotoBusy(false);
    }
  };

  const startRecording = async () => {
    setInputError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setInputError("This browser cannot record audio.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        const reader = new FileReader();
        reader.onload = () => {
          setAudio(String(reader.result));
          setPhoto(null);
        };
        reader.onerror = () => setInputError("Could not read the recording.");
        reader.readAsDataURL(blob);
        recorderRef.current = null;
      };
      recorder.start();
      recorderRef.current = recorder;
      setAudio(null);
      setSeconds(0);
      setRecording(true);
    } catch {
      setInputError("Microphone access is needed to record an order.");
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  const submit = () => {
    if (!storeId || pending) return;
    if (audio) {
      voiceDraft.mutate(
        { audio, storeId },
        { onSuccess: (response) => showResult(response.body) },
      );
      return;
    }
    if (photo) {
      photoDraft.mutate(
        { photo, storeId },
        { onSuccess: (response) => showResult(response.body) },
      );
      return;
    }
    const trimmed = text.trim();
    if (trimmed.length < 3) return;
    textDraft.mutate(
      { text: trimmed, storeId },
      { onSuccess: (response) => showResult(response.body) },
    );
  };

  const selectedLines = (result?.items ?? []).flatMap((item, index) => {
    const productId = lineChoices[index];
    return productId && productId !== NONE
      ? [{ productId, quantity: item.quantity, rawName: item.rawName }]
      : [];
  });

  const customerOptions = result
    ? [
        ...(result.customer.match
          ? [
              {
                id: result.customer.match.id,
                name: `${result.customer.match.name} · ${result.customer.match.phone}`,
              },
            ]
          : []),
        ...result.customer.candidates
          .filter((candidate) => candidate.id !== result.customer.match?.id)
          .map((candidate) => ({
            id: candidate.id,
            name: `${candidate.name} · ${candidate.phone}`,
          })),
      ]
    : [];

  const lineOptions = (index: number) => {
    const item = result?.items[index];
    if (!item) return [];
    const seen = new Set<string>();
    return [...(item.match ? [item.match] : []), ...item.candidates]
      .filter((candidate) => {
        if (seen.has(candidate.id)) return false;
        seen.add(candidate.id);
        return true;
      })
      .map((candidate) => ({
        id: candidate.id,
        name: `${candidate.name} · ${candidate.category}`,
      }));
  };

  const canSubmit =
    Boolean(photo || audio) || text.trim().length >= 3;

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) close();
        else onOpenChange(true);
      }}
      open={open}
    >
      <DialogContent className="top-4 max-h-[calc(100svh-2rem)] translate-y-0 gap-4 overflow-y-auto rounded-2xl p-5 sm:top-[8%] sm:max-w-xl">
        <div className="pr-10">
          <h2 className="flex items-center gap-2 font-heading text-title font-bold text-mainBlack">
            <Sparkles aria-hidden="true" className="size-5 text-lime-ink" />
            Read an order
          </h2>
          <p className="mt-1 text-caption text-softGray">
            Paste the message the customer sent, choose a photo, or record what
            they asked for. We match it to your products and customers, then
            fill the form for you to check.
          </p>
        </div>

        <div className="space-y-2">
          <label
            className="text-micro font-semibold text-softGray"
            htmlFor="order-draft-text"
          >
            The order
          </label>
          <Textarea
            disabled={pending || Boolean(photo) || Boolean(audio)}
            id="order-draft-text"
            maxLength={MAX_TEXT}
            onChange={(event) => setText(event.target.value)}
            placeholder="e.g. 3 carton indomie and 2 bags rice for Mama Ngozi, she carry 45k"
            value={text}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-micro text-softGray">
            <div className="flex flex-wrap items-center gap-2">
              <input
                accept={PHOTO_TYPES.join(",")}
                capture="environment"
                className="sr-only"
                id="order-draft-photo"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void pickPhoto(file);
                }}
                ref={photoInputRef}
                type="file"
              />
              <Button
                className="h-11 rounded-full px-3 text-micro"
                disabled={pending || Boolean(photo) || Boolean(audio)}
                onClick={() => photoInputRef.current?.click()}
                type="button"
                variant="outline"
              >
                <ImagePlus aria-hidden="true" />
                Photo
              </Button>
              <Button
                aria-pressed={recording}
                className="h-11 rounded-full px-3 text-micro"
                disabled={pending || Boolean(photo)}
                onClick={() =>
                  recording ? stopRecording() : void startRecording()
                }
                type="button"
                variant={recording ? "default" : "outline"}
              >
                {recording ? (
                  <>
                    <Square aria-hidden="true" />
                    Stop · {seconds}s
                  </>
                ) : (
                  <>
                    <Mic aria-hidden="true" />
                    Record
                  </>
                )}
              </Button>
              <span>{text.length}/{MAX_TEXT}</span>
            </div>
            <Button
              className="h-11 rounded-full px-5"
              disabled={pending || !canSubmit}
              onClick={submit}
              type="button"
            >
              {pending ? (
                <>
                  <Loader2 aria-hidden="true" className="animate-spin" />
                  Reading…
                </>
              ) : (
                <>
                  <Sparkles aria-hidden="true" />
                  {result ? "Read again" : "Read order"}
                </>
              )}
            </Button>
          </div>

          {photo && (
            <div className="flex items-center gap-3 rounded-xl border border-border-soft p-2">
              <img
                alt="The order photo you chose"
                className="h-16 w-16 rounded-lg object-cover"
                src={photo}
              />
              <div className="min-w-0 flex-1">
                <p className="text-caption font-medium text-mainBlack">
                  Photo ready to read
                </p>
                <p className="text-micro text-softGray">
                  It is read once and not stored.
                </p>
              </div>
              <Button
                aria-label="Remove the photo"
                className="size-11 rounded-full"
                disabled={pending}
                onClick={() => setPhoto(null)}
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          )}

          {audio && (
            <div className="flex items-center gap-3 rounded-xl border border-border-soft p-2">
              <audio
                aria-label="Your recorded order"
                className="h-10 min-w-0 flex-1"
                controls
                src={audio}
              />
              <Button
                aria-label="Remove the recording"
                className="size-11 shrink-0 rounded-full"
                disabled={pending}
                onClick={() => setAudio(null)}
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          )}
          <p className="text-micro text-softGray">
            A photo or recording is read once and not stored.
          </p>

          {inputError && (
            <p className="text-caption text-status-out" role="alert">
              {inputError}
            </p>
          )}
        </div>

        {error && (
          <p
            className="flex items-start gap-2 rounded-xl bg-status-out-bg px-3 py-2.5 text-caption text-status-out"
            role="alert"
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {error.message}
          </p>
        )}

        {result && (
          <div className="space-y-4">
            {result.transcript && (
              <p className="rounded-xl bg-surface-subtle px-3 py-2 text-caption text-softGray">
                Heard: “{result.transcript}”
              </p>
            )}
            <section className="space-y-2">
              <h3 className="flex items-center gap-2 text-micro font-semibold uppercase tracking-wide text-softGray">
                <UserRound aria-hidden="true" className="size-4" />
                Customer
              </h3>
              {customerOptions.length > 0 ? (
                <FormSelect
                  id="order-draft-customer"
                  onValueChange={(value) => setCustomerChoice(value ?? NONE)}
                  options={[
                    { id: NONE, name: "Leave the customer unchanged" },
                    ...customerOptions,
                  ]}
                  value={customerChoice}
                />
              ) : (
                <p className="text-caption text-softGray">
                  No customer matched
                  {result.customer.rawName
                    ? ` “${result.customer.rawName}”`
                    : ""}
                  . Choose one in the form.
                </p>
              )}
            </section>

            <section className="space-y-2">
              <h3 className="flex items-center gap-2 text-micro font-semibold uppercase tracking-wide text-softGray">
                <Package aria-hidden="true" className="size-4" />
                Items
              </h3>
              {result.items.map((item, index) => {
                const options = lineOptions(index);
                return (
                  <div
                    className="rounded-xl border border-border-soft p-3"
                    key={`${item.rawName}-${index}`}
                  >
                    <p className="text-caption text-softGray">
                      “{item.rawName}” · quantity {item.quantity}
                      {item.unit ? ` ${item.unit}` : ""}
                    </p>
                    {options.length > 0 ? (
                      <FormSelect
                        className="mt-2"
                        id={`order-draft-line-${index}`}
                        onValueChange={(value) =>
                          setLineChoices((current) => ({
                            ...current,
                            [index]: value ?? NONE,
                          }))
                        }
                        options={[
                          { id: NONE, name: "Leave this line out" },
                          ...options,
                        ]}
                        value={lineChoices[index] ?? NONE}
                      />
                    ) : (
                      <p className="mt-1 text-micro text-status-low">
                        No product matched. Pick it by hand in the form, or add
                        the product first.
                      </p>
                    )}
                  </div>
                );
              })}
              {result.unmatched.length > 0 && (
                <p className="text-micro text-softGray">
                  Not found: {result.unmatched.join(", ")}.
                </p>
              )}
            </section>

            {result.carryHintKobo !== undefined && result.carryHintKobo > 0 && (
              <p className="rounded-xl bg-surface-subtle px-3 py-2 text-caption text-softGray">
                The message mentions an old balance. The real balance is read
                from your records when you tick “carry previous balance”.
              </p>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button
                className="h-11 rounded-full"
                onClick={() => close()}
                type="button"
                variant="ghost"
              >
                Cancel
              </Button>
              <Button
                className="h-11 rounded-full px-5"
                disabled={selectedLines.length === 0}
                onClick={() => {
                  onApply({
                    customerId:
                      customerChoice === NONE ? null : customerChoice,
                    lines: selectedLines,
                  });
                  close({ keep: false });
                }}
                type="button"
              >
                Use this draft
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
