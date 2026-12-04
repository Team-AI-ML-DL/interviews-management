// ─── Broadcast Modals ────────────────────────────────────────

export type BroadcastTheme = "indigo" | "emerald" | "rose" | "amber" | "sky" | "violet";
export type BroadcastTitleSize = "sm" | "md" | "lg" | "xl";
export type BroadcastModalSize = "sm" | "md" | "lg";
export type BroadcastTextAlign = "left" | "center";
export type BroadcastAnimation = "zoom" | "slide" | "fade";
export type BroadcastImageFit = "contain" | "cover";
export type BroadcastEffect = "none" | "confetti" | "fireworks" | "snow" | "stars";

export interface BroadcastModal {
  id: string;
  title: string;
  body: string;
  is_published: boolean;
  theme: BroadcastTheme;
  title_size: BroadcastTitleSize;
  modal_size: BroadcastModalSize;
  icon: string;
  text_align: BroadcastTextAlign;
  show_glow: boolean;
  animation: BroadcastAnimation;
  image_url: string | null;
  image_fit: BroadcastImageFit;
  effect: BroadcastEffect;
  badge_label: string;
  close_button_label: string;
  created_by_id: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface BroadcastModalCreate {
  title: string;
  body: string;
  theme: BroadcastTheme;
  title_size: BroadcastTitleSize;
  modal_size: BroadcastModalSize;
  icon: string;
  text_align: BroadcastTextAlign;
  show_glow: boolean;
  animation: BroadcastAnimation;
  image_url: string | null;
  image_fit: BroadcastImageFit;
  effect: BroadcastEffect;
  badge_label: string;
  close_button_label: string;
}

export interface BroadcastModalUpdate {
  title?: string;
  body?: string;
  theme?: BroadcastTheme;
  title_size?: BroadcastTitleSize;
  modal_size?: BroadcastModalSize;
  icon?: string;
  text_align?: BroadcastTextAlign;
  show_glow?: boolean;
  animation?: BroadcastAnimation;
  image_url?: string | null;
  image_fit?: BroadcastImageFit;
  effect?: BroadcastEffect;
  badge_label?: string;
  close_button_label?: string;
}

// ─── Notifications ───────────────────────────────────────────

export interface UnresponsiveLeadNotification {
  thread_id: string;
  company_name: string;
  role: string;
  candidate_name: string | null;
  days_unresponsive: number;
  is_read: boolean;
}

// ─── Internal Messaging ───────────────────────────────────────

export type MessageThreadKind = "dm" | "group" | "channel";

export interface MessageContact {
  id: string;
  full_name: string;
  email: string;
  role: string;
}

export interface MessageAttachment {
  id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  /** Presigned S3 GET URL (7-day expiry) — re-fetch the message to refresh once it lapses. */
  url: string;
  /** Presigned URL for a client-generated page-1 preview (PDFs only). Absent if generation
   * failed or the attachment predates this feature — fall back to a generic file chip. */
  thumbnail_url?: string | null;
}

/** A single internal team message. Not to be confused with `ChatMessage` below, which is
 * the unrelated AI-assistant chat feature. */
export interface TeamMessage {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_name: string;
  body: string;
  /** Contacts explicitly @-tagged via the composer — used to color mentions and notify. */
  mentions: MessageContact[];
  attachments: MessageAttachment[];
  created_at: string;
  edited_at?: string | null;
  /** Set once the message is deleted — `body` is blanked server-side; render a placeholder. */
  deleted_at?: string | null;
}

export interface MessageThreadSummary {
  id: string;
  kind: MessageThreadKind;
  title: string;
  department_id: string | null;
  other_user: MessageContact | null;
  last_message: TeamMessage | null;
  unread_count: number;
  updated_at: string;
}

// ─── Chat ────────────────────────────────────────────────────

export interface ChatAction {
  type:
    | "company_created"
    | "lead_created"
    | "interview_scheduled"
    | "interview_updated"
    | "lead_updated"
    | "lead_outcome_updated"
    | "summary_generated";
  description: string;
  id?: string;
}

/** A write the assistant proposed but has NOT executed yet — nothing happens until the
 * user confirms it via `chatService.confirmAction`/`cancelAction`. */
export interface ChatPendingAction {
  id: string;
  /** Raw tool name, e.g. "create_lead" — used to pick a matching icon. */
  actionType: string;
  summary: string;
  /** Field-level breakdown (e.g. "Company: Acme") so the user confirms real data. */
  details: { label: string; value: string }[];
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  actions?: ChatAction[];
  pendingAction?: ChatPendingAction;
  /** Set once the user has confirmed or cancelled `pendingAction`, so the UI can grey out
   * the control instead of leaving it clickable indefinitely. */
  pendingResolved?: "confirmed" | "cancelled";
  /** Client-side send/receive time (epoch ms) — purely a display timestamp, not persisted. */
  timestamp?: number;
}

// ─── Entity Types ───────────────────────────────────────────

export interface Candidate {
  id: string;
  name: string;
  /** Used for interview notification emails (SES). */
  email: string | null;
  is_active: boolean;
  /** Hex color (e.g. "#6366f1") used as a visual identifier across the app. */
  color: string | null;
  /** Presigned S3 URL for the uploaded profile photo, if any. */
  avatar_url: string | null;
  department_id: string | null;
  department_name: string | null;
  /** Multi-department support: list of department UUIDs. */
  department_ids: string[] | null;
  /** Human-readable names matching department_ids order. */
  department_names: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface CandidateWithInterviews extends Candidate {
  interviews: InterviewSummary[];
}

export interface ResumeProfile {
  id: string;
  name: string;
  is_active: boolean;
  department_id: string | null;
  department_name: string | null;
  bd_id: string | null;
  bd_name: string | null;
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;
  resume_url: string | null;
  location: string | null;
  dob: string | null;
  phone: string | null;
  address: string | null;
  zip_code: string | null;
  ssn_last4: string | null;
  nearby_locations: string | null;
  visa_status: string | null;
  moved_to_us_year: number | null;
  greencard_or_citizenship_year: number | null;
  education_degree: string | null;
  education_start_year: number | null;
  education_end_year: number | null;
  created_at: string;
  updated_at: string;
}

export interface BusinessDeveloper {
  id: string;
  name: string;
  email: string | null;
  is_active: boolean;
  department_ids: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface JobRole {
  id: string;
  name: string;
}

export interface InterviewRoom {
  id: string;
  room_no: string;
  is_active: boolean;
  created_at: string;
}

export interface InterviewRoomFormData {
  room_no: string;
  is_active?: boolean;
}

export interface Company {
  id: string;
  name: string;
  is_staffing_firm: boolean;
  detail: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyWithInterviews extends Company {
  interviews: InterviewSummary[];
}

export interface Interview {
  id: string;
  company_id: string;
  /** Set per round; optional on the initial Lead row until someone is assigned. */
  candidate_id: string | null;
  resume_profile_id: string;
  /** Shared by all rounds of the same opportunity (pipeline). */
  thread_id?: string;
  /** Previous round in the chain, if any. */
  parent_interview_id: string | null;
  role: string;
  salary_range: string | null;
  round: string;
  interview_date: string | null;
  time_est: string | null;
  time_pkt: string | null;
  /** Minutes — how long the interview is scheduled for. Drives the block length on the
   * calendar's time-grid view. Defaults to 30. */
  duration_minutes?: number | null;
  status: string | null;
  /** Internal notes after your presentation (SOP). */
  feedback: string | null;
  /** Notes from the recruiter (separate from pipeline status). */
  recruiter_feedback: string | null;
  bd_id: string | null;
  bd_name: string | null;
  interviewer: string | null;
  interview_link: string | null;
  interview_doc_url?: string | null;
  resume_url?: string | null;
  /** Copy of interview_doc_url with detected keywords highlighted (regenerated each run). */
  interview_doc_highlighted_url?: string | null;
  /** Comma-separated list of keywords found + highlighted in the interview document. */
  interview_doc_keywords?: string | null;
  /** Job description section of the interview document, extracted by AI after upload. */
  job_description?: string | null;
  /** Color-coded phrases of the job description. */
  jd_highlights?: JdHighlight[] | null;
  is_phone_call: boolean;
  /** Interview room assignment — coordinators (and superadmin) assign this. */
  room_id?: string | null;
  room_no?: string | null;
  computed_status: string;
  created_at: string;
  updated_at: string;
  company_name: string | null;
  candidate_name: string | null;
  resume_profile_name: string | null;
  /** When set, use for pipeline badge (full thread size); list may be scoped per user. */
  pipeline_thread_step?: number | null;
  pipeline_thread_total?: number | null;
  /** Thread-level lead (opportunity); same for all rounds in the pipeline. */
  lead_outcome?: string | null;
  lead_status_label?: string | null;
  lead_source?: string | null;
  lead_notes?: string | null;
  lead_closed_at?: string | null;
  closed_sub_status?: string | null;
  /**
   * True when a BD user can see this interview via their department association
   * but it is NOT attributed to their own BD entity. Full detail/edit/delete is
   * restricted — only the summary row is visible.
   */
  bd_dept_only?: boolean;
}

/** GET/PATCH /interviews/thread/:id/lead */
export interface LeadThreadRead {
  thread_id: string;
  lead_outcome: string;
  lead_status_label: string;
  lead_source: string;
  lead_notes?: string | null;
  lead_closed_at?: string | null;
  closed_sub_status?: string | null;
}

export interface LeadThreadUpdate {
  outcome_override?: string | null;
  notes?: string | null;
  clear_override?: boolean;
  closed_at?: string | null;
  is_converted_override?: boolean | null;
  closed_sub_status?: string | null;
}

/** POST /api/v1/leads/ */
export interface LeadCreate {
  company_id: string;
  resume_profile_id: string;
  role: string;
  salary_range?: string | null;
  bd_id?: string | null;
  /** Who entertains this lead (BD); rounds can still use other candidates. */
  candidate_id?: string | null;
  notes?: string | null;
  bd_notes?: string | null;
  arrived_on?: string | null;
  is_converted_override?: boolean | null;
  /** Active department context when creating — ensures multi-dept candidates are stamped to the right dept. */
  active_department_id?: string | null;
  /** First interview's details (from a pasted lead message). Time is US Eastern; PKT is derived server-side. */
  round?: string | null;
  interviewer?: string | null;
  interview_date?: string | null;
  time_est?: string | null;
}

/** POST /api/v1/leads/parse-message — a pasted lead message mapped onto lead-form options. */
export interface LeadMessageParse {
  company_id: string | null;
  company_name: string | null;
  resume_profile_id: string | null;
  candidate_id: string | null;
  job_role_name: string | null;
  job_role_exists: boolean;
  round: string | null;
  interviewer: string | null;
  interview_date: string | null;
  /** "HH:MM:SS", US Eastern */
  time_est: string | null;
}

/** PATCH /api/v1/leads/{thread_id} */
export interface LeadUpdate {
  company_id?: string;
  resume_profile_id?: string;
  role?: string;
  salary_range?: string | null;
  bd_id?: string | null;
  candidate_id?: string | null;
  notes?: string | null;
  bd_notes?: string | null;
  arrived_on?: string | null;
  is_converted_override?: boolean | null;
}

/** GET /api/v1/leads/ — one row per pipeline thread (parent of interview rounds). */
export interface LeadListItem {
  thread_id: string;
  company_id: string;
  company_name: string | null;
  candidate_id: string | null;
  candidate_name: string | null;
  resume_profile_id: string;
  resume_profile_name: string | null;
  primary_bd_id: string | null;
  primary_bd_name: string | null;
  interview_count: number;
  /** When the lead arrived — date on the root lead row only, never updated by interview rounds. */
  lead_arrival_date: string | null;
  first_interview_date: string | null;
  last_interview_date: string | null;
  first_interview_id: string | null;
  /** Latest step — pass as parent_interview_id when adding the next round. */
  last_interview_id: string | null;
  /** Job title from the first step in the thread. */
  primary_role: string | null;
  /** Compensation band from the first step (opportunity default). */
  salary_range: string | null;
  /** Round label on the latest step. */
  last_round: string | null;
  is_converted: boolean;
  is_converted_override: boolean | null;
  lead_outcome: string;
  lead_status_label: string;
  lead_source: string;
  lead_notes: string | null;
  bd_notes: string | null;
  closed_sub_status?: string | null;
}

/** GET /api/v1/leads/ — aggregates for the current filters (full filtered set, not only the page). */
export interface LeadListStats {
  total_leads: number;
  in_pipeline: number;
  /** `lead_outcome === "active"` (subset of in_pipeline-style outcomes). */
  active: number;
  converted: number;
  terminal: number;
  other: number;
  rejected: number;
  dropped: number;
  on_hold: number;
  closed: number;
  closed_won: number;
  closed_lost: number;
  dead: number;
}

/** GET /api/v1/leads/ — paginated list response. */
export interface LeadListPage {
  items: LeadListItem[];
  total: number;
  page: number;
  page_size: number;
  stats: LeadListStats;
}

export type LeadListSort =
  | "last_activity_desc"
  | "last_activity_asc"
  | "company_asc"
  | "company_desc";

export interface LeadListParams {
  page?: number;
  page_size?: number;
  search?: string;
  /** `open` = active / in-play leads (not yet a closed outcome). */
  status?: "all" | "open" | "terminal";
  bd_id?: string;
  resume_profile_id?: string;
  candidate_id?: string;
  /** Multiple candidate IDs (OR'd together). Preferred over `candidate_id` for multi-select filters. */
  candidate_ids?: string[];
  /** Exact `lead_outcome` slug (e.g. rejected, active). */
  outcome?: string;
  lead_source?: "all" | "explicit" | "derived";
  sort?: LeadListSort;
  department_id?: string;
  /** ISO date string YYYY-MM-DD — filters on first_interview_date >= date_from */
  date_from?: string;
  /** ISO date string YYYY-MM-DD — filters on first_interview_date <= date_to */
  date_to?: string;
  is_converted?: boolean | null;
}

export interface InterviewSummary {
  id: string;
  role: string;
  round: string;
  interview_date: string | null;
  /** Used with interview_date for Date (EST) display */
  time_est?: string | null;
  status: string | null;
  computed_status: string;
  company_name?: string | null;
  candidate_name?: string | null;
}

// ─── Dashboard ──────────────────────────────────────────────

/** Dashboard conversion rate: (converted_leads + closed_leads) / denominator; denominator adds only rejected + dead leads. */
export interface DashboardConversionStats {
  converted_leads: number;
  closed_leads: number;
  rejected_leads: number;
  dead_leads: number;
  denominator: number;
}

export interface DayInterview {
  id: string;
  company: string | null;
  candidate: string | null;
  role: string;
  round: string;
  time_est: string | null;
  bd_name: string | null;
  is_closed: boolean;
}

export interface DayInterviews {
  date: string;
  count: number;
  interviews: DayInterview[];
  has_closed: boolean;
}

export interface DashboardStats {
  total_interviews: number;
  legit_interviews: number;
  total_companies: number;
  total_candidates: number;
  total_jobs_closed: number;
  /** Precomputed: (converted interview rounds + closed leads) / (that + rejected + dead leads). */
  conversion_rate_percent?: number;
  conversion_stats?: DashboardConversionStats;
  /** One row per pipeline thread (lead), keyed by human label, e.g. "Lead unresponsive". */
  leads_by_status?: Record<string, number>;
  /** Distinct pipeline threads in scope. */
  total_leads?: number;
  legit_leads?: number;
  interviews_by_status: Record<string, number>;
  interviews_by_company: Record<string, number>;
  interviews_by_candidate: Record<string, number>;
  leads_frequency_weekly: Record<string, number>;
  leads_frequency_monthly: Record<string, number>;
  candidate_metrics: Record<
    string,
    { total: number; total_resolved: number; converted: number; rate: number }
  >;
  recent_interviews: RecentInterview[];
}

export interface RecentInterview {
  id: string;
  thread_id?: string | null;
  company: string | null;
  company_id: string | null;
  company_detail: string | null;
  candidate: string | null;
  resume_profile_name: string | null;
  resume_profile_id: string | null;
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;
  resume_url: string | null;
  role: string;
  round: string;
  date: string | null;
  status: string | null;
  computed_status: string;
  lead_status_label?: string | null;
  lead_outcome?: string | null;
  time_est: string | null;
  time_pkt: string | null;
  bd_name: string | null;
}

export interface ActivityLog {
  id: string;
  actor_user_id: string | null;
  actor_email: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  message: string;
  created_at: string;
}

export interface ActivityLogPage {
  items: ActivityLog[];
  total: number;
  limit: number;
  offset: number;
}

export interface Department {
  id: string;
  name: string;
  slug: string;
  is_active: boolean;
  created_at: string;
  user_count: number;
}

export interface DepartmentFormData {
  name: string;
  slug: string;
  is_active?: boolean;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: string;
  department_id: string | null;
  /** null = role default; [] = all depts; [uuid,...] = specific depts. Used by BD / BD Team Lead / Team Member / Dept Lead / Tech Stack Manager. */
  allowed_dept_ids: string[] | null;
  /** Links this bd/bd-team-lead user to their BusinessDeveloper entity. */
  bd_entity_id: string | null;
  /** For bd users: the user ID of their managing bd-team-lead. */
  team_lead_user_id: string | null;
  is_active: boolean;
  can_broadcast: boolean;
  must_change_password: boolean;
  alarm_enabled: boolean;
  alarm_sound: string | null;
  alarm_style: string | null;
  accent_color: string | null;
  glassmorphism_enabled: boolean;
  /** True once a Jarvis AI trial has ever been granted — trials are one-time only. */
  jarvis_trial_used: boolean;
  /** Jarvis AI access expiry (trial or subscription); null/past = no access. Superadmins bypass this entirely. */
  jarvis_access_until: string | null;
  created_at: string;
  updated_at: string;
  /** Present for team-member role when a Candidate row matches this user's email. */
  candidate_id?: string | null;
  /** True when this BD user's team_lead is a superadmin — grants cross-dept read access. */
  linked_to_superadmin?: boolean;
}

export interface UserFormData {
  email: string;
  full_name: string;
  role: string;
  department_id: string | null;
  /** null = role default; [] = all depts; [uuid,...] = specific depts. */
  allowed_dept_ids: string[] | null;
  /** BD entity this user is linked to (for bd / bd-team-lead roles). */
  bd_entity_id?: string | null;
  /** BD Team Lead user who manages this BD user. */
  team_lead_user_id?: string | null;
  can_broadcast?: boolean;
}

// ─── Form Payloads ──────────────────────────────────────────

export type JdHighlightType = "skill" | "concept" | "requirement" | "compensation" | "employment";

/** An important phrase of a job description, highlighted by type. */
export interface JdHighlight {
  text: string;
  type: JdHighlightType;
}

export interface InterviewFormData {
  company_id: string;
  candidate_id: string;
  resume_profile_id: string;
  role: string;
  salary_range?: string | null;
  round: string;
  interview_date?: string | null;
  time_est?: string | null;
  time_pkt?: string | null;
  duration_minutes?: number | null;
  status?: string | null;
  feedback?: string | null;
  recruiter_feedback?: string | null;
  bd_id?: string | null;
  interviewer?: string | null;
  interview_link?: string | null;
  is_phone_call?: boolean;
  /** Set when creating a follow-up round (next step in the pipeline). */
  parent_interview_id?: string | null;
  thread_id?: string | null;
  room_id?: string | null;
  closed_sub_status?: string | null;
  job_description?: string | null;
  jd_highlights?: JdHighlight[] | null;
}

/** Superadmin: POST /api/v1/admin/backup/ */
/** Fresh, short-lived S3 URL from a `.../access` endpoint. Use it immediately — never store it. */
export interface DocumentAccess {
  url: string;
  expires_in: number;
  expires_at: string;
  filename?: string | null;
}

export type DocumentDisposition = "inline" | "attachment";

export interface DatabaseBackupResult {
  bucket: string;
  s3_key: string;
  size_bytes: number;
  created_at: string;
  /** Pre-signed S3 GET URL, valid for 1 hour. */
  download_url?: string | null;
}

export interface DatabaseBackupListItem {
  s3_key: string;
  size_bytes: number | null;
  last_modified: string | null;
  /** Pre-signed S3 GET URL, valid for 1 hour. */
  download_url?: string | null;
}

export interface DatabaseBackupListResponse {
  items: DatabaseBackupListItem[];
  /** Present when S3 ListBucket was denied; PutObject backups may still succeed. */
  list_unavailable_reason?: string | null;
}

export interface BusinessDeveloperFormData {
  name: string;
  email?: string | null;
  department_ids?: string[] | null;
}

export interface CandidateFormData {
  name: string;
  email?: string | null;
  color?: string | null;
  /** Multi-department: list of department UUIDs. Replaces single department_id. */
  department_ids?: string[] | null;
}

export interface CompanyFormData {
  name: string;
  is_staffing_firm?: boolean;
  detail?: string;
}

export interface BusyDay {
  id: string;
  user_id: string;
  user_name: string;
  /** YYYY-MM-DD */
  date: string;
  /** null = applies to all departments */
  department_id: string | null;
  reason: string | null;
  created_at: string;
}

// ─── Engagements (Teams-like calendar events) ────────────────

export type EngagementStatus = "scheduled" | "completed" | "cancelled" | "tentative";
export type EngagementShowAs = "busy" | "free" | "tentative" | "oof";

export interface Engagement {
  id: string;
  title: string;
  description: string | null;
  /** ISO datetime, UTC. */
  start_time: string;
  /** ISO datetime, UTC. */
  end_time: string;
  is_all_day: boolean;
  location: string | null;
  meeting_link: string | null;
  recurrence_rule: string | null;
  status: string;
  show_as: string;
  /** Minutes before start_time to alert the organizer; null = no reminder. */
  reminder_minutes: number | null;
  organizer_id: string;
  organizer_name: string | null;
  organizer_email: string | null;
  department_id: string | null;
  department_name: string | null;
  company_id: string | null;
  company_name: string | null;
  candidate_id: string | null;
  candidate_name: string | null;
  resume_profile_id: string | null;
  resume_profile_name: string | null;
  bd_id: string | null;
  bd_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface EngagementFormData {
  title: string;
  description?: string | null;
  /** ISO datetime, UTC — use `.toISOString()`. */
  start_time: string;
  /** ISO datetime, UTC — use `.toISOString()`. */
  end_time: string;
  is_all_day?: boolean;
  location?: string | null;
  meeting_link?: string | null;
  status?: string;
  show_as?: string;
  reminder_minutes?: number | null;
  department_id?: string | null;
  company_id?: string | null;
  candidate_id?: string | null;
  resume_profile_id?: string | null;
  bd_id?: string | null;
}

export interface BusyDayCreate {
  /** YYYY-MM-DD */
  date: string;
  reason?: string | null;
  /** Superadmin only — defaults to current user when omitted. */
  user_id?: string | null;
  /** null = all departments; UUID = specific department */
  department_id?: string | null;
}

export interface ResumeProfileFormData {
  name: string;
  is_active?: boolean;
  department_id?: string | null;
  bd_id?: string | null;
  linkedin_url?: string;
  github_url?: string;
  portfolio_url?: string;
  location?: string;
  dob?: string;
  phone?: string;
  address?: string;
  zip_code?: string;
  ssn_last4?: string;
  nearby_locations?: string;
  visa_status?: string;
  moved_to_us_year?: number | null;
  greencard_or_citizenship_year?: number | null;
  education_degree?: string;
  education_start_year?: number | null;
  education_end_year?: number | null;
}

interface LeadOutcomePeriods {
  /** candidate name → { "YYYY-Www": count } */
  weekly: Record<string, Record<string, number>>;
  /** candidate name → { "YYYY-MM": count } */
  monthly: Record<string, Record<string, number>>;
}

export interface LeadOutcomesByCandidateData {
  dropped: LeadOutcomePeriods;
  converted: LeadOutcomePeriods;
  rejected: LeadOutcomePeriods;
  candidates: string[];
  weekly_keys: string[];
  monthly_keys: string[];
}

export interface ImportJobResultEntry {
  sheet: string;
  row: number;
  level: "skipped" | "error" | "info";
  reason: string;
}

export interface ImportJob {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  filename: string;
  total_rows: number;
  processed_rows: number;
  imported_count: number;
  updated_count: number;
  skipped_count: number;
  error_count: number;
  results: ImportJobResultEntry[];
  summary: Record<string, number>;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}
