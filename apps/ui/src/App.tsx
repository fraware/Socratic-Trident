import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ToastContainer } from "@/components/Toast";
import { ScreenReaderAnnouncer } from "@/components/ScreenReaderAnnouncer";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import NewSessionPage from "./pages/NewSession";
import InquiryPage from "./pages/InquiryPage";
import DebatePage from "./pages/DebatePage";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ScreenReaderAnnouncer />
        <ToastContainer />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<NewSessionPage />} />
            <Route path="/s/:sessionId/inquiry" element={<InquiryPage />} />
            <Route path="/s/:sessionId/debate" element={<DebatePage />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
