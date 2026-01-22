import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Send, MessageSquareMore, Scale, ShieldCheck } from "lucide-react";
import { Layout } from "@/components/Layout";
import { LoadingState } from "@/components/LoadingState";
import { ApiErrorState } from "@/components/ErrorState";
import { LocalSettingsPanel } from "@/components/LocalSettingsPanel";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { createSession } from "@/lib/api";
import type { ApiError } from "@/lib/types";

const contractPoints = [
  {
    icon: MessageSquareMore,
    title: "You will answer clarifying questions first",
    desc: "Before any conclusion is drawn, you'll respond to targeted questions that refine your intent.",
  },
  {
    icon: Scale,
    title: "You will see at least two opposed views",
    desc: "Every query produces structured dissent—no single-sided answers.",
  },
  {
    icon: ShieldCheck,
    title: "You can verify the receipt and export artifacts",
    desc: "Each debate generates a cryptographic receipt for auditability.",
  },
];

export default function NewSessionPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      toast.error("Query required", "Please enter a claim or question to stress-test.");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const response = await createSession(trimmedQuery);
      toast.success("Session created", "Proceeding to inquiry gate...");
      navigate(`/s/${response.session_id}/inquiry`);
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-2xl mx-auto">
        {/* Hero Section */}
        <div className="text-center mb-8 animate-fade-in">
          <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-foreground mb-3">
            Stress-test your claims
          </h2>
          <p className="text-muted-foreground text-lg">
            Submit a query. Answer clarifying questions. See opposing positions.
          </p>
        </div>

        {/* Query Form */}
        <form onSubmit={handleSubmit} className="space-y-4 animate-fade-in">
          <div className="space-y-2">
            <label
              htmlFor="query"
              className="text-sm font-medium text-foreground"
            >
              What claim should Trident stress-test?
            </label>
            <Textarea
              id="query"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter a claim, question, or topic you want to explore from multiple angles..."
              className="min-h-[140px] text-base resize-none"
              disabled={isLoading}
            />
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>
                {query.length > 0
                  ? `${query.length} characters`
                  : "Be specific for better results"}
              </span>
            </div>
          </div>

          {error && (
            <ApiErrorState error={error} onRetry={() => setError(null)} />
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isLoading || !query.trim()}
          >
            {isLoading ? (
              <LoadingState message="Creating session..." compact />
            ) : (
              <>
                <Send className="h-4 w-4 mr-2" />
                Create session
              </>
            )}
          </Button>
        </form>

        {/* Contract Info Panel */}
        <div className="mt-10 bg-muted/40 border border-border rounded-lg p-6 animate-fade-in">
          <h3 className="font-semibold text-foreground mb-4">
            How Socratic Trident works
          </h3>
          <ul className="space-y-4">
            {contractPoints.map(({ icon: Icon, title, desc }) => (
              <li key={title} className="flex gap-3">
                <div className="shrink-0 mt-0.5">
                  <div className="p-1.5 bg-primary/10 rounded">
                    <Icon className="h-4 w-4 text-primary" />
                  </div>
                </div>
                <div>
                  <p className="font-medium text-foreground text-sm">{title}</p>
                  <p className="text-sm text-muted-foreground mt-0.5">{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Local Settings Panel */}
        <div className="mt-6 animate-fade-in">
          <LocalSettingsPanel />
        </div>
      </div>
    </Layout>
  );
}
