import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowLeft,
  CheckCircle,
  AlertCircle,
  ChevronDown,
  Pencil,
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
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  getInquiryQuestions,
  submitInquiryAnswers,
  getSession,
  patchSessionQuery,
} from "@/lib/api";
import {
  assertInquiryComplete,
  ContractViolationError,
  getInquiryIncompleteSummary,
  getInquiryQuestionBodyText,
  isInquiryAnswerSatisfied,
} from "@/lib/contracts";
import { queryUnderstandingBullets } from "@/lib/inquiryUi";
import type { InquiryQuestion, ApiError, InquiryAnswer } from "@/lib/types";

const QUESTIONS_PER_STEP = 2;
const DRAFT_STORAGE_KEY = (sessionId: string) => `inquiry-draft:${sessionId}`;

type NormalizedQuestion = {
  id: string;
  text: string;
  category?: string;
  rationale?: string;
  required: boolean;
  answerType: string;
  allowedValues?: string[];
};

function normalizeQuestion(q: InquiryQuestion, fallbackIndex: number): NormalizedQuestion {
  const rawAt = typeof q.answer_type === "string" ? q.answer_type : "text";
  const withValues =
    Array.isArray(q.allowed_values) && q.allowed_values.length > 0 ? q.allowed_values : undefined;
  let answerType = rawAt;
  if (rawAt === "choice" && withValues) {
    answerType = "select";
  } else if ((rawAt === "text" || rawAt === "textarea") && !withValues) {
    answerType = "choice_with_detail";
  }
  const normalizedValues =
    answerType === "choice_with_detail" && !withValues
      ? ["Use defaults", "No strong preference", "Other (type your own)"]
      : withValues;

  return {
    id: q.id || q.q_id || `q_fallback_${fallbackIndex}`,
    text: getInquiryQuestionBodyText(q),
    category: typeof q.category === "string" ? q.category : undefined,
    rationale: q.rationale,
    required: q.required !== false,
    answerType,
    allowedValues: normalizedValues,
  };
}

