import { useEffect } from "react";
import { useNavigate } from "react-router";
import { API_BASE_URL } from "@/lib/api";
import { queryClient } from "@/lib/utils";

/**
 * Subscribes the dashboard to the notification SSE stream. Events carry no
 * content: each one invalidates the notification queries, which refetch with
 * the server's audience, dismissal, and mute filters applied.
 */
export const useNotificationStream = (): void => {
  const navigate = useNavigate();

  useEffect(() => {
    if (typeof EventSource === "undefined") return;

    const source = new EventSource(`${API_BASE_URL}/notifications/stream`, {
      withCredentials: true,
    });
    let errors = 0;

    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    };
    const onRevoked = () => {
      source.close();
      navigate("/access-removed", { replace: true });
    };

    source.addEventListener("notifications", refresh);
    source.addEventListener("revoked", onRevoked);
    source.addEventListener("open", () => {
      errors = 0;
      // Catch anything missed while the stream was down.
      refresh();
    });
    source.addEventListener("error", () => {
      errors += 1;
      // The browser retries on its own; stop after a few tries so an expired
      // session doesn't retry forever. Polling remains the fallback.
      if (errors >= 6) source.close();
    });

    return () => {
      source.removeEventListener("notifications", refresh);
      source.removeEventListener("revoked", onRevoked);
      source.close();
    };
  }, [navigate]);
};
