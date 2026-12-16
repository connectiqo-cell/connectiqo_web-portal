/**
 * Web route map — the URL-path equivalent of connectfront's
 * src/navigators/screenNames.js + linkingConfig.js. Mobile deep links
 * (connectiqo://mentor/:id) map 1:1 to these paths, so booking
 * confirmations, referral links, and notification taps can point at either
 * client with the same path.
 */
export const ROUTES = {
  // Public / marketing
  home: "/",
  // Now hosted on the external marketing site, not this app.
  privacy: "https://connectiqo.com/privacy",
  terms: "https://connectiqo.com/terms",
  /** Play Console CSAE / child safety standards (hosted on the app web portal). */
  childSafety: "https://app.connectiqo.com/child-safety",

  // Auth
  login: "/login",
  signup: "/signup",
  signupBrand: "/signup/brand",
  signupFinish: "/signup/finish",
  forgotPassword: "/forgot-password",
  onboardingVideo: "/onboarding",
  interestsOnboarding: "/onboarding/interests",
  brandOnboarding: "/onboarding/brand",

  // Learner
  discover: "/discover",
  category: (category: string) => `/category/${encodeURIComponent(category)}`,
  recommended: "/recommended",
  bookings: "/bookings",
  videos: "/videos",

  // Mentor
  mentorProfileDashboard: "/mentor/profile",
  mentorSessions: "/mentor/sessions",
  mentorSchedule: "/mentor/schedule",
  mentorVideos: "/mentor/videos",
  rescheduleRequest: (bookingId: string) => `/mentor/reschedule/${bookingId}`,

  // Brand (CollabHub) — web-only, campaign management
  brandCampaigns: "/brand/campaigns",
  brandCampaignNew: "/brand/campaigns/new",
  brandCampaign: (campaignId: string) => `/brand/campaigns/${campaignId}`,
  brandCampaignEdit: (campaignId: string) => `/brand/campaigns/${campaignId}/edit`,
  brandWallet: "/brand/wallet",

  // CollabHub — creator-facing campaign discovery/applications
  collabHub: "/collabhub",
  collabHubCampaign: (campaignId: string) => `/collabhub/${campaignId}`,
  collabHubApplications: "/collabhub/applications",
  collabHubApplicationDetail: (applicationId: string) => `/collabhub/applications/${applicationId}`,

  // Admin
  admin: "/admin",
  adminUsers: "/admin/users",
  adminVideos: "/admin/videos",
  adminCampaigns: "/admin/campaigns",

  // Shared / modal-equivalent routes
  mentorProfile: (mentorId: string) => `/mentor/${mentorId}`,
  mentorReviews: (mentorId: string) => `/mentor/${mentorId}/reviews`,
  booking: (mentorId: string) => `/booking/${mentorId}`,
  call: (bookingId: string) => `/call/${bookingId}`,
  review: (bookingId: string) => `/review/${bookingId}`,
  rescheduleResponse: (requestId: string) => `/reschedule/${requestId}`,

  transactions: "/transactions",
  messages: "/messages",
  messageThread: (conversationId: string) => `/messages/${conversationId}`,
  settings: "/settings",
  account: "/settings/account",
  editProfile: "/settings/profile",
  editProfileForm: "/settings/profile/edit",
  payoutSetup: "/settings/payout",
  recordings: "/settings/recordings",
  wallet: "/settings/wallet",
  notifications: "/notifications",
} as const;
