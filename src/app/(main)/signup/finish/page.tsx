"use client";

import { Briefcase, Building2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { AuthButton } from "@/components/auth/AuthButton";
import { AuthTextField } from "@/components/auth/AuthTextField";
import { AuthVisualPanel } from "@/components/auth/AuthVisualPanel";
import { useAuth } from "@/contexts/AuthContext";
import { authApi } from "@/lib/api/authApi";
import { profileApi } from "@/lib/api/profileApi";
import { ROUTES } from "@/lib/routes";
import { anyPhoneError, sanitizeAnyPhoneInput } from "@/lib/utils/phone";

type Role = "creator" | "brand";

/** Where a Google sign-in with no `profiles` row yet lands (see
 * AppShell/AuthContext) — Google hands us a name and email but not a role or
 * phone number, both of which the rest of the app assumes exist. */
export default function FinishProfilePage() {
  const router = useRouter();
  const { user, profile, loading: authLoading } = useAuth();

  const [role, setRole] = useState<Role>("creator");
  const [phone, setPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [errors, setErrors] = useState<{ phone?: string; companyName?: string }>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.replace(ROUTES.login);
  }, [authLoading, user, router]);

  // Already has a complete profile (e.g. back button, a stale bookmark, or
  // landing here again after the account is fully set up) — submitting this
  // form would overwrite their real name/role/username/phone via
  // createProfile's upsert. Send them on, don't let them resubmit it.
  useEffect(() => {
    if (!authLoading && user && profile) {
      router.replace(profile.role === "brand" ? ROUTES.brandCampaigns : ROUTES.home);
    }
  }, [authLoading, user, profile, router]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;

    const fieldErrors: { phone?: string; companyName?: string } = {};
    const phoneMessage = anyPhoneError(phone);
    if (phoneMessage) fieldErrors.phone = phoneMessage;
    if (role === "brand" && !companyName.trim()) {
      fieldErrors.companyName = "Company name is required";
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setErrors({});
    setFormError("");
    setSubmitting(true);
    try {
      if (role === "brand" && (await profileApi.isCompanyNameTaken(companyName, user.id))) {
        setErrors({ companyName: "A brand account for this company already exists. Log in instead, or contact support if this is a mistake." });
        setSubmitting(false);
        return;
      }

      const name =
        (user.user_metadata?.full_name as string | undefined) ||
        (user.user_metadata?.name as string | undefined) ||
        user.email!.split("@")[0];

      await authApi.createProfile({
        userId: user.id,
        email: user.email!,
        name,
        role: role === "brand" ? "brand" : "both",
        phone: sanitizeAnyPhoneInput(phone),
      });

      if (role === "brand") {
        await profileApi.createBrandProfile({
          userId: user.id,
          companyName: companyName.trim(),
          workEmail: user.email!,
        });
        router.push(ROUTES.brandOnboarding);
      } else {
        await Promise.all([
          profileApi.createMentorProfile(user.id),
          profileApi.createLearnerProfile(user.id),
        ]);
        router.push(ROUTES.interestsOnboarding);
      }
    } catch (error) {
      setFormError((error as Error)?.message || "Something went wrong. Please try again.");
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-landing-theme flex flex-1 bg-void text-text-primary">
      <AuthVisualPanel imageSrc="/auth/signup-hero.webp" />

      <main className="flex w-full flex-1 items-center justify-center px-6 py-16 lg:w-[40%]">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col gap-3">
            <p className="text-sm text-text-secondary">
              Welcome to <span className="font-semibold text-text-primary">Connectiqo</span>
            </p>
            <h1 className="text-2xl font-bold text-text-primary">Finish your profile</h1>
            <p className="text-sm text-text-secondary">
              Just a couple of details and you&apos;re in.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            {formError ? (
              <p className="rounded-xl border border-accent-error/35 bg-accent-error/10 px-3.5 py-2.5 text-sm text-accent-error">
                {formError}
              </p>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setRole("creator")}
                className={`flex flex-col items-center gap-2 rounded-xl border px-4 py-5 text-sm font-semibold transition-colors ${
                  role === "creator"
                    ? "border-accent-primary bg-accent-primary/10 text-accent-primary"
                    : "border-border-light text-text-secondary"
                }`}
              >
                <Sparkles size={20} />
                Creator
              </button>
              <button
                type="button"
                onClick={() => setRole("brand")}
                className={`flex flex-col items-center gap-2 rounded-xl border px-4 py-5 text-sm font-semibold transition-colors ${
                  role === "brand"
                    ? "border-accent-primary bg-accent-primary/10 text-accent-primary"
                    : "border-border-light text-text-secondary"
                }`}
              >
                <Building2 size={20} />
                Brand
              </button>
            </div>

            {role === "brand" ? (
              <AuthTextField
                icon={Briefcase}
                type="text"
                placeholder="Company Name"
                value={companyName}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  if (errors.companyName) setErrors((prev) => ({ ...prev, companyName: undefined }));
                }}
                disabled={submitting}
              />
            ) : null}
            {errors.companyName ? (
              <p className="text-xs text-accent-error">{errors.companyName}</p>
            ) : null}

            <input
              type="tel"
              inputMode="tel"
              placeholder="Phone number"
              value={phone}
              onChange={(e) => {
                setPhone(sanitizeAnyPhoneInput(e.target.value));
                if (errors.phone) setErrors((prev) => ({ ...prev, phone: undefined }));
              }}
              disabled={submitting}
              className="rounded-xl border border-border-light bg-surface-sheet px-3.5 py-3 text-sm text-text-primary focus:outline-none"
            />
            {errors.phone ? <p className="text-xs text-accent-error">{errors.phone}</p> : null}

            <AuthButton loading={submitting} className="mt-1">
              {submitting ? "Finishing up…" : "Continue"}
            </AuthButton>
          </form>
        </div>
      </main>
    </div>
  );
}
