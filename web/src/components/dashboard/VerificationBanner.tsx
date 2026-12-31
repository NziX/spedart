import { activeOnboardingStepState, verificationState } from "@/atoms";
import { Button } from "@/components/ui/button";
import useAuth from "@/hooks/useAuth";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  ShieldAlert,
} from "lucide-react";
import { useRouter } from "next/router";
import { useSetRecoilState } from "recoil";

interface VerificationStepItem {
  key: string;
  label: string;
  description: string;
  completed: boolean;
  actionLabel: string;
  onAction: () => void;
}

export default function VerificationBanner() {
  const { artist } = useAuth();
  const router = useRouter();
  const setActiveOnboardingStep = useSetRecoilState(activeOnboardingStepState);
  const setVerificationData = useSetRecoilState(verificationState);

  if (!artist) return null;

  const hasEmailVerified = artist.isEmailVerified !== false;
  const hasNationalId = Boolean(
    artist.nationalId?.idNumber &&
      artist.nationalId?.frontImage &&
      artist.nationalId?.backImage
  );
  const hasLiveFace = Boolean(artist.nationalId?.liveFacePhoto);
  const hasProfile = Boolean(artist.bio && artist.profilePicture);

  const goToOnboardingStep = (
    step: "verification" | "national_id" | "live_face_verification"
  ) => {
    const vData = {
      email: artist.email || "",
      phoneNumber: artist.phoneNumber || "",
      isEmailVerified: hasEmailVerified,
      isPhoneVerified: true,
    };
    setVerificationData(vData);
    if (typeof window !== "undefined") {
      localStorage.setItem("pendingVerification", JSON.stringify(vData));
    }
    setActiveOnboardingStep(step);
    router.push(`/onboarding?step=${step}`);
  };

  const steps: VerificationStepItem[] = [
    {
      key: "email",
      label: "Email Verification",
      description: "Verify your email address",
      completed: hasEmailVerified,
      actionLabel: "Verify Email",
      onAction: () => goToOnboardingStep("verification"),
    },
    {
      key: "national_id",
      label: "National ID / Passport",
      description: "Upload front & back of your government ID",
      completed: hasNationalId,
      actionLabel: "Upload ID",
      onAction: () => goToOnboardingStep("national_id"),
    },
    {
      key: "live_face",
      label: "Live Face Verification",
      description: "Take a live selfie matching your ID",
      completed: hasLiveFace,
      actionLabel: "Verify Face",
      onAction: () => goToOnboardingStep("live_face_verification"),
    },
    {
      key: "profile",
      label: "Profile Photo & Bio",
      description: "Add your artist photo and journey bio",
      completed: hasProfile,
      actionLabel: "Complete Profile",
      onAction: () => router.push("/dashboard/account"),
    },
  ];

  const missingSteps = steps.filter((s) => !s.completed);
  if (missingSteps.length === 0) {
    return null;
  }

  const completedCount = steps.length - missingSteps.length;
  const nextStep = missingSteps[0];

  return (
    <div className="w-full border-b border-amber-300 dark:border-amber-700/60 bg-amber-50/90 dark:bg-amber-950/30">
      <div className="max-w-[90rem] mx-auto px-4 md:px-6 py-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-sm sm:text-base text-amber-950 dark:text-amber-100">
                  Complete your artist verification
                </p>
                <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-200/80 dark:bg-amber-800/70 text-amber-900 dark:text-amber-100">
                  {completedCount} of {steps.length} completed &bull;{" "}
                  {missingSteps.length} missing
                </span>
              </div>
              <p className="text-xs sm:text-sm text-amber-800 dark:text-amber-200/90 mt-0.5">
                You missed {missingSteps.length} verification{" "}
                {missingSteps.length === 1 ? "step" : "steps"} during
                registration. Please finish them to keep your account verified.
              </p>
            </div>
          </div>

          <Button
            size="sm"
            onClick={nextStep.onAction}
            className="bg-amber-600 hover:bg-amber-700 text-white shrink-0 gap-1.5 self-start sm:self-center"
          >
            {nextStep.actionLabel}
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {steps.map((step) => (
            <div
              key={step.key}
              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                step.completed
                  ? "bg-white/70 dark:bg-card/60 border-emerald-200 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-300"
                  : "bg-white dark:bg-card border-amber-300 dark:border-amber-700/60 text-foreground"
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {step.completed ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <p className="font-semibold truncate">{step.label}</p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {step.completed ? "Completed" : step.description}
                  </p>
                </div>
              </div>
              {!step.completed && (
                <button
                  type="button"
                  onClick={step.onAction}
                  className="text-[11px] font-semibold text-primary hover:underline shrink-0 flex items-center gap-0.5"
                >
                  Fix
                  <CircleDashed className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
