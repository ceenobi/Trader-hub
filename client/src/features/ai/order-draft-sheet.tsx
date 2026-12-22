import { useState } from "react";
import { Loader2, Package, Sparkles, TriangleAlert, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FormSelect } from "@/components/ui/form-select";
import { useOrderDraft } from "./api";
import type { AiOrderDraft } from "@/types";

/** What the invoice form receives after the trader reviews the draft. */
export type OrderDraftSelection = {
  customerId: string | null;
  lines: Array<{ productId: string; quantity: number }>;
};

const NONE = "none";
const MAX_TEXT = 2000;

/**
 * "Paste order" sheet: the trader pastes the message they got (WhatsApp,
 * notebook, SMS), the server extracts and matches it, and this dialog shows
 * every line for review. Nothing is added to the form until "Use this draft".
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
  const draft = useOrderDraft();
  const [text, setText] = useState("");
  const [result, setResult] = useState<AiOrderDraft | null>(null);
  const [customerChoice, setCustomerChoice] = useState<string>(NONE);
  const [lineChoices, setLineChoices] = useState<Record<number, string>>({});

  const close = () => {
    onOpenChange(false);
    draft.reset();
    setResult(null);
    setText("");
    setCustomerChoice(NONE);
    setLineChoices({});
  };

  const submit = () => {
    const trimmed = text.trim();
    if (trimmed.length < 3 || !storeId) return;
    draft.mutate(
      { text: trimmed, storeId },
      {
        onSuccess: (response) => {
          const body = response.body;
          setResult(body);
          setCustomerChoice(body.customer.match?.id ?? NONE);
          setLineChoices(
            Object.fromEntries(
              body.items.map((item, index) => [
                index,
                item.match?.id ?? NONE,
              ]),
            ),
          );
        },
      },
    );
  };

  const selectedLines = (result?.items ?? []).flatMap((item, index) => {
    const productId = lineChoices[index];
    return productId && productId !== NONE
      ? [{ productId, quantity: item.quantity }]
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
            Paste an order
          </h2>
          <p className="mt-1 text-caption text-softGray">
            Paste the message the customer sent. We match it to your products
            and customers, then fill the form for you to check.
          </p>
        </div>

        <div className="space-y-2">
          <label className="text-micro font-semibold text-softGray" htmlFor="order-draft-text">
            The order
          </label>
          <Textarea
            disabled={draft.isPending}
            id="order-draft-text"
            maxLength={MAX_TEXT}
            onChange={(event) => setText(event.target.value)}
            placeholder="e.g. 3 carton indomie and 2 bags rice for Mama Ngozi, she carry 45k"
            value={text}
          />
          <div className="flex items-center justify-between text-micro text-softGray">
            <span>{text.length}/{MAX_TEXT}</span>
            <Button
              className="h-11 rounded-full px-5"
              disabled={draft.isPending || text.trim().length < 3}
              onClick={submit}
              type="button"
            >
              {draft.isPending ? (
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
        </div>

        {draft.isError && (
          <p
            className="flex items-start gap-2 rounded-xl bg-status-out-bg px-3 py-2.5 text-caption text-status-out"
            role="alert"
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {draft.error.message}
          </p>
        )}

        {result && (
          <div className="space-y-4">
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
                onClick={close}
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
                  close();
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
