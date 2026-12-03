"use client";

import { ArrowLeft, Camera, Check, Plus, Trash2, User, X } from "lucide-react";
import Link from "next/link";
import OptimizedImage from "@/components/OptimizedImage";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { CameraCaptureModal } from "@/components/CameraCaptureModal";
import { CountryCodeSelect } from "@/components/auth/CountryCodeSelect";
import { DeleteAccountButton } from "@/components/settings/DeleteAccountButton";
import { useAuth } from "@/contexts/AuthContext";
import { useInterestsStatus } from "@/contexts/InterestsStatusContext";
import { fetchActiveCategories } from "@/lib/api/contentApi";
import { profileApi } from "@/lib/api/profileApi";
import { BRAND_CATEGORIES } from "@/lib/constants/brandCategories";
import { ROUTES } from "@/lib/routes";
import { toggleMentorCategory } from "@/lib/utils/mentorCategories";
import {
  DEFAULT_COUNTRY,
  formatStoredPhone,
  nationalNumberError,
  parseStoredPhone,
  sanitizeNationalNumber,
  type Country,
} from "@/lib/utils/phone";
import { sanitizeUsernameInput, usernameFormatError } from "@/lib/utils/username";

export default function EditProfilePage() {
  const router = useRouter();
  const { user, profile, loading: authLoading, refreshProfile } = useAuth();
  const { refresh: refreshInterestsStatus } = useInterestsStatus();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [username, setUsername] = useState("");
  const [usernameCheck, setUsernameCheck] = useState<{ value: string; available: boolean } | null>(null);
  const [bio, setBio] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [showCamera, setShowCamera] = useState(false);

  const isLearner = profile?.role !== "mentor" && profile?.role !== "brand";
  const isMentor = profile?.role === "mentor" || profile?.role === "both";

  // Category list — live from mentor_categories, shared by the learner interests
  // picker below and the mentor's own Category field.
  const [categories, setCategories] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [interestsLoaded, setInterestsLoaded] = useState(false);

  // Mentor profile fields
  const [mentorLoading, setMentorLoading] = useState(!isMentor);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [showCoverCamera, setShowCoverCamera] = useState(false);
  const coverFileInputRef = useRef<HTMLInputElement>(null);
  const [specialization, setSpecialization] = useState("");
  const [category, setCategory] = useState("");
  const [experienceYears, setExperienceYears] = useState("0");
  const [pricePerHour, setPricePerHour] = useState("0");
  const [location, setLocation] = useState("");
  const [website, setWebsite] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [xUrl, setXUrl] = useState("");
  const [instagramUrl, setInstagramUrl] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState("");

  const isBrandAccount = profile?.role === "brand";
  // CollabHub shows brands the bio/location/links collected by the mentor
  // fields above, read straight from mentor_profiles — there is no separate
  // creator profile to keep in sync.

  // Brand company-profile fields — editable here now (previously only
  // settable once, at /onboarding/brand, with no way back in).
  const [brandLoading, setBrandLoading] = useState(true);
  const [brandWebsite, setBrandWebsite] = useState("");
  const [brandIndustry, setBrandIndustry] = useState("");
  const [brandDescription, setBrandDescription] = useState("");

  useEffect(() => {
    if (!authLoading && !user) router.replace(ROUTES.login);
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user || !isBrandAccount) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await profileApi.getBrandProfile(user.id);
        if (cancelled || !data) return;
        setBrandWebsite(data.website || "");
        setBrandIndustry(data.industry || "");
        setBrandDescription(data.description || "");
      } catch (err) {
        console.error("Could not load brand profile:", err);
      } finally {
        if (!cancelled) setBrandLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isBrandAccount]);

  useEffect(() => {
    if (!profile) return;
    // Deferred to a microtask so this reacts to `profile` arriving/changing
    // rather than setting state synchronously inside the effect body.
    void Promise.resolve().then(() => {
      setName(profile.name || "");
      setUsername(profile.username || "");
      setAvatarUrl(profile.avatar_url || null);
    });
  }, [profile]);

  // phone cannot come from `profile` — AuthContext does not select it, and
  // cannot, so it has to be fetched through the RPC. Without this the field
  // rendered empty and saving wrote that emptiness back as NULL.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      const saved = await profileApi.getMyPhone();
      if (!cancelled && saved) {
        const { country: savedCountry, nationalNumber } = parseStoredPhone(saved);
        setCountry(savedCountry);
        setPhone(nationalNumber);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !isLearner) return;
    let cancelled = false;
    (async () => {
      const [rows, learnerProfile] = await Promise.all([
        fetchActiveCategories().catch(() => []),
        profileApi.getLearnerProfile(user.id).catch(() => null),
      ]);
      if (cancelled) return;
      if (rows.length) setCategories(rows.map((r) => r.name));
      setInterests(learnerProfile?.interests || []);
      // Mentor bio takes precedence for dual-role users; the mentor effect below sets it.
      if (!isMentor) setBio(learnerProfile?.bio || "");
      setInterestsLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isLearner]);

  useEffect(() => {
    if (!user || !isMentor) return;
    let cancelled = false;
    (async () => {
      try {
        const [data, categoryRows] = await Promise.all([
          profileApi.getMentorProfile(user.id),
          fetchActiveCategories().catch(() => []),
        ]);
        if (cancelled) return;
        setCoverUrl(data.cover_image_url || null);
        setSpecialization(data.specialization || "");

        const categoryNames = categoryRows.map((r) => r.name);
        if (categoryNames.length) setCategories(categoryNames);
        // A saved category can be stale (admin renamed/merged/deleted it since) or
        // otherwise not a real category — fall back to "Other" for display rather
        // than silently showing an invalid/blank selection. Only applied when we
        // actually have a live list to check against, so a failed fetch doesn't
        // wrongly bucket every mentor into "Other".
        const savedCategory = data.category || "";
        const matchesKnownCategory =
          categoryNames.length === 0 || categoryNames.some((c) => c.toLowerCase() === savedCategory.toLowerCase());
        setCategory(savedCategory && !matchesKnownCategory ? "Other" : savedCategory);

        setBio(data.bio || "");
        setExperienceYears(String(data.experience_years ?? 0));
        setPricePerHour(String(data.price_per_hour ?? 0));
        setLocation(data.location || "");
        setWebsite(data.website || "");
        setLinkedinUrl(data.linkedin_url || "");
        setXUrl(data.x_url || "");
        setInstagramUrl(data.instagram_url || "");
        setYoutubeUrl(data.youtube_url || "");
        setSkills((data.skills as string[]) || []);
      } catch (err) {
        console.error("Could not load mentor profile:", err);
      } finally {
        if (!cancelled) setMentorLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isMentor]);

  const usernameError = usernameFormatError(username);
  // Derived, not stored: once `username` moves past what usernameCheck was
  // computed for, this naturally falls back to null/checking on its own —
  // no effect needed to explicitly "reset" state when the input changes.
  const usernameAvailable = usernameCheck?.value === username ? usernameCheck.available : null;
  const checkingUsername = Boolean(user && username && !usernameError && usernameAvailable === null);

  useEffect(() => {
    if (!user || !username || usernameError) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const available = await profileApi.isUsernameAvailable(username, user.id);
        if (!cancelled) setUsernameCheck({ value: username, available });
      } catch {
        // leave unresolved — the DB unique constraint still guards the actual save
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, username, usernameError]);

  const handleToggleInterest = (category: string) => {
    setInterests((prev) => toggleMentorCategory(prev, category));
  };

  const uploadAvatarFile = async (file: File) => {
    if (!user) return;
    setUploading(true);
    setError("");
    try {
      const url = await profileApi.uploadAvatar({ userId: user.id, file });
      setAvatarUrl(url);
      refreshProfile();
    } catch (err) {
      setError((err as Error)?.message || "Could not upload photo");
    } finally {
      setUploading(false);
    }
  };

  const handleAvatarChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await uploadAvatarFile(file);
  };

  const handleCameraCapture = async (file: File) => {
    setShowCamera(false);
    await uploadAvatarFile(file);
  };

  const handleRemoveAvatar = async () => {
    if (!user) return;
    if (!window.confirm("Remove your profile photo?")) return;
    setUploading(true);
    setError("");
    try {
      await profileApi.removeAvatar({ userId: user.id });
      setAvatarUrl(null);
      refreshProfile();
    } catch (err) {
      setError((err as Error)?.message || "Could not remove photo");
    } finally {
      setUploading(false);
    }
  };

  const uploadCoverFile = async (file: File) => {
    if (!user) return;
    setUploadingCover(true);
    setError("");
    try {
      const url = await profileApi.uploadCoverImage({ userId: user.id, file });
      setCoverUrl(url);
    } catch (err) {
      setError((err as Error)?.message || "Could not upload cover photo");
    } finally {
      setUploadingCover(false);
    }
  };

  const handleCoverChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    await uploadCoverFile(file);
  };

  const handleCoverCameraCapture = async (file: File) => {
    setShowCoverCamera(false);
    await uploadCoverFile(file);
  };

  const handleRemoveCover = async () => {
    if (!user) return;
    if (!window.confirm("Remove your cover photo?")) return;
    setUploadingCover(true);
    setError("");
    try {
      await profileApi.removeCoverImage({ userId: user.id });
      setCoverUrl(null);
    } catch (err) {
      setError((err as Error)?.message || "Could not remove cover photo");
    } finally {
      setUploadingCover(false);
    }
  };

  const handleAddSkill = () => {
    const value = skillInput.trim();
    if (!value) return;
    if (!skills.some((s) => s.toLowerCase() === value.toLowerCase())) {
      setSkills((prev) => [...prev, value]);
    }
    setSkillInput("");
  };

  const handleRemoveSkill = (skill: string) => {
    setSkills((prev) => prev.filter((s) => s !== skill));
  };

  const sectionsLoading = (isMentor && mentorLoading) || (isLearner && !interestsLoaded) || (isBrandAccount && brandLoading);

  const handleSave = async () => {
    if (!user) return;
    if (usernameError) {
      setError(usernameError);
      return;
    }
    if (usernameAvailable === false) {
      setError("That username is already taken. Try another one.");
      return;
    }
    if (isMentor && Number(pricePerHour) < 1) {
      setError("Price per session must be at least ₹1.");
      return;
    }
    // Optional here, unlike signup: an existing account without a number must
    // still be able to save the rest of the form.
    const phoneMessage = nationalNumberError(phone, country, { required: false });
    if (phoneMessage) {
      setError(phoneMessage);
      return;
    }
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const storedPhone = sanitizeNationalNumber(phone, country) ? formatStoredPhone(country, phone) : "";
      const tasks: Promise<unknown>[] = [
        profileApi.updateProfile({ userId: user.id, name, username, phone: storedPhone }),
      ];
      if (isMentor) {
        tasks.push(
          profileApi.updateMentorProfile({
            userId: user.id,
            specialization: specialization.trim(),
            bio: bio.trim(),
            category,
            experienceYears: Number(experienceYears) || 0,
            pricePerHour: Number(pricePerHour) || 0,
            location: location.trim(),
            website: website.trim(),
            linkedinUrl: linkedinUrl.trim(),
            xUrl: xUrl.trim(),
            instagramUrl: instagramUrl.trim(),
            youtubeUrl: youtubeUrl.trim(),
            skills,
          }),
        );
      }
      if (isLearner) {
        tasks.push(
          profileApi.updateLearnerProfile({ userId: user.id, bio: bio.trim(), interests }),
        );
      }
      if (isBrandAccount) {
        tasks.push(
          profileApi.updateBrandProfile({
            userId: user.id,
            companyName: name.trim(),
            website: brandWebsite.trim(),
            industry: brandIndustry,
            description: brandDescription.trim(),
          }),
        );
      }
      await Promise.all(tasks);
      refreshProfile();
      if (isLearner) refreshInterestsStatus();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError((err as Error)?.message || "Could not save changes");
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
      <Link
        href={ROUTES.editProfile}
        className="flex w-fit items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary"
      >
        <ArrowLeft size={15} />
        Back to profile
      </Link>
      <h1 className="text-2xl font-bold text-text-primary">Edit Profile</h1>

      {isMentor && !mentorLoading ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Cover Photo
          </span>
          <div
            className="relative flex h-32 w-full items-center justify-center overflow-hidden rounded-2xl bg-surface-chip sm:h-40"
            style={!coverUrl ? { backgroundImage: "var(--gradient-button-primary)" } : undefined}
          >
            {coverUrl ? (
              <OptimizedImage src={coverUrl} alt="Cover" width={1200} height={400} className="h-full w-full object-cover" />
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => coverFileInputRef.current?.click()}
              disabled={uploadingCover}
              className="text-sm font-semibold text-accent-link disabled:opacity-60"
            >
              {uploadingCover ? "Uploading…" : "Upload from device"}
            </button>
            <button
              type="button"
              onClick={() => setShowCoverCamera(true)}
              disabled={uploadingCover}
              className="flex items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary disabled:opacity-60"
            >
              <Camera size={14} />
              Take a photo
            </button>
            {coverUrl ? (
              <button
                type="button"
                onClick={handleRemoveCover}
                disabled={uploadingCover}
                className="flex items-center gap-1.5 text-sm font-semibold text-accent-error hover:opacity-80 disabled:opacity-60"
              >
                <Trash2 size={14} />
                Remove photo
              </button>
            ) : null}
            <input
              ref={coverFileInputRef}
              type="file"
              accept="image/*"
              onChange={handleCoverChange}
              className="hidden"
            />
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-surface-chip"
          aria-label="Change photo"
        >
          {avatarUrl ? (
            <OptimizedImage src={avatarUrl} alt={name} width={80} height={80} className="h-full w-full object-cover" />
          ) : (
            <User size={28} className="text-text-muted" />
          )}
        </button>
        <div className="flex flex-col items-start gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="text-sm font-semibold text-accent-link disabled:opacity-60"
          >
            {uploading ? "Uploading…" : "Upload from device"}
          </button>
          <button
            type="button"
            onClick={() => setShowCamera(true)}
            disabled={uploading}
            className="flex items-center gap-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary disabled:opacity-60"
          >
            <Camera size={14} />
            Take a photo
          </button>
          {avatarUrl ? (
            <button
              type="button"
              onClick={handleRemoveAvatar}
              disabled={uploading}
              className="flex items-center gap-1.5 text-sm font-semibold text-accent-error hover:opacity-80 disabled:opacity-60"
            >
              <Trash2 size={14} />
              Remove photo
            </button>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleAvatarChange}
            className="hidden"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Name
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary focus:outline-none"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Username
          </span>
          <input
            value={username}
            onChange={(e) => setUsername(sanitizeUsernameInput(e.target.value))}
            placeholder="e.g. nishadnikam"
            className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          {usernameError ? (
            <span className="text-xs text-accent-error">{usernameError}</span>
          ) : checkingUsername ? (
            <span className="text-xs text-text-muted">Checking availability…</span>
          ) : usernameAvailable === false ? (
            <span className="text-xs text-accent-error">Already taken.</span>
          ) : usernameAvailable === true ? (
            <span className="text-xs text-accent-success">
              app.connectiqo.com/mentor/{username}
            </span>
          ) : null}
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Phone Number
          </span>
          <div className="flex items-center gap-2 rounded-xl border border-border-light bg-surface-sheet px-3 py-2">
            <CountryCodeSelect
              value={country}
              onChange={(c) => {
                setCountry(c);
                setPhone("");
              }}
            />
            <input
              type="tel"
              inputMode="numeric"
              value={phone}
              onChange={(e) => setPhone(sanitizeNationalNumber(e.target.value, country))}
              maxLength={country.length ?? 14}
              placeholder="98765 43210"
              className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
            />
          </div>
          <span className="text-xs text-text-muted">
            Private — only you can see it. Counts towards your profile score.
          </span>
        </label>
      </div>

      {!isBrandAccount ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            About You
          </span>
          <textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={3}
            placeholder="Tell people a bit about yourself."
            className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
          />
        </label>
      ) : null}

      {isMentor && !mentorLoading ? (
        <div className="flex flex-col gap-4 border-t border-border-light pt-6">
          <div>
            <h2 className="text-lg font-bold text-text-primary">Creator Profile</h2>
            <p className="mt-0.5 text-xs text-text-muted">
              Manage your creator profile and pricing
            </p>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Specialization
            </span>
            <input
              value={specialization}
              onChange={(e) => setSpecialization(e.target.value)}
              placeholder="e.g. Senior Frontend Engineer"
              className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Category
            </span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary focus:outline-none"
            >
              <option value="">Select a category</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Experience (years)
              </span>
              <input
                type="number"
                min={0}
                value={experienceYears}
                onChange={(e) => setExperienceYears(e.target.value)}
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Price per session (₹)
              </span>
              <input
                type="number"
                min={1}
                value={pricePerHour}
                onChange={(e) => setPricePerHour(e.target.value)}
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Location
              </span>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Pune, Maharashtra"
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Website
            </span>
            <input
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="e.g. www.example.com — also shown as your Collab Hub portfolio link"
              className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Skills
            </span>
            <div className="flex flex-wrap gap-2">
              {skills.map((skill) => (
                <span
                  key={skill}
                  className="flex items-center gap-1.5 rounded-full border border-accent-link/50 bg-accent-link/15 px-3 py-1.5 text-xs font-semibold text-accent-link"
                >
                  {skill}
                  <button
                    type="button"
                    onClick={() => handleRemoveSkill(skill)}
                    aria-label={`Remove ${skill}`}
                    className="hover:opacity-70"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSkill();
                  }
                }}
                placeholder="e.g. React, Public Speaking"
                className="flex-1 rounded-xl border border-border-light bg-surface-sheet px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddSkill}
                className="flex shrink-0 items-center gap-1 rounded-xl border border-border-light px-3.5 py-2.5 text-sm font-semibold text-text-secondary hover:text-text-primary"
              >
                <Plus size={14} />
                Add
              </button>
            </div>
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                LinkedIn
              </span>
              <input
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                placeholder="https://linkedin.com/in/…"
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Twitter / X
              </span>
              <input
                value={xUrl}
                onChange={(e) => setXUrl(e.target.value)}
                placeholder="https://x.com/…"
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Instagram
              </span>
              <input
                value={instagramUrl}
                onChange={(e) => setInstagramUrl(e.target.value)}
                placeholder="https://instagram.com/…"
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                YouTube
              </span>
              <input
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://youtube.com/@…"
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
            </label>
          </div>
        </div>
      ) : null}

      {isBrandAccount && !brandLoading ? (
        <div className="flex flex-col gap-4 border-t border-border-light pt-6">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Company Profile</h2>
            <p className="text-xs text-text-muted">Shown to creators on every campaign you publish.</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">Industry</span>
              <select
                value={brandIndustry}
                onChange={(e) => setBrandIndustry(e.target.value)}
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary focus:outline-none"
              >
                <option value="">Select an industry</option>
                {BRAND_CATEGORIES.map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">Website</span>
              <input
                value={brandWebsite}
                onChange={(e) => setBrandWebsite(e.target.value)}
                placeholder="https://yourbrand.com"
                className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">About your brand</span>
            <textarea
              value={brandDescription}
              onChange={(e) => setBrandDescription(e.target.value)}
              rows={4}
              maxLength={500}
              placeholder="What does your brand sell, and what kind of creators are you looking for?"
              className="rounded-xl border border-border-light bg-surface-sheet px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
            />
            <span className="self-end text-[11px] text-text-muted">{brandDescription.length}/500</span>
          </label>
        </div>
      ) : null}

      {isLearner ? (
        <div className="flex flex-col gap-3 border-t border-border-light pt-6">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Interests</h2>
            <p className="mt-0.5 text-xs text-text-muted">
              Add or remove categories to fine-tune your &quot;Recommended for you&quot; feed.
            </p>
          </div>

          {!interestsLoaded ? (
            <p className="text-sm text-text-muted">Loading…</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {interests.map((category) => (
                  <button
                    key={category}
                    type="button"
                    onClick={() => handleToggleInterest(category)}
                    className="flex items-center gap-1.5 rounded-full border border-accent-link/50 bg-accent-link/15 px-3 py-1.5 text-xs font-semibold text-accent-link"
                  >
                    <Check size={12} />
                    {category}
                  </button>
                ))}
                {interests.length === 0 ? (
                  <p className="text-xs text-text-muted">No interests selected yet.</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                  Add more
                </span>
                <div className="flex flex-wrap gap-2">
                  {categories
                    .filter((c) => !interests.some((i) => i.toLowerCase() === c.toLowerCase()))
                    .map((category) => (
                      <button
                        key={category}
                        type="button"
                        onClick={() => handleToggleInterest(category)}
                        className="flex items-center gap-1.5 rounded-full border border-border-light px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
                      >
                        <Plus size={12} />
                        {category}
                      </button>
                    ))}
                </div>
              </div>
            </>
          )}
        </div>
      ) : null}

      <div className="flex flex-col gap-2 border-t border-border-light pt-6">
        {error ? <p className="text-sm text-accent-error">{error}</p> : null}
        {saved ? <p className="text-sm text-accent-success">Saved.</p> : null}
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || sectionsLoading || Boolean(usernameError) || usernameAvailable === false}
          className="flex h-11 w-fit items-center justify-center rounded-full px-6 text-sm font-semibold text-text-on-accent disabled:opacity-60"
          style={{ backgroundImage: "var(--gradient-button-primary)" }}
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>

      <div className="flex flex-col gap-2 rounded-2xl border border-accent-error/25 bg-accent-error/5 p-4">
        <span className="text-xs font-semibold uppercase tracking-wide text-accent-error">
          Danger zone
        </span>
        <p className="text-xs text-text-muted">
          Deleting your account signs you out everywhere and can&apos;t be undone.
        </p>
        <DeleteAccountButton />
      </div>

      {showCamera ? (
        <CameraCaptureModal onCapture={handleCameraCapture} onClose={() => setShowCamera(false)} />
      ) : null}
      {showCoverCamera ? (
        <CameraCaptureModal onCapture={handleCoverCameraCapture} onClose={() => setShowCoverCamera(false)} />
      ) : null}
    </main>
  );
}
