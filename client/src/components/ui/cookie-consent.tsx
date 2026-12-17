import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  CONSENT_OPEN_EVENT,
  readConsent,
  writeConsent,
} from "@/lib/consent";
import { Button } from "./button";

/**
 * Non-essential storage stays off until the visitor chooses. The banner is
 * shown once, and reopened from any "Cookie preferences" control.
 */
export default function CookieConsent() {
  const [isOpen, setIsOpen] = useState(() => readConsent() === null);
  const [showPreferences, setShowPreferences] = useState(false);
  const [analytics, setAnalytics] = useState(
    () => readConsent()?.analytics ?? false,
  );
  const panelRef = useRef<HTMLElement>(null);
  const reopened = useRef(false);

  useEffect(() => {
    const reopen = () => {
      reopened.current = true;
      setAnalytics(readConsent()?.analytics ?? false);
      setShowPreferences(true);
      setIsOpen(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, reopen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, reopen);
  }, []);

  // Move focus into the banner when it is reopened on request, so keyboard and
  // screen-reader users know the panel appeared. The first visit does not steal
  // focus.
  useEffect(() => {
    if (!isOpen || !reopened.current) return;
    reopened.current = false;
    panelRef.current?.focus();
  }, [isOpen]);

  const save = (preferences: { analytics: boolean }) => {
    writeConsent(preferences);
    setAnalytics(preferences.analytics);
    setShowPreferences(false);
    setIsOpen(false);
  };

  if (!isOpen) return null;

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label="Cookie preferences"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border-soft bg-card px-4 py-4 shadow-[0_-8px_30px_rgba(0,0,0,0.08)] sm:px-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-mainBlack">
            Your privacy choices
          </p>
          <p className="max-w-3xl text-sm leading-6 text-softGray">
            We use a cookie that keeps you signed in. With your permission we
            also use product analytics to understand how Ownashop is used. You
            can change your choice any time. Read our{" "}
            <Link
              className="font-medium text-mainGreen underline underline-offset-2"
              to="/cookies"
            >
              Cookie Policy
            </Link>
            .
          </p>
        </div>

        {showPreferences && (
          <label className="flex items-start gap-3 rounded-xl border border-border-soft p-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-mainGreen"
              checked={analytics}
              onChange={(event) => setAnalytics(event.target.checked)}
            />
            <span>
              <span className="font-medium text-mainBlack">Analytics</span>
              <span className="block text-softGray">
                Page paths and a few named product events, under an internal id
                - never your name, email, or customer data.
              </span>
            </span>
          </label>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            className="min-h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => save({ analytics: true })}
          >
            Accept all
          </Button>
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            onClick={() => save({ analytics: false })}
          >
            Reject non-essential
          </Button>
          {showPreferences ? (
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={() => save({ analytics })}
            >
              Save preferences
            </Button>
          ) : (
            <Button
              variant="ghost"
              className="min-h-11 rounded-full"
              onClick={() => setShowPreferences(true)}
            >
              Manage preferences
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
