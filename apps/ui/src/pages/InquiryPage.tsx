import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowLeft,
  CheckCircle,
  AlertCircle,
} from "lucide-react";
import { Layout } from "@/components/Layout";
import { LoadingState, CardSkeleton } from "@/components/LoadingState";
import { ApiErrorState, ErrorState } from "@/components/ErrorState";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getInquiryQuestions, submitInquiryAnswers } from "@/lib/api";
import { assertInquiryComplete, ContractViolationError } from "@/lib/contracts";
import type { InquiryQuestion, ApiError, InquiryAnswer } from "@/lib/types";

// Helper to normalize question shape (handles both Shape A and Shape B)
function normalizeQuestion(q: InquiryQuestion): {
  id: string;
  text: string;
  rationale?: string;
  required: boolean;
  answerType: "text" | "select" | "textarea";
  allowedValues?: string[];
} {
  return {
    id: q.id || q.q_id || String(Math.random()),
    text: q.prompt || q.question || "Question",
    rationale: q.rationale,
    required: q.required !== false, // Default to required
    answerType: q.answer_type || "text",
    allowedValues: q.allowed_values,
  };
}

export default function InquiryPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  // Data states
  const [questions, setQuestions] = useState<InquiryQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  
  // UI states
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [submitError, setSubmitError] = useState<ApiError | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);

  // Load questions on mount
  useEffect(() => {
    if (!sessionId) return;
    loadQuestions();
  }, [sessionId]);

  const loadQuestions = async () => {
    if (!sessionId) return;
    setIsLoading(true);
    setLoadError(null);

    try {
      const response = await getInquiryQuestions(sessionId);
      setQuestions(response.questions || []);
    } catch (err) {
      setLoadError(err as ApiError);
    } finally {
      setIsLoading(false);
    }
  };

  // Handle answer changes (preserves input on error)
  const handleAnswerChange = useCallback((questionId: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    // Clear submit error when user starts editing
    if (submitError) {
      setSubmitError(null);
    }
  }, [submitError]);

  // Check if all required questions are answered
  const allRequiredAnswered = useCallback(() => {
    const normalizedQuestions = questions.map(normalizeQuestion);
    return normalizedQuestions
      .filter((q) => q.required)
      .every((q) => answers[q.id]?.trim());
  }, [questions, answers]);

  // Count answered questions
  const getAnswerStats = useCallback(() => {
    const normalizedQuestions = questions.map(normalizeQuestion);
    const required = normalizedQuestions.filter((q) => q.required);
    const answeredRequired = required.filter((q) => answers[q.id]?.trim()).length;
    const totalAnswered = normalizedQuestions.filter((q) => answers[q.id]?.trim()).length;
    return {
      answeredRequired,
      totalRequired: required.length,
      totalAnswered,
      total: normalizedQuestions.length,
    };
  }, [questions, answers]);

  // Submit answers
  const handleSubmit = async () => {
    if (!sessionId) return;

    // Enforce inquiry gate contract before allowing submission
    try {
      assertInquiryComplete(questions, answers);
    } catch (e) {
      if (e instanceof ContractViolationError) {
        toast.error("Inquiry incomplete", e.message);
        return;
      }
      throw e;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const normalizedQuestions = questions.map(normalizeQuestion);
      const answersArray: InquiryAnswer[] = normalizedQuestions
        .filter((q) => answers[q.id]?.trim())
        .map((q) => ({ q_id: q.id, answer: answers[q.id].trim() }));

      await submitInquiryAnswers(sessionId, answersArray);
      setIsSubmitted(true);
      toast.success("Inquiry passed", "Proceeding to structured debate...");
    } catch (err) {
      // Preserve user input - don't clear answers
      setSubmitError(err as ApiError);
      toast.error("Submission failed", "Your answers have been preserved. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Navigate to debate after successful submission
  const proceedToDebate = () => {
    if (sessionId && isSubmitted) {
      navigate(`/s/${sessionId}/debate`);
    }
  };

  // Invalid session
  if (!sessionId) {
    return (
      <Layout>
        <ErrorState
          title="Invalid session"
          message="No session ID provided."
          onBack={() => navigate("/")}
        />
      </Layout>
    );
  }

  const stats = getAnswerStats();

  return (
    <Layout>
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="mb-8 animate-fade-in">
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              Back to edit query
            </Link>
            <span>•</span>
            <span className="font-mono">Session {sessionId.slice(0, 8)}...</span>
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-foreground mb-2">
            Inquiry Gate
          </h2>
          <p className="text-muted-foreground">
            Answer these clarifying questions before the debate begins.
            Your responses help ensure the analysis addresses your actual intent.
          </p>
        </div>

        {/* Loading State */}
        {isLoading && (
          <div className="space-y-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        )}

        {/* Load Error State */}
        {loadError && !isLoading && (
          <ApiErrorState
            error={loadError}
            onRetry={loadQuestions}
            onBack={() => navigate("/")}
          />
        )}

        {/* No Questions State */}
        {!isLoading && !loadError && questions.length === 0 && (
          <div className="text-center py-12 bg-muted/30 rounded-lg border border-border">
            <CheckCircle className="h-10 w-10 text-pro mx-auto mb-4" />
            <h3 className="font-semibold text-foreground mb-2">No clarifying questions</h3>
            <p className="text-muted-foreground mb-6">
              The system has enough context to proceed directly to the debate.
            </p>
            <Button onClick={() => navigate(`/s/${sessionId}/debate`)}>
              Proceed to Debate
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        )}

        {/* Success State */}
        {isSubmitted && !isLoading && (
          <div className="text-center py-12 bg-pro-muted rounded-lg border border-pro-border animate-fade-in">
            <CheckCircle className="h-12 w-12 text-pro mx-auto mb-4" />
            <h3 className="font-serif text-xl font-semibold text-foreground mb-2">
              Inquiry passed
            </h3>
            <p className="text-muted-foreground mb-6">
              Your answers have been recorded. The debate can now proceed.
            </p>
            <Button onClick={proceedToDebate} size="lg">
              Proceed to Debate
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        )}

        {/* Questions Form */}
        {!isLoading && !loadError && questions.length > 0 && !isSubmitted && (
          <div className="space-y-6 animate-fade-in">
            {/* Submit Error (preserved input) */}
            {submitError && (
              <div className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-medium text-foreground text-sm">
                    Submission failed
                  </p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {(submitError as ApiError).message || "Please try again."}
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    Your answers have been preserved. Correct any issues and resubmit.
                  </p>
                </div>
              </div>
            )}

            {/* Question Cards */}
            {questions.map((rawQuestion, index) => {
              const question = normalizeQuestion(rawQuestion);
              const currentAnswer = answers[question.id] || "";
              const isAnswered = currentAnswer.trim().length > 0;

              return (
                <div
                  key={question.id}
                  className="bg-card border border-border rounded-lg p-5 shadow-sm"
                >
                  {/* Question Header */}
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-medium">
                        {index + 1}
                      </span>
                      {question.required && (
                        <span className="px-1.5 py-0.5 text-xs bg-warning-muted text-warning-foreground rounded font-medium">
                          Required
                        </span>
                      )}
                    </div>
                    {isAnswered && (
                      <CheckCircle className="h-4 w-4 text-pro shrink-0" />
                    )}
                  </div>

                  {/* Question Text */}
                  <Label
                    htmlFor={`q-${question.id}`}
                    className="text-foreground font-medium block mb-2"
                  >
                    {question.text}
                  </Label>

                  {/* Rationale */}
                  {question.rationale && (
                    <p className="text-sm text-muted-foreground mb-3 italic">
                      {question.rationale}
                    </p>
                  )}

                  {/* Input Field */}
                  {question.answerType === "select" && question.allowedValues ? (
                    <Select
                      value={currentAnswer}
                      onValueChange={(value) =>
                        handleAnswerChange(question.id, value)
                      }
                      disabled={isSubmitting}
                    >
                      <SelectTrigger
                        id={`q-${question.id}`}
                        className="w-full bg-background"
                      >
                        <SelectValue placeholder="Select an option..." />
                      </SelectTrigger>
                      <SelectContent className="bg-popover border border-border shadow-lg z-50">
                        {question.allowedValues.map((value) => (
                          <SelectItem key={value} value={value}>
                            {value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : question.answerType === "textarea" ? (
                    <Textarea
                      id={`q-${question.id}`}
                      value={currentAnswer}
                      onChange={(e) =>
                        handleAnswerChange(question.id, e.target.value)
                      }
                      placeholder="Your answer..."
                      className="min-h-[100px] resize-none"
                      disabled={isSubmitting}
                    />
                  ) : (
                    <Input
                      id={`q-${question.id}`}
                      type="text"
                      value={currentAnswer}
                      onChange={(e) =>
                        handleAnswerChange(question.id, e.target.value)
                      }
                      placeholder="Your answer..."
                      disabled={isSubmitting}
                    />
                  )}
                </div>
              );
            })}

            {/* Progress & Submit */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-border">
              <div className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {stats.answeredRequired}
                </span>{" "}
                of{" "}
                <span className="font-medium text-foreground">
                  {stats.totalRequired}
                </span>{" "}
                required answered
                {stats.total > stats.totalRequired && (
                  <span className="ml-2">
                    ({stats.totalAnswered} of {stats.total} total)
                  </span>
                )}
              </div>
              <Button
                onClick={handleSubmit}
                disabled={isSubmitting || !allRequiredAnswered()}
                size="lg"
              >
                {isSubmitting ? (
                  <LoadingState message="Submitting..." compact />
                ) : (
                  <>
                    Proceed to debate
                    <ArrowRight className="h-4 w-4 ml-2" />
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
