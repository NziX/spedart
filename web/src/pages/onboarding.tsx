import { activeOnboardingStepState } from "@/atoms";
import Logo from "@/components/Logo";
import ArtistProfile from "@/components/onboarding/ArtistProfile";
import ArtistJourney from "@/components/onboarding/Journey";
import Registration from "@/components/onboarding/Registration";
import Verification from "@/components/onboarding/Verification";
import NationalIdVerification from "@/components/onboarding/NationalIdVerification";
import LiveFaceVerification from "@/components/onboarding/LiveFaceVerification";
import AwaitingApproval from "@/components/onboarding/AwaitingApproval";
import { generatePageTitle } from "@/lib/utils";
import useAuth from "@/hooks/useAuth";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect } from "react";
import { useRecoilState } from "recoil";

const validSteps = [
  "registration",
  "verification",
  "national_id",
  "live_face_verification",
  "artist_journey",
  "profile",
  "awaiting_approval",
] as const;

export default function Onboarding() {
  const [activeStep, setActiveStep] = useRecoilState(activeOnboardingStepState);
  const router = useRouter();
  const { artist } = useAuth();

  useEffect(() => {
    const stepParam = router.query.step;
    if (
      typeof stepParam === "string" &&
      (validSteps as readonly string[]).includes(stepParam)
    ) {
      setActiveStep(stepParam as (typeof validSteps)[number]);
    }
  }, [router.query.step, setActiveStep]);

  return (
    <>
      <Head>
        <title>{generatePageTitle("Create artist profile")}</title>
      </Head>
      <div className="min-h-screen">
        <div className="mx-auto px-4 md:px-6 max-w-7xl w-full py-10">
          <Header isLoggedIn={Boolean(artist)} />
          {activeStep === "registration" && <Registration />}
          {activeStep === "verification" && <Verification />}
          {activeStep === "national_id" && <NationalIdVerification />}
          {activeStep === "live_face_verification" && <LiveFaceVerification />}
          {activeStep === "artist_journey" && <ArtistJourney />}
          {activeStep === "profile" && <ArtistProfile />}
          {activeStep === "awaiting_approval" && <AwaitingApproval />}
        </div>
      </div>
    </>
  );
}

const Header = ({ isLoggedIn }: { isLoggedIn?: boolean }) => {
  return (
    <div className="w-full flex items-center justify-between mb-10">
      <Logo link />
      <div className="flex items-center gap-4 text-sm">
        {isLoggedIn && (
          <Link href={"/dashboard"} className="text-primary font-medium hover:underline">
            &larr; Back to Dashboard
          </Link>
        )}
        <Link href={"/contact"}>Contact us</Link>
      </div>
    </div>
  );
};
