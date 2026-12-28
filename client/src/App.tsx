import { RouterProvider } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import router from "./routes";
import { queryClient } from "./lib/utils";
import { TooltipProvider } from "./components/ui/tooltip";
import ThemeProvider from "./components/provider/theme-provider";

function App() {
  return (
    <>
      <Toaster position="bottom-left" richColors />
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <TooltipProvider>
            <RouterProvider router={router} />
          </TooltipProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </>
  );
}

export default App;
