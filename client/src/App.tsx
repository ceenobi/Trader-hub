import { RouterProvider } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import router from "./routes";
import { queryClient } from "./lib/utils";
import { TooltipProvider } from "./components/ui/tooltip";

function App() {
  return (
    <>
      <Toaster position="top-center" richColors />
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </>
  );
}

export default App;