function parseMultiChoice(raw: string): string[] {
  return raw
    .split("||")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseChoiceDetail(raw: string): { c: string; d: string } {
  try {
    const o = JSON.parse(raw) as { c?: string; d?: string };
    return { c: typeof o.c === "string" ? o.c : "", d: typeof o.d === "string" ? o.d : "" };
  } catch {
    return { c: "", d: "" };
  }
}

function isOtherChoice(value: string): boolean {
  return /\bother\b|\bcustom\b|something else/i.test(value);
}

function InquiryAnswerField({
  question,
  value,
  onChange,
  disabled,
}: {
  question: NormalizedQuestion;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  const { id, answerType, allowedValues } = question;

  if (answerType === "select" && allowedValues?.length) {
    return (
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={`q-${id}`} className="w-full bg-background">
          <SelectValue placeholder="Select an option…" />
        </SelectTrigger>
        <SelectContent className="bg-popover border border-border shadow-lg z-50">
          {allowedValues.map((opt) => (
            <SelectItem key={opt} value={opt}>
              {opt}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  if (answerType === "multi_choice" && allowedValues?.length) {
    const selected = new Set(parseMultiChoice(value));
    const toggle = (opt: string) => {
      const next = new Set(selected);
      if (next.has(opt)) next.delete(opt);
      else next.add(opt);
      onChange([...next].join("||"));
    };
    return (
      <div className="flex flex-wrap gap-2" id={`q-${id}`}>
        {allowedValues.map((opt) => (
          <Button
            key={opt}
            type="button"
            variant={selected.has(opt) ? "default" : "outline"}
            size="sm"
            className="rounded-full"
            disabled={disabled}
            onClick={() => toggle(opt)}
          >
            {opt}
          </Button>
        ))}
      </div>
    );
  }

  if (answerType === "likert_5") {
    const labels =
      allowedValues && allowedValues.length >= 5
        ? allowedValues.slice(0, 5)
        : ["1", "2", "3", "4", "5"];
    return (
      <RadioGroup
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        className="!flex flex-row flex-wrap gap-x-4 gap-y-2"
        id={`q-${id}`}
      >
        {labels.map((label, i) => {
          const v = String(i + 1);
          return (
            <div key={v} className="flex items-center gap-2">
              <RadioGroupItem value={v} id={`${id}-likert-${v}`} />
              <Label htmlFor={`${id}-likert-${v}`} className="font-normal cursor-pointer text-sm">
                {label}
              </Label>
            </div>
          );
        })}
      </RadioGroup>
    );
  }

  if (answerType === "choice_with_detail" && allowedValues?.length) {
    const { c, d } = parseChoiceDetail(value);
    const showDetail = isOtherChoice(c);
    const setComposite = (nextC: string, nextD: string) => {
      onChange(JSON.stringify({ c: nextC, d: nextD }));
    };
    return (
      <div className="space-y-3" id={`q-${id}`}>
        <Select
          value={c || undefined}
          onValueChange={(nv) => setComposite(nv, d)}
          disabled={disabled}
        >
          <SelectTrigger className="w-full bg-background">
            <SelectValue placeholder="Choose one…" />
          </SelectTrigger>
          <SelectContent className="bg-popover border border-border shadow-lg z-50">
            {allowedValues.map((opt) => (
              <SelectItem key={opt} value={opt}>
                {opt}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {showDetail && (
          <Textarea
            value={d}
            onChange={(e) => setComposite(c, e.target.value)}
            placeholder="Type your custom option…"
            className="min-h-[80px] resize-none"
            disabled={disabled}
          />
        )}
      </div>
    );
  }

  if (answerType === "textarea") {
    return (
      <Textarea
        id={`q-${id}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Your answer…"
        className="min-h-[100px] resize-none"
        disabled={disabled}
      />
    );
  }

  if (answerType === "number") {
    return (
      <Input
        id={`q-${id}`}
        type="number"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Enter a number…"
        disabled={disabled}
      />
    );
  }

  if (answerType === "date") {
    return (
      <Input
        id={`q-${id}`}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      />
    );
  }

  return (
    <Input
      id={`q-${id}`}
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Your answer…"
      disabled={disabled}
    />
  );
}

export default function InquiryPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [questions, setQuestions] = useState<InquiryQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [userQuery, setUserQuery] = useState("");
  const [currentStep, setCurrentStep] = useState(0);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [submitError, setSubmitError] = useState<ApiError | null>(null);

  const [editQueryOpen, setEditQueryOpen] = useState(false);
  const [editQueryText, setEditQueryText] = useState("");
  const [isSavingQuery, setIsSavingQuery] = useState(false);

  const normalizedQuestions = useMemo(
    () => questions.map((q, i) => normalizeQuestion(q, i)),
    [questions]
  );

  const stepCount = Math.max(1, Math.ceil(normalizedQuestions.length / QUESTIONS_PER_STEP));
  const stepStart = currentStep * QUESTIONS_PER_STEP;
  const stepQuestions = normalizedQuestions.slice(stepStart, stepStart + QUESTIONS_PER_STEP);

  const loadInitial = useCallback(async () => {
    if (!sessionId) return;
    setIsLoading(true);
    setLoadError(null);

    try {
      const [sess, iq] = await Promise.all([
        getSession(sessionId),
        getInquiryQuestions(sessionId),
      ]);
      setUserQuery(sess.query?.user_query ?? "");
      setEditQueryText(sess.query?.user_query ?? "");
      const list = iq.questions || [];
      setQuestions(list);

      const key = DRAFT_STORAGE_KEY(sessionId);
      try {
        const raw = sessionStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            answers?: Record<string, string>;
            currentStep?: number;
          };
          if (parsed.answers && typeof parsed.answers === "object") {
            setAnswers(parsed.answers);
          }
          if (typeof parsed.currentStep === "number" && parsed.currentStep >= 0) {
            const maxStep = Math.max(0, Math.ceil(list.length / QUESTIONS_PER_STEP) - 1);
            setCurrentStep(Math.min(parsed.currentStep, maxStep));
          }
        } else {
          setAnswers({});
          setCurrentStep(0);
        }
      } catch {
        setAnswers({});
        setCurrentStep(0);
      }
    } catch (err) {
      setLoadError(err as ApiError);
    } finally {
      setIsLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    void loadInitial();
  }, [sessionId, loadInitial]);

  useEffect(() => {
    if (!sessionId || isLoading || questions.length === 0) return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      try {
        sessionStorage.setItem(
          DRAFT_STORAGE_KEY(sessionId),
          JSON.stringify({ answers, currentStep })
        );
        setDraftSavedAt(Date.now());
      } catch {
        /* quota / private mode */
      }
    }, 450);
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    };
  }, [sessionId, answers, currentStep, isLoading, questions.length]);

  const handleAnswerChange = useCallback(
    (questionId: string, value: string) => {
      setAnswers((prev) => ({ ...prev, [questionId]: value }));
      if (submitError) setSubmitError(null);
    },
    [submitError]
  );

  const allRequiredAnswered = useCallback(() => {
    return normalizedQuestions
      .filter((q) => q.required)
      .every((q) => {
        const raw = answers[q.id];
        const orig = questions.find((x) => (x.id || x.q_id) === q.id) ?? {};
        return isInquiryAnswerSatisfied(orig as InquiryQuestion, raw);
      });
  }, [normalizedQuestions, questions, answers]);

  const stepRequiredSatisfied = useCallback(() => {
    return stepQuestions
      .filter((q) => q.required)
      .every((q) => {
        const raw = answers[q.id];
        const orig = questions.find((x) => (x.id || x.q_id) === q.id) ?? {};
        return isInquiryAnswerSatisfied(orig as InquiryQuestion, raw);
      });
  }, [stepQuestions, questions, answers]);

  const getAnswerStats = useCallback(() => {
    const required = normalizedQuestions.filter((q) => q.required);
    const answeredRequired = required.filter((q) => {
      const raw = answers[q.id];
      const orig = questions.find((x) => (x.id || x.q_id) === q.id) ?? {};
      return isInquiryAnswerSatisfied(orig as InquiryQuestion, raw);
    }).length;
    const totalAnswered = normalizedQuestions.filter((q) => {
      const raw = answers[q.id];
      const orig = questions.find((x) => (x.id || x.q_id) === q.id) ?? {};
      return isInquiryAnswerSatisfied(orig as InquiryQuestion, raw);
    }).length;
    return {
      answeredRequired,
      totalRequired: required.length,
      totalAnswered,
      total: normalizedQuestions.length,
    };
  }, [normalizedQuestions, questions, answers]);

  const handleSubmit = async () => {
    if (!sessionId) return;

    try {
      assertInquiryComplete(questions, answers);
    } catch (e) {
      if (e instanceof ContractViolationError) {
        const summary = getInquiryIncompleteSummary(questions, answers);
        toast.error("Almost there", summary || e.message);
        return;
      }
      throw e;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const answersArray: InquiryAnswer[] = normalizedQuestions
        .filter((q) => {
          const raw = answers[q.id];
          const orig = questions.find((x) => (x.id || x.q_id) === q.id) ?? {};
          return isInquiryAnswerSatisfied(orig as InquiryQuestion, raw);
        })
        .map((q) => ({ q_id: q.id, answer: answers[q.id].trim() }));

      await submitInquiryAnswers(sessionId, answersArray);
      try {
        sessionStorage.removeItem(DRAFT_STORAGE_KEY(sessionId));
      } catch {
        /* ignore */
      }
      toast.success("Saved - opening debate", "Your answers were recorded for this session.");
      navigate(`/s/${sessionId}/debate`);
    } catch (err) {
      setSubmitError(err as ApiError);
      toast.error("Submission failed", "Your answers have been preserved. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const saveEditedQuery = async () => {
    if (!sessionId) return;
    const trimmed = editQueryText.trim();
    if (!trimmed) {
      toast.error("Empty query", "Please enter a question or claim.");
      return;
    }
    setIsSavingQuery(true);
    try {
      await patchSessionQuery(sessionId, trimmed);
      setUserQuery(trimmed);
      setEditQueryOpen(false);
      setAnswers({});
      setCurrentStep(0);
      try {
        sessionStorage.removeItem(DRAFT_STORAGE_KEY(sessionId));
      } catch {
        /* ignore */
      }
      await loadInitial();
      toast.success("Query updated", "Fresh clarifying questions were generated.");
    } catch (err) {
      toast.error("Could not save query", (err as ApiError).message || "Try again.");
    } finally {
      setIsSavingQuery(false);
    }
  };

  const bullets = useMemo(() => queryUnderstandingBullets(userQuery), [userQuery]);
  const stats = getAnswerStats();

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

  return (
    <Layout>
      <div className="max-w-2xl mx-auto">
        <div className="mb-8 animate-fade-in motion-reduce:animate-none">
          <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
            <Link
              to="/"
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              Back to home
            </Link>
            <span aria-hidden>•</span>
            <span className="font-mono">Session {sessionId.slice(0, 8)}…</span>
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-foreground mb-2">
            Shape your debate
          </h2>
          <p className="text-muted-foreground">
            A few targeted questions help the analysis match your stakes—not a generic take. Your
            answers are recorded with the session for verifiable bundles and receipts.
          </p>
        </div>

        {isLoading && (
          <div className="space-y-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        )}

        {loadError && !isLoading && (
          <ApiErrorState
            error={loadError}
            onRetry={loadInitial}
            onBack={() => navigate("/")}
          />
        )}

        {!isLoading && !loadError && questions.length === 0 && (
          <div className="text-center py-12 bg-muted/30 rounded-lg border border-border">
            <CheckCircle className="h-10 w-10 text-pro mx-auto mb-4" />
            <h3 className="font-semibold text-foreground mb-2">No clarifying questions</h3>
            <p className="text-muted-foreground mb-6">
              The system has enough context to proceed directly to the debate.
            </p>
            <Button onClick={() => navigate(`/s/${sessionId}/debate`)}>
              Proceed to debate
              <ArrowRight className="h-4 w-4 ml-2" />
            </Button>
          </div>
        )}

        {!isLoading && !loadError && questions.length > 0 && (
          <div className="space-y-6 animate-fade-in motion-reduce:animate-none">
            {userQuery && bullets.length > 0 && (
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">
                  What we understood
                </p>
                <ul className="list-disc pl-5 text-sm text-foreground space-y-1">
                  {bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
                <Collapsible open={editQueryOpen} onOpenChange={setEditQueryOpen}>
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" size="sm" className="mt-2 gap-1 px-0 h-auto text-pro">
                      <Pencil className="h-3 w-3" />
                      Edit your question
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-3 space-y-2">
                    <Textarea
                      value={editQueryText}
                      onChange={(e) => setEditQueryText(e.target.value)}
                      className="min-h-[100px]"
                      disabled={isSavingQuery}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() => void saveEditedQuery()}
                        disabled={isSavingQuery}
                      >
                        {isSavingQuery ? "Saving…" : "Save and refresh questions"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditQueryText(userQuery);
                          setEditQueryOpen(false);
                        }}
                        disabled={isSavingQuery}
                      >
                        Cancel
                      </Button>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </div>
            )}

            <div className="space-y-1">
              <div className="flex justify-between text-sm text-muted-foreground">
                <span>
                  Step <span className="font-medium text-foreground">{currentStep + 1}</span> of{" "}
                  <span className="font-medium text-foreground">{stepCount}</span>
                </span>
                <span>
                  <span className="font-medium text-foreground">{stats.answeredRequired}</span> /{" "}
                  <span className="font-medium text-foreground">{stats.totalRequired}</span> required
                </span>
              </div>
              <div
                className="h-1.5 rounded-full bg-muted overflow-hidden"
                role="progressbar"
                aria-valuenow={currentStep + 1}
                aria-valuemin={1}
                aria-valuemax={stepCount}
              >
                <div
                  className="h-full bg-pro transition-[width] duration-300 ease-out motion-reduce:transition-none"
                  style={{ width: `${((currentStep + 1) / stepCount) * 100}%` }}
                />
              </div>
              {draftSavedAt && (
                <p className="text-xs text-muted-foreground">
                  Draft saved locally in this browser
                </p>
              )}
            </div>

            {submitError && (
              <div className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-medium text-foreground text-sm">Submission failed</p>
                  <p className="text-sm text-muted-foreground mt-1">
                    {(submitError as ApiError).message || "Please try again."}
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    Your answers have been preserved. Correct any issues and resubmit.
                  </p>
                </div>
              </div>
            )}

            {stepQuestions.map((question, idx) => {
              const globalIndex = stepStart + idx;
              const currentAnswer = answers[question.id] || "";
              const orig = questions.find((x) => (x.id || x.q_id) === question.id) as InquiryQuestion;
              const satisfied = isInquiryAnswerSatisfied(orig, currentAnswer);

              return (
                <div
                  key={question.id}
                  className="bg-card border border-border rounded-lg p-5 shadow-sm transition-shadow motion-reduce:transition-none"
                >
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary text-primary-foreground text-xs font-medium">
                        {globalIndex + 1}
                      </span>
                      {question.category && (
                        <span className="text-xs text-muted-foreground">{question.category}</span>
                      )}
                      {question.required && (
                        <span className="px-1.5 py-0.5 text-xs bg-warning-muted text-warning-foreground rounded font-medium">
                          Required
                        </span>
                      )}
                    </div>
                    {satisfied && (
                      <CheckCircle className="h-4 w-4 text-pro shrink-0 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-50 duration-200" />
                    )}
                  </div>

                  <Label htmlFor={`q-${question.id}`} className="text-foreground font-medium block mb-2">
                    {question.text}
                  </Label>

                  {question.rationale && (
                    <Collapsible className="mb-3">
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="flex items-center gap-1 text-sm text-pro hover:underline text-left [&[data-state=open]_svg]:rotate-180"
                        >
                          <ChevronDown className="h-4 w-4 shrink-0 transition-transform duration-200" />
                          Why we&apos;re asking
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="pt-2 text-sm text-muted-foreground pl-1">
                        {question.rationale}
                      </CollapsibleContent>
                    </Collapsible>
                  )}

                  <InquiryAnswerField
                    question={question}
                    value={currentAnswer}
                    onChange={(v) => handleAnswerChange(question.id, v)}
                    disabled={isSubmitting}
                  />
                </div>
              );
            })}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 pt-4 border-t border-border">
              <div className="flex gap-2 order-2 sm:order-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={currentStep === 0 || isSubmitting}
                  onClick={() => setCurrentStep((s) => Math.max(0, s - 1))}
                >
                  <ArrowLeft className="h-4 w-4 mr-1" />
                  Back
                </Button>
                {currentStep < stepCount - 1 ? (
                  <Button
                    type="button"
                    disabled={isSubmitting || !stepRequiredSatisfied()}
                    onClick={() => setCurrentStep((s) => s + 1)}
                  >
                    Next
                    <ArrowRight className="h-4 w-4 ml-1" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => void handleSubmit()}
                    disabled={isSubmitting || !allRequiredAnswered()}
                    size="lg"
                  >
                    {isSubmitting ? (
                      <LoadingState message="Submitting…" compact />
                    ) : (
                      <>
                        Lock in context and continue
                        <ArrowRight className="h-4 w-4 ml-2" />
                      </>
                    )}
                  </Button>
                )}
              </div>
              <p className="text-sm text-muted-foreground order-1 sm:order-2 sm:text-right">
                {stats.totalAnswered} of {stats.total} answered
              </p>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
